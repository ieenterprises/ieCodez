#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
if (args.includes('--version') || args.includes('-v')) {
    console.log('ie-video 1.1.0 (PrunaAI/p-video)');
    process.exit(0);
}
if (args.includes('--help') || args.includes('-h') || args.length === 0) {
    console.log('Usage: ie-video --prompt "<text>" [--image <file_or_url>] [--audio <file_or_url>] [--out <clip.mp4>] [--aspect 16:9|9:16|1:1] [--resolution 720p|1080p] [--fps 24|48] [--duration 5] [--draft] [--save-audio]');
    process.exit(0);
}

function getArg(flag, fallback = '') {
    const idx = args.indexOf(flag);
    return idx !== -1 && args[idx + 1] ? args[idx + 1] : fallback;
}

const prompt = getArg('--prompt') || getArg('-p') || args.filter(a => !a.startsWith('-')).join(' ');
const imageInput = getArg('--image') || getArg('-i');
const audioInput = getArg('--audio') || getArg('-a');
const outFile = getArg('--out') || getArg('-o') || 'clip.mp4';
const aspect = getArg('--aspect') || '16:9';
const resolution = getArg('--resolution') || '720p';
const fps = Number(getArg('--fps') || '24') || 24;
const duration = Math.min(10, Math.max(1, Number(getArg('--duration') || '5') || 5));
const draft = args.includes('--draft');
const saveAudio = args.includes('--save-audio');
let model = getArg('--model') || process.env.IECLOUDBASE_VIDEO_MODEL || 'PrunaAI/p-video';

const apiKey = process.env.IECLOUDBASE_API_KEY || process.env.DEEPINFRA_API_KEY || process.env.OPENAI_API_KEY || '';
const deepinfraKey = process.env.DEEPINFRA_API_KEY || apiKey;
const baseUrl = (process.env.IECLOUDBASE_BASE_URL || 'https://ai.iecloudbase.com/v1').replace(/\/+$/, '');
const rootOrigin = baseUrl.replace(/\/v1$/i, '');

if (!apiKey) {
    console.error('Error: IECLOUDBASE_API_KEY (or DEEPINFRA_API_KEY) is not set.');
    process.exit(1);
}
if (!prompt.trim()) {
    console.error('Error: --prompt is required.');
    process.exit(1);
}

function resolveMediaArg(input, fallbackMime) {
    if (!input) return '';
    if (/^https?:\/\//i.test(input) || /^data:/i.test(input)) return input;
    if (!fs.existsSync(input)) return '';
    const ext = path.extname(input).toLowerCase();
    const mimeMap = {
        '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
        '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg',
    };
    const mime = mimeMap[ext] || fallbackMime;
    return `data:${mime};base64,${fs.readFileSync(input).toString('base64')}`;
}

async function resolveVideoModelFallback() {
    try {
        const res = await fetch(`${baseUrl}/models`, {
            headers: { 'Authorization': `Bearer ${apiKey}` },
        });
        if (!res.ok) return null;
        const json = await res.json();
        const list = Array.isArray(json) ? json : (json.data || []);
        const match = list.find(m => /p-video/i.test(m.id || ''))
            || list.find(m => /(^|\/)(wan|kling|veo|sora|luma)/i.test(m.id || ''));
        return match?.id || null;
    } catch {
        return null;
    }
}

async function tryEndpoint(url, payload, bearerKey) {
    const res = await fetch(url, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${bearerKey}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
    });
    const text = await res.text();
    let data = {};
    try { data = JSON.parse(text); } catch { data = { raw: text }; }
    return { ok: res.ok, status: res.status, data };
}

(async () => {
    const imageVal = resolveMediaArg(imageInput, 'image/png');
    const audioVal = resolveMediaArg(audioInput, 'audio/mpeg');

    const discovered = await resolveVideoModelFallback();
    if (discovered && model === 'PrunaAI/p-video') {
        model = discovered;
    }

    const flatPayload = {
        prompt: prompt.trim(),
        aspect_ratio: aspect,
        resolution,
        fps,
        ...(!audioVal ? { duration } : {}),
        ...(draft ? { draft: true } : {}),
        ...(saveAudio ? { save_audio: true } : {}),
        ...(imageVal ? { image: imageVal } : {}),
        ...(audioVal ? { audio: audioVal } : {}),
    };

    const attempts = [
        [`${rootOrigin}/v1/inference/${model}`, flatPayload, apiKey],
        [`${baseUrl}/videos/generations`, { model, ...flatPayload }, apiKey],
        [`https://api.deepinfra.com/v1/inference/${model}`, flatPayload, deepinfraKey],
    ];

    let result = null;
    const errors = [];
    for (const [url, payload, key] of attempts) {
        if (!key) continue;
        const res = await tryEndpoint(url, payload, key);
        if (res.ok && (res.data?.video_url || res.data?.url || res.data?.data?.[0]?.url || res.data?.data?.[0]?.b64_json)) {
            result = res.data;
            break;
        }
        errors.push(`${url} -> ${res.status}: ${JSON.stringify(res.data).slice(0, 220)}`);
    }

    if (!result) {
        console.error(`ie-video failed:\n${errors.join('\n')}`);
        process.exit(1);
    }

    const item = result?.data?.[0] || result;
    const videoUrl = result?.video_url || item?.video_url || item?.url || '';
    const b64 = item?.b64_json || '';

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
