#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
if (args.includes('--version') || args.includes('-v')) {
    console.log('ie-image 1.0.0 (ieCloudbase Qwen-Image-3.0-Pro)');
    process.exit(0);
}
if (args.includes('--help') || args.includes('-h') || args.length === 0) {
    console.log('Usage: ie-image --prompt "<text>" --out <file.png> [--model <id>] [--size 1024x1024]');
    process.exit(0);
}

function getArg(flag, fallback = '') {
    const idx = args.indexOf(flag);
    return idx !== -1 && args[idx + 1] ? args[idx + 1] : fallback;
}

const prompt = getArg('--prompt') || getArg('-p') || args.filter(a => !a.startsWith('-')).join(' ');
const outFile = getArg('--out') || getArg('-o') || 'output.png';
let model = getArg('--model') || process.env.IECLOUDBASE_IMAGE_MODEL || 'Qwen-Image-3.0-Pro';
const size = getArg('--size') || '1024x1024';

const apiKey = process.env.IECLOUDBASE_API_KEY || process.env.OPENAI_API_KEY || '';
const baseUrl = (process.env.IECLOUDBASE_BASE_URL || 'https://ai.iecloudbase.com/v1').replace(/\/+$/, '');

if (!apiKey) {
    console.error('Error: IECLOUDBASE_API_KEY is not set.');
    process.exit(1);
}
if (!prompt.trim()) {
    console.error('Error: --prompt is required.');
    process.exit(1);
}

async function generateWithModel(targetModel) {
    const res = await fetch(`${baseUrl}/images/generations`, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            model: targetModel,
            prompt: prompt.trim(),
            n: 1,
            size,
        }),
    });
    const text = await res.text();
    let data = {};
    try { data = JSON.parse(text); } catch { data = { raw: text }; }
    return { ok: res.ok, status: res.status, data };
}

async function resolveImageModelFallback() {
    try {
        const res = await fetch(`${baseUrl}/models`, {
            headers: { 'Authorization': `Bearer ${apiKey}` },
        });
        if (!res.ok) return null;
        const json = await res.json();
        const list = Array.isArray(json) ? json : (json.data || []);
        const match = list.find(m => /qwen-image/i.test(m.id || ''))
            || list.find(m => /image|flux|imagen|sdxl|dall-e/i.test(m.id || ''));
        return match?.id || null;
    } catch {
        return null;
    }
}

(async () => {
    let result = await generateWithModel(model);
    if (!result.ok) {
        const discovered = await resolveImageModelFallback();
        if (discovered && discovered !== model) {
            model = discovered;
            result = await generateWithModel(model);
        }
    }
    if (!result.ok) {
        console.error(`ie-image failed (${result.status}): ${JSON.stringify(result.data)}`);
        process.exit(1);
    }
    const item = result.data?.data?.[0];
    if (!item) {
        console.error(`Unexpected image response: ${JSON.stringify(result.data)}`);
        process.exit(1);
    }
    fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
    if (item.b64_json) {
        fs.writeFileSync(outFile, Buffer.from(item.b64_json, 'base64'));
    } else if (item.url) {
        const imgRes = await fetch(item.url);
        if (!imgRes.ok) throw new Error(`Failed to download generated image (${imgRes.status})`);
        const buf = Buffer.from(await imgRes.arrayBuffer());
        fs.writeFileSync(outFile, buf);
    } else {
        console.error(`No b64_json or url in response: ${JSON.stringify(item)}`);
        process.exit(1);
    }
    console.log(`Generated ${outFile} using ${model}`);
})().catch(err => {
    console.error(err?.message || err);
    process.exit(1);
});
