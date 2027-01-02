#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
if (args.includes('--version') || args.includes('-v')) {
    console.log('ie-video 1.0.0 (ieCloudbase PrunaAI p-video)');
    process.exit(0);
}
if (args.includes('--help') || args.includes('-h') || args.length === 0) {
    console.log('Usage: ie-video --prompt "<text>" [--image <file.png>] [--audio <file.mp3>] [--out <clip.mp4>] [--aspect 16:9|9:16|1:1] [--duration 5] [--draft] [--model <id>]');
    process.exit(0);
}

function getArg(flag, fallback = '') {
    const idx = args.indexOf(flag);
    return idx !== -1 && args[idx + 1] ? args[idx + 1] : fallback;
}

const prompt = getArg('--prompt') || getArg('-p') || args.filter(a => !a.startsWith('-')).join(' ');
const imagePath = getArg('--image') || getArg('-i');
const audioPath = getArg('--audio') || getArg('-a');
const outFile = getArg('--out') || getArg('-o') || 'clip.mp4';
const aspect = getArg('--aspect') || '16:9';
const duration = Number(getArg('--duration') || '5') || 5;
const draft = args.includes('--draft');
let model = getArg('--model') || process.env.IECLOUDBASE_VIDEO_MODEL || 'PrunaAI/p-video';

const apiKey = process.env.IECLOUDBASE_API_KEY || process.env.OPENAI_API_KEY || '';
const baseUrl = (process.env.IECLOUDBASE_BASE_URL || 'https://ai.iecloudbase.com/v1').replace(/\/+$/, '');
const rootOrigin = baseUrl.replace(/\/v1$/i, '');

if (!apiKey) {
    console.error('Error: IECLOUDBASE_API_KEY is not set.');
    process.exit(1);
}
if (!prompt.trim() && !imagePath) {
    console.error('Error: --prompt or --image is required.');
    process.exit(1);
}

function toDataUri(filePath, fallbackMime) {
    if (!filePath || !fs.existsSync(filePath)) return '';
    const ext = path.extname(filePath).toLowerCase();
    const mimeMap = {
        '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
        '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg',
    };
    const mime = mimeMap[ext] || fallbackMime;
    return `data:${mime};base64,${fs.readFileSync(filePath).toString('base64')}`;
}

async function resolveVideoModelFallback() {
    try {
        const res = await fetch(`${baseUrl}/models`, {
            headers: { 'Authorization': `Bearer ${apiKey}` },
        });
        if (!res.ok) return null;
        const json = await res.json();
        const list = Array.isArray(json) ? json : (json.data || []);
        const match = list.find(m => /p-video|pruna/i.test(m.id || ''))
            || list.find(m => /video|wan|kling|veo|animatediff/i.test(m.id || ''));
        return match?.id || null;
    } catch {
        return null;
    }
}

async function tryEndpoint(url, payload) {
    const res = await fetch(url, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
    });
    const text = await res.text();
    let data = {};
    try { data = JSON.parse(text); } catch { data = { raw: text }; }
    return { ok: res.ok, status: res.status, data };
}

async function pollIfAsync(data) {
    const statusUrl = data?.status_url || data?.urls?.get || (data?.id && `${baseUrl}/videos/${data.id}`);
    if (!statusUrl || data?.video || data?.url || data?.data?.[0]?.url || data?.data?.[0]?.b64_json) return data;
    for (let i = 0; i < 60; i++) {
        await new Promise(r => setTimeout(r, 3000));
        const r = await fetch(statusUrl, { headers: { 'Authorization': `Bearer ${apiKey}` } });
        if (!r.ok) continue;
        const d = await r.json();
        const st = String(d?.status || '').toLowerCase();
        if (st === 'failed' || st === 'error' || d?.error) {
            throw new Error(`Video generation failed: ${JSON.stringify(d.error || d)}`);
        }
        if (d?.video || d?.url || d?.output || d?.data?.[0]?.url || d?.data?.[0]?.b64_json || st === 'succeeded' || st === 'completed') {
            return d;
        }
    }
    throw new Error('Timed out waiting for async video generation');
}

(async () => {
    const imageUri = toDataUri(imagePath, 'image/png');
    const audioUri = toDataUri(audioPath, 'audio/mpeg');

    const discovered = await resolveVideoModelFallback();
    if (discovered && model === 'PrunaAI/p-video') {
        model = discovered;
    }

    const basePayload = {
        model,
        prompt: prompt.trim(),
        aspect_ratio: aspect,
        duration,
        ...(draft ? { draft: true } : {}),
        ...(imageUri ? { image: imageUri, image_url: imageUri } : {}),
        ...(audioUri ? { audio: audioUri, audio_url: audioUri } : {}),
    };

    const attempts = [
        [`${baseUrl}/videos/generations`, basePayload],
        [`${baseUrl}/videos`, basePayload],
        [`${rootOrigin}/v1/inference/${model}`, { input: basePayload }],
        [`${baseUrl}/predictions`, { model, input: basePayload }],
    ];

    let result = null;
    const errors = [];
    for (const [url, payload] of attempts) {
        const res = await tryEndpoint(url, payload);
        if (res.ok) {
            result = await pollIfAsync(res.data);
            break;
        }
        errors.push(`${url} -> ${res.status}: ${JSON.stringify(res.data).slice(0, 200)}`);
        if (res.status === 401 || res.status === 403) break;
    }

    if (!result) {
        console.error(`ie-video failed:\n${errors.join('\n')}`);
        process.exit(1);
    }

    const item = result?.data?.[0] || result?.output?.[0] || result;
    const videoUrl = item?.url || item?.video_url || (typeof item?.video === 'string' && /^https?:\/\//.test(item.video) ? item.video : '') || (typeof result?.output === 'string' && /^https?:\/\//.test(result.output) ? result.output : '');
    const b64 = item?.b64_json || (typeof item?.video === 'string' && !/^https?:\/\//.test(item.video) ? item.video : '');

    fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
    if (b64) {
        fs.writeFileSync(outFile, Buffer.from(b64.replace(/^data:[^;]+;base64,/, ''), 'base64'));
    } else if (videoUrl) {
        const vRes = await fetch(videoUrl);
        if (!vRes.ok) throw new Error(`Failed to download video (${vRes.status})`);
        fs.writeFileSync(outFile, Buffer.from(await vRes.arrayBuffer()));
    } else {
        console.error(`Unexpected video response: ${JSON.stringify(result).slice(0, 400)}`);
        process.exit(1);
    }
    console.log(`Generated ${outFile} using ${model}`);
})().catch(err => {
    console.error(err?.message || err);
    process.exit(1);
});
