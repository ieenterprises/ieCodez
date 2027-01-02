import http from 'node:http';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as grpc from '@grpc/grpc-js';
import * as protoLoader from '@grpc/proto-loader';
import { WebSocketServer } from 'ws';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const OPENCLAUDE_DIR = path.resolve(ROOT_DIR, 'ieCodez');
const PROTO_PATH = path.resolve(OPENCLAUDE_DIR, 'src', 'proto', 'openclaude.proto');

const BRIDGE_PORT = Number(process.env.PORT || process.env.BRIDGE_PORT || 3001);
const BRIDGE_HOST = process.env.BRIDGE_HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1');
const PUBLIC_URL = (process.env.RENDER_EXTERNAL_URL || process.env.PUBLIC_URL || `http://${BRIDGE_HOST === '0.0.0.0' ? '127.0.0.1' : BRIDGE_HOST}:${BRIDGE_PORT}`).replace(/\/+$/, '');
const FRONTEND_DIST = path.resolve(ROOT_DIR, 'ieCodez-frontend', 'dist');
const DB_PATH = process.env.DB_PATH || (process.platform === 'win32' ? path.join(ROOT_DIR, 'data', 'iecodez-db.json') : '/data/iecodez-db.json');
const PROJECTS_ROOT = process.env.PROJECTS_DIR || (process.platform === 'win32' ? path.join(ROOT_DIR, 'data', 'projects') : '/data/projects');
const GRPC_HOST = process.env.GRPC_HOST || '127.0.0.1';
const GRPC_PORT = Number(process.env.GRPC_PORT || 50051);
const GRPC_TARGET = process.env.GRPC_TARGET || `${GRPC_HOST}:${GRPC_PORT}`;
const DEFAULT_CWD = process.env.OPENCLAUDE_CWD || ROOT_DIR;
const MANAGED_GRPC = process.env.MANAGED_GRPC !== 'false';

const PROVIDER_BASE_URLS = {
    groq: 'https://api.groq.com/openai/v1',
    openrouter: 'https://openrouter.ai/api/v1',
    mistral: 'https://api.mistral.ai/v1',
    deepseek: 'https://api.deepseek.com',
    xai: 'https://api.x.ai/v1',
    together: 'https://api.together.xyz/v1',
    cerebras: 'https://api.cerebras.ai/v1',
    fireworks: 'https://api.fireworks.ai/inference/v1',
    iecloudbase: 'https://ai.iecloudbase.com/v1',
    ollama: 'http://localhost:11434/v1',
    lmstudio: 'http://localhost:1234/v1',
};

const packageDefinition = protoLoader.loadSync(PROTO_PATH, {
    keepCase: true,
    longs: String,
    enums: String,
    defaults: true,
    oneofs: true,
});

const protoDescriptor = grpc.loadPackageDefinition(packageDefinition);
const AgentService = protoDescriptor.openclaude.v1.AgentService;

let activeModelConfig = {
    provider: process.env.IECLOUDBASE_API_KEY ? 'iecloudbase' : '',
    baseUrl: process.env.IECLOUDBASE_BASE_URL || PROVIDER_BASE_URLS.iecloudbase,
    apiKey: process.env.IECLOUDBASE_API_KEY || '',
    model: process.env.IECLOUDBASE_MODEL || 'google/gemma-4-31B-it',
};

let pgPool = null;
async function getPgPool() {
    if (!process.env.DATABASE_URL) return null;
    if (pgPool) return pgPool;
    try {
        const { default: pg } = await import('pg');
        const isLocal = /localhost|127\.0\.0\.1/i.test(process.env.DATABASE_URL);
        pgPool = new pg.Pool({
            connectionString: process.env.DATABASE_URL,
            ssl: isLocal ? false : { rejectUnauthorized: false },
            max: 5,
        });
        await pgPool.query(`CREATE TABLE IF NOT EXISTS iecodez_state (id TEXT PRIMARY KEY, data JSONB NOT NULL, updated_at TIMESTAMPTZ DEFAULT NOW())`);
        return pgPool;
    } catch (err) {
        console.warn('Postgres unavailable, falling back to file DB:', err?.message || err);
        pgPool = null;
        return null;
    }
}

async function readDbState() {
    const pool = await getPgPool();
    if (pool) {
        try {
            const { rows } = await pool.query('SELECT data FROM iecodez_state WHERE id = $1', ['default']);
            if (rows.length && rows[0]?.data) return rows[0].data;
        } catch (err) {
            console.warn('Postgres read error:', err?.message || err);
        }
    }
    try {
        return fs.existsSync(DB_PATH) ? JSON.parse(fs.readFileSync(DB_PATH, 'utf8') || '{}') : {};
    } catch {
        return {};
    }
}

async function writeDbState(patch) {
    const current = await readDbState();
    const next = { ...current, ...(patch && typeof patch === 'object' ? patch : {}) };
    const pool = await getPgPool();
    if (pool) {
        try {
            await pool.query(
                `INSERT INTO iecodez_state (id, data, updated_at) VALUES ($1, $2::jsonb, NOW()) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
                ['default', JSON.stringify(next)]
            );
        } catch (err) {
            console.warn('Postgres write error:', err?.message || err);
        }
    }
    try {
        fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
        fs.writeFileSync(DB_PATH, JSON.stringify(next, null, 2), 'utf8');
    } catch (err) {
        console.warn('File DB write error:', err?.message || err);
    }
    return next;
}

function buildProviderEnv({ provider, apiKey, baseUrl, model }) {
    const env = { ...process.env };
    // Clear previous provider overrides so switching providers in UI is clean
    for (const key of [
        'OPENCLAUDE_USE_OPENAI', 'OPENCLAUDE_USE_GEMINI', 'OPENCLAUDE_USE_GITHUB',
        'OPENCLAUDE_USE_BEDROCK', 'OPENCLAUDE_USE_VERTEX',
        'OPENAI_API_KEY', 'OPENAI_BASE_URL', 'OPENAI_MODEL',
        'GEMINI_API_KEY', 'GEMINI_MODEL', 'GEMINI_BASE_URL',
        'ANTHROPIC_API_KEY', 'ANTHROPIC_MODEL', 'ANTHROPIC_BASE_URL',
    ]) {
        delete env[key];
    }

    env.GRPC_HOST = GRPC_HOST;
    env.GRPC_PORT = String(GRPC_PORT);
    const extraPathDirs = getExtraEnginePathDirs();
    if (extraPathDirs.length) {
        env.PATH = `${extraPathDirs.join(path.delimiter)}${path.delimiter}${env.PATH || ''}`;
    }

    if (!provider || provider === 'openclaude') {
        if (process.env.IECLOUDBASE_API_KEY) {
            env.OPENCLAUDE_USE_OPENAI = '1';
            env.OPENAI_BASE_URL = process.env.IECLOUDBASE_BASE_URL || PROVIDER_BASE_URLS.iecloudbase;
            env.OPENAI_API_KEY = process.env.IECLOUDBASE_API_KEY;
            env.OPENAI_MODEL = process.env.IECLOUDBASE_MODEL || 'google/gemma-4-31B-it';
            env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${BRIDGE_PORT}/api/anthropic-shim`;
            env.ANTHROPIC_API_KEY = 'iecodez-active-model';
            env.ANTHROPIC_MODEL = env.OPENAI_MODEL;
            activeModelConfig = { provider: 'iecloudbase', baseUrl: env.OPENAI_BASE_URL, apiKey: env.OPENAI_API_KEY, model: env.OPENAI_MODEL };
        }
        return env;
    }

    if (provider === 'anthropic') {
        if (apiKey) env.ANTHROPIC_API_KEY = apiKey;
        if (model) env.ANTHROPIC_MODEL = model;
        if (baseUrl) env.ANTHROPIC_BASE_URL = baseUrl;
        activeModelConfig = { provider: 'anthropic', baseUrl: baseUrl || 'https://api.anthropic.com/v1', apiKey: apiKey || '', model: model || '' };
    } else if (provider === 'gemini') {
        env.OPENCLAUDE_USE_GEMINI = '1';
        if (apiKey) env.GEMINI_API_KEY = apiKey;
        if (model) env.GEMINI_MODEL = model;
        activeModelConfig = { provider: 'gemini', baseUrl: '', apiKey: apiKey || '', model: model || '' };
    } else if (provider === 'ollama') {
        env.OPENCLAUDE_USE_OPENAI = '1';
        env.OPENAI_BASE_URL = baseUrl || PROVIDER_BASE_URLS.ollama;
        env.OPENAI_API_KEY = apiKey || 'ollama';
        if (model) env.OPENAI_MODEL = model;
        env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${BRIDGE_PORT}/api/anthropic-shim`;
        env.ANTHROPIC_API_KEY = 'iecodez-active-model';
        if (model) env.ANTHROPIC_MODEL = model;
        activeModelConfig = { provider: 'ollama', baseUrl: env.OPENAI_BASE_URL, apiKey: env.OPENAI_API_KEY, model: model || '' };
    } else if (provider === 'lmstudio') {
        env.OPENCLAUDE_USE_OPENAI = '1';
        env.OPENAI_BASE_URL = baseUrl || PROVIDER_BASE_URLS.lmstudio;
        env.OPENAI_API_KEY = apiKey || 'lmstudio';
        if (model) env.OPENAI_MODEL = model;
        env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${BRIDGE_PORT}/api/anthropic-shim`;
        env.ANTHROPIC_API_KEY = 'iecodez-active-model';
        if (model) env.ANTHROPIC_MODEL = model;
        activeModelConfig = { provider: 'lmstudio', baseUrl: env.OPENAI_BASE_URL, apiKey: env.OPENAI_API_KEY, model: model || '' };
    } else {
        // iecloudbase, openai, groq, openrouter, mistral, deepseek, xai, together, cerebras, fireworks, custom
        env.OPENCLAUDE_USE_OPENAI = '1';
        const resolvedBase = baseUrl || PROVIDER_BASE_URLS[provider] || (provider === 'iecloudbase' ? process.env.IECLOUDBASE_BASE_URL : '');
        const resolvedKey = apiKey || (provider === 'iecloudbase' ? process.env.IECLOUDBASE_API_KEY : '');
        if (resolvedBase) env.OPENAI_BASE_URL = resolvedBase;
        if (resolvedKey) env.OPENAI_API_KEY = resolvedKey;
        if (model) env.OPENAI_MODEL = model;
        if (resolvedBase && resolvedKey) {
            env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${BRIDGE_PORT}/api/anthropic-shim`;
            env.ANTHROPIC_API_KEY = 'iecodez-active-model';
            if (model) env.ANTHROPIC_MODEL = model;
            activeModelConfig = { provider, baseUrl: resolvedBase, apiKey: resolvedKey, model: model || '' };
        }
    }

    return env;
}

function waitForPort(host, port, timeoutMs = 20000) {
    const start = Date.now();
    return new Promise((resolve, reject) => {
        const tryConnect = () => {
            const socket = net.createConnection({ host, port });
            socket.once('connect', () => {
                socket.destroy();
                resolve();
            });
            socket.once('error', () => {
                socket.destroy();
                if (Date.now() - start >= timeoutMs) {
                    reject(new Error(`Timed out waiting for OpenClaude gRPC server on ${host}:${port}`));
                } else {
                    setTimeout(tryConnect, 250);
                }
            });
        };
        tryConnect();
    });
}

let grpcChild = null;
let activeConfigKey = null;
let workerReadyPromise = null;

async function stopGrpcWorker() {
    if (!grpcChild) return;
    const child = grpcChild;
    grpcChild = null;
    activeConfigKey = null;
    if (!child.killed) {
        child.kill('SIGTERM');
        await new Promise((resolve) => {
            const timer = setTimeout(() => {
                try {
                    child.kill('SIGKILL');
                } catch {
                    // ignore
                }
                resolve();
            }, 2000);
            child.once('exit', () => {
                clearTimeout(timer);
                resolve();
            });
        });
    }
}

async function ensureGrpcWorker(config = {}) {
    if (!MANAGED_GRPC) return;

    const nextKey = JSON.stringify({
        provider: config.provider || '',
        apiKey: config.apiKey || '',
        baseUrl: config.baseUrl || '',
        model: config.model || '',
    });

    if (grpcChild && !grpcChild.killed && activeConfigKey === nextKey && workerReadyPromise) {
        return workerReadyPromise;
    }

    workerReadyPromise = (async () => {
        await stopGrpcWorker();
        const env = buildProviderEnv(config);
        const child = spawn('bun', ['run', 'scripts/start-grpc.ts'], {
            cwd: OPENCLAUDE_DIR,
            env,
            stdio: ['ignore', 'pipe', 'pipe'],
            shell: process.platform === 'win32',
        });

        let stderrBuf = '';
        child.stdout?.on('data', (chunk) => process.stdout.write(`[openclaude-grpc] ${chunk}`));
        child.stderr?.on('data', (chunk) => {
            stderrBuf += chunk.toString();
            process.stderr.write(`[openclaude-grpc] ${chunk}`);
        });

        child.once('exit', (code) => {
            if (grpcChild === child) {
                grpcChild = null;
                activeConfigKey = null;
            }
            if (code && code !== 0) {
                console.error(`openclaude gRPC exited with code ${code}`);
            }
        });

        grpcChild = child;
        activeConfigKey = nextKey;

        try {
            await waitForPort(GRPC_HOST, GRPC_PORT, 60000);
        } catch (err) {
            workerReadyPromise = null;
            activeConfigKey = null;
            await stopGrpcWorker();
            const detail = stderrBuf.trim().split('\n').slice(-5).join(' | ');
            throw new Error(detail ? `${err.message} (${detail})` : err.message);
        }
    })();

    return workerReadyPromise;
}

function createGrpcClient() {
    return new AgentService(GRPC_TARGET, grpc.credentials.createInsecure());
}

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.htm': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.ico': 'image/x-icon',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.wasm': 'application/wasm',
};

function listPreviewFiles(rootDir, maxDepth = 3) {
    const results = [];
    const exts = new Set(['.html', '.htm', '.mp4', '.webm']);
    const skip = new Set(['node_modules', '.git', 'dist', '.next', 'coverage']);

    function walk(dir, depth) {
        if (depth > maxDepth || results.length >= 60) return;
        let entries;
        try {
            entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
            return;
        }
        for (const entry of entries) {
            if (results.length >= 60) break;
            if (entry.name.startsWith('.') && entry.name !== '.well-known') continue;
            if (entry.isDirectory()) {
                if (!skip.has(entry.name)) walk(path.join(dir, entry.name), depth + 1);
            } else if (entry.isFile()) {
                const ext = path.extname(entry.name).toLowerCase();
                if (exts.has(ext)) {
                    const rel = path.relative(rootDir, path.join(dir, entry.name)).replace(/\\/g, '/');
                    results.push({ path: rel, type: ext === '.mp4' || ext === '.webm' ? 'video' : 'html' });
                }
            }
        }
    }
    walk(rootDir, 0);
    return results;
}

const server = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Range');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');

    if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
    }

    const reqUrl = new URL(req.url || '/', `http://${BRIDGE_HOST}:${BRIDGE_PORT}`);

    if (reqUrl.pathname === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
            ok: true,
            grpcTarget: GRPC_TARGET,
            defaultCwd: DEFAULT_CWD,
            managedGrpc: MANAGED_GRPC,
            workerRunning: Boolean(grpcChild && !grpcChild.killed),
        }));
        return;
    }

    if (reqUrl.pathname === '/api/preview-files') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ root: DEFAULT_CWD, files: listPreviewFiles(DEFAULT_CWD) }));
        return;
    }

    if (reqUrl.pathname === '/api/project-file') {
        const relPath = decodeURIComponent(reqUrl.searchParams.get('path') || '').replace(/^\/+/, '');
        const resolved = resolvePreviewTarget(relPath);
        if (!resolved || resolved.s.isDirectory()) {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'File not found' }));
            return;
        }
        try {
            const content = fs.readFileSync(resolved.p, 'utf8');
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ path: relPath, content }));
        } catch (err) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: err.message }));
        }
        return;
    }

    if (reqUrl.pathname === '/api/project-tree') {
        const relPath = decodeURIComponent(reqUrl.searchParams.get('path') || '').replace(/^\/+/, '');
        const info = resolveProjectRoot(relPath);
        if (!info) {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Project folder not found' }));
            return;
        }
        const tree = info.singleFile
            ? [{ name: path.basename(info.singleFile), path: info.basePrefix, type: 'file' }]
            : buildProjectTree(info.projectDir, info.basePrefix, 0);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
            rootName: info.singleFile ? path.basename(info.singleFile) : path.basename(info.projectDir),
            basePrefix: info.basePrefix,
            tree,
        }));
        return;
    }

    if (reqUrl.pathname === '/api/project-export') {
        const relPath = decodeURIComponent(reqUrl.searchParams.get('path') || '').replace(/^\/+/, '');
        const info = resolveProjectRoot(relPath);
        if (!info) {
            res.writeHead(404, { 'Content-Type': 'text/plain' });
            res.end('Project folder not found');
            return;
        }
        const sourceTarget = info.singleFile || path.join(info.projectDir, '*');
        const baseLabel = info.singleFile ? path.basename(info.singleFile, path.extname(info.singleFile)) : path.basename(info.projectDir);
        const zipName = `${baseLabel.replace(/[^a-zA-Z0-9._-]+/g, '-') || 'project'}.zip`;
        const tmpZip = path.join(os.tmpdir(), `iecodez-export-${Date.now()}.zip`);
        try {
            if (process.platform === 'win32') {
                execFileSync('powershell.exe', [
                    '-NoProfile', '-Command',
                    `Compress-Archive -Path '${sourceTarget.replace(/'/g, "''")}' -DestinationPath '${tmpZip.replace(/'/g, "''")}' -Force`
                ], { stdio: 'ignore' });
            } else {
                if (info.singleFile) {
                    try {
                        execFileSync('zip', [tmpZip, path.basename(info.singleFile)], { cwd: path.dirname(info.singleFile), stdio: 'ignore' });
                    } catch {
                        execFileSync('python3', ['-m', 'zipfile', '-c', tmpZip, path.basename(info.singleFile)], { cwd: path.dirname(info.singleFile), stdio: 'ignore' });
                    }
                } else {
                    try {
                        execFileSync('zip', ['-r', tmpZip, '.', '-x', 'node_modules/*', '.git/*'], { cwd: info.projectDir, stdio: 'ignore' });
                    } catch {
                        execFileSync('python3', [
                            '-c',
                            'import os,sys,zipfile; root=sys.argv[1]; out=sys.argv[2]\nwith zipfile.ZipFile(out,"w",zipfile.ZIP_DEFLATED) as z:\n for d,dirs,files in os.walk(root):\n  dirs[:]=[x for x in dirs if x not in ("node_modules",".git")]\n  for f in files:\n   p=os.path.join(d,f); z.write(p, os.path.relpath(p, root))',
                            info.projectDir, tmpZip
                        ], { stdio: 'ignore' });
                    }
                }
            }
            const zipBuf = fs.readFileSync(tmpZip);
            try { fs.unlinkSync(tmpZip); } catch { /* ignore */ }
            res.writeHead(200, {
                'Content-Type': 'application/zip',
                'Content-Disposition': `attachment; filename="${zipName}"`,
                'Content-Length': zipBuf.length,
            });
            res.end(zipBuf);
        } catch (err) {
            try { fs.unlinkSync(tmpZip); } catch { /* ignore */ }
            res.writeHead(500, { 'Content-Type': 'text/plain' });
            res.end(`Export failed: ${err.message}`);
        }
        return;
    }

    if (reqUrl.pathname === '/api/github-tree') {
        const repo = (reqUrl.searchParams.get('repo') || '').trim();
        const branch = (reqUrl.searchParams.get('branch') || 'main').trim();
        if (!/^[^/\s]+\/[^/\s]+$/.test(repo)) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Invalid repo' }));
            return;
        }
        getGitHubTreeCached(repo, branch)
            .then(paths => {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ repo, branch, paths }));
            })
            .catch(err => {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: err.message, paths: [] }));
            });
        return;
    }

    if (reqUrl.pathname.startsWith('/preview/')) {
        const relPath = decodeURIComponent(reqUrl.pathname.slice('/preview/'.length));
        const resolved = resolvePreviewTarget(relPath);
        if (resolved === 'forbidden') {
            res.writeHead(403, { 'Content-Type': 'text/plain' });
            res.end('Forbidden');
            return;
        }
        if (!resolved) {
            res.writeHead(404, { 'Content-Type': 'text/plain' });
            res.end('File not found');
            return;
        }
        serveFile(req, res, resolved.p, resolved.s);
        return;
    }

    if (reqUrl.pathname === '/api/mcp/oauth/start' && req.method === 'POST') {
        handleOAuthStart(req, res).catch(err => {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, fallback: 'token', message: err?.message || 'OAuth discovery failed' }));
        });
        return;
    }

    if (reqUrl.pathname === '/oauth/callback' && req.method === 'GET') {
        handleOAuthCallback(reqUrl, res).catch(err => {
            res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(`<h3>Authorization error</h3><p>${escapeHtml(err?.message || 'Unknown error')}</p>`);
        });
        return;
    }

    if (reqUrl.pathname === '/api/mcp/oauth/status' && req.method === 'GET') {
        const state = reqUrl.searchParams.get('state') || '';
        const session = oauthSessions.get(state);
        if (!session) {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ status: 'not_found' }));
            return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
            status: session.status,
            accessToken: session.accessToken || '',
            error: session.error || '',
        }));
        return;
    }

    if (reqUrl.pathname === '/api/composio/oauth/start' && req.method === 'POST') {
        handleComposioOAuthStart(req, res).catch(err => {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, fallback: 'mcp', message: err?.message || 'Composio OAuth start failed' }));
        });
        return;
    }

    if (reqUrl.pathname === '/oauth/composio/callback' && req.method === 'GET') {
        handleComposioOAuthCallback(reqUrl, res).catch(err => {
            res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(`<h3>Authorization error</h3><p>${escapeHtml(err?.message || 'Unknown error')}</p>`);
        });
        return;
    }

    if (reqUrl.pathname === '/api/composio/oauth/status' && req.method === 'GET') {
        handleComposioOAuthStatus(reqUrl, res).catch(err => {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ status: 'error', error: err?.message || 'Failed to check Composio status' }));
        });
        return;
    }

    if (reqUrl.pathname === '/api/composio/tools' && req.method === 'GET') {
        handleComposioTools(reqUrl, res).catch(err => {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: err?.message || 'Failed to load Composio tools' }));
        });
        return;
    }

    if (reqUrl.pathname === '/api/composio/execute' && req.method === 'POST') {
        handleComposioExecute(req, res).catch(err => {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: err?.message || 'Failed to execute Composio tool' }));
        });
        return;
    }

    if (reqUrl.pathname === '/api/composio/connections' && req.method === 'GET') {
        handleComposioConnections(reqUrl, res).catch(err => {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, connections: [], error: err?.message || 'Failed to load Composio connections' }));
        });
        return;
    }

    if (reqUrl.pathname.startsWith('/mcp/composio/') && req.method === 'POST') {
        handleComposioMcpRpc(req, res, reqUrl).catch(err => {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32000, message: err?.message || 'Composio MCP RPC error' } }));
        });
        return;
    }

    if (reqUrl.pathname === '/mcp/ara3d' && req.method === 'POST') {
        handleAra3dMcpRpc(req, res).catch(err => {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32000, message: err?.message || 'Ara 3D MCP error' } }));
        });
        return;
    }

    if (reqUrl.pathname === '/api/engines' && (req.method === 'GET' || req.method === 'POST')) {
        handleScanEngines(res).catch(err => {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: err?.message || 'Failed to scan engines', engines: [] }));
        });
        return;
    }

    if (reqUrl.pathname === '/api/engines/install' && req.method === 'POST') {
        handleInstallEngine(req, res).catch(err => {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: err?.message || 'Engine install failed' }));
        });
        return;
    }

    if (reqUrl.pathname === '/api/health' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, service: 'ieCodez', dbPath: DB_PATH, enginesDir: ENGINES_ROOT }));
        return;
    }

    if (reqUrl.pathname === '/api/config' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
            ok: true,
            iecloudbaseConfigured: Boolean(process.env.IECLOUDBASE_API_KEY),
        }));
        return;
    }

    if (reqUrl.pathname.startsWith('/api/iecloudbase/v1/')) {
        const key = process.env.IECLOUDBASE_API_KEY || '';
        if (!key) {
            res.writeHead(401, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: { message: 'IECLOUDBASE_API_KEY is not configured on the server.' } }));
            return;
        }
        const suffix = reqUrl.pathname.slice('/api/iecloudbase/v1'.length);
        const upstreamBase = (process.env.IECLOUDBASE_BASE_URL || PROVIDER_BASE_URLS.iecloudbase).replace(/\/+$/, '');
        const upstreamUrl = `${upstreamBase}${suffix}${reqUrl.search || ''}`;
        (async () => {
            const chunks = [];
            for await (const chunk of req) chunks.push(chunk);
            const rawBody = Buffer.concat(chunks);
            const upstreamRes = await fetch(upstreamUrl, {
                method: req.method,
                headers: {
                    'Authorization': `Bearer ${key}`,
                    ...(req.headers['content-type'] ? { 'Content-Type': req.headers['content-type'] } : {}),
                },
                ...(req.method !== 'GET' && req.method !== 'HEAD' ? { body: rawBody } : {}),
            });
            const respHeaders = {
                'Content-Type': upstreamRes.headers.get('content-type') || 'application/json',
            };
            res.writeHead(upstreamRes.status, respHeaders);
            if (!upstreamRes.body) {
                res.end();
                return;
            }
            const reader = upstreamRes.body.getReader();
            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                res.write(Buffer.from(value));
            }
            res.end();
        })().catch(err => {
            if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: { message: err?.message || 'ieCloudbase upstream proxy error' } }));
        });
        return;
    }

    if (reqUrl.pathname === '/api/anthropic-shim/v1/messages' && req.method === 'POST') {
        (async () => {
            const body = await readJsonBody(req);
            const targetBase = (activeModelConfig.baseUrl || process.env.IECLOUDBASE_BASE_URL || PROVIDER_BASE_URLS.iecloudbase).replace(/\/+$/, '');
            const targetKey = activeModelConfig.apiKey || process.env.IECLOUDBASE_API_KEY || '';
            const targetModel = activeModelConfig.model || process.env.IECLOUDBASE_MODEL || body.model || 'google/gemma-4-31B-it';
            if (!targetKey) {
                res.writeHead(401, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'No active AI model API key configured.' } }));
                return;
            }

            const oaiMessages = [];
            if (body.system) {
                const sysText = Array.isArray(body.system) ? body.system.map(b => b.text || '').join('\n') : String(body.system);
                if (sysText.trim()) oaiMessages.push({ role: 'system', content: sysText });
            }
            for (const m of (Array.isArray(body.messages) ? body.messages : [])) {
                if (typeof m.content === 'string') {
                    oaiMessages.push({ role: m.role, content: m.content });
                } else if (Array.isArray(m.content)) {
                    const toolResults = m.content.filter(p => p.type === 'tool_result');
                    const toolUses = m.content.filter(p => p.type === 'tool_use');
                    const images = m.content.filter(p => p.type === 'image');
                    const textParts = m.content.filter(p => p.type === 'text').map(p => p.text || '').join('\n');
                    if (m.role === 'assistant' && toolUses.length) {
                        oaiMessages.push({
                            role: 'assistant',
                            content: textParts || null,
                            tool_calls: toolUses.map(tu => ({
                                id: tu.id || `call_${Date.now()}`,
                                type: 'function',
                                function: { name: tu.name, arguments: JSON.stringify(tu.input || {}) },
                            })),
                        });
                    } else if (toolResults.length) {
                        for (const tr of toolResults) {
                            const out = typeof tr.content === 'string' ? tr.content : JSON.stringify(tr.content || '');
                            oaiMessages.push({ role: 'tool', tool_call_id: tr.tool_use_id, content: out });
                        }
                        if (textParts.trim() || images.length) {
                            const parts = [];
                            if (textParts.trim()) parts.push({ type: 'text', text: textParts });
                            for (const img of images) {
                                const url = img.source?.type === 'base64'
                                    ? `data:${img.source.media_type || 'image/png'};base64,${img.source.data || ''}`
                                    : (img.source?.url || '');
                                if (url) parts.push({ type: 'image_url', image_url: { url } });
                            }
                            oaiMessages.push({ role: m.role, content: parts.length ? parts : textParts });
                        }
                    } else if (images.length) {
                        const parts = [];
                        if (textParts.trim()) parts.push({ type: 'text', text: textParts });
                        for (const img of images) {
                            const url = img.source?.type === 'base64'
                                ? `data:${img.source.media_type || 'image/png'};base64,${img.source.data || ''}`
                                : (img.source?.url || '');
                            if (url) parts.push({ type: 'image_url', image_url: { url } });
                        }
                        oaiMessages.push({ role: m.role, content: parts });
                    } else {
                        oaiMessages.push({ role: m.role, content: textParts || '' });
                    }
                }
            }

            const oaiTools = Array.isArray(body.tools) && body.tools.length
                ? body.tools.filter(t => t?.name).map(t => ({
                    type: 'function',
                    function: {
                        name: t.name,
                        description: t.description || '',
                        parameters: t.input_schema || { type: 'object', properties: {} },
                    },
                }))
                : undefined;

            let oaiToolChoice;
            if (body.tool_choice && oaiTools) {
                if (body.tool_choice.type === 'tool' && body.tool_choice.name) {
                    oaiToolChoice = { type: 'function', function: { name: body.tool_choice.name } };
                } else if (body.tool_choice.type === 'any') {
                    oaiToolChoice = 'required';
                } else if (body.tool_choice.type === 'auto') {
                    oaiToolChoice = 'auto';
                }
            }

            let upstreamRes = await fetch(`${targetBase}/chat/completions`, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${targetKey}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    model: targetModel,
                    messages: oaiMessages,
                    max_tokens: body.max_tokens || 4096,
                    ...(typeof body.temperature === 'number' ? { temperature: body.temperature } : {}),
                    ...(oaiTools ? { tools: oaiTools } : {}),
                    ...(oaiToolChoice ? { tool_choice: oaiToolChoice } : {}),
                    stream: false,
                }),
            });

            let data = await upstreamRes.json();
            let usedJsonFallback = false;

            if (!upstreamRes.ok && oaiTools?.length) {
                const targetTool = (body.tool_choice?.name && oaiTools.find(t => t.function.name === body.tool_choice.name)) || oaiTools[0];
                const schemaStr = JSON.stringify(targetTool.function.parameters || {});
                const flattened = oaiMessages.map(msg => {
                    if (msg.role === 'tool') return { role: 'user', content: `Tool result: ${msg.content || ''}` };
                    if (msg.tool_calls) return { role: 'assistant', content: `${msg.content || ''} ${JSON.stringify(msg.tool_calls)}`.trim() };
                    return msg;
                });
                flattened.push({
                    role: 'system',
                    content: `Return ONLY a valid JSON object matching this schema for tool "${targetTool.function.name}" (no markdown fences, no extra text): ${schemaStr}`,
                });
                const fbRes = await fetch(`${targetBase}/chat/completions`, {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${targetKey}`,
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({
                        model: targetModel,
                        messages: flattened,
                        max_tokens: body.max_tokens || 4096,
                        ...(typeof body.temperature === 'number' ? { temperature: body.temperature } : {}),
                        stream: false,
                    }),
                });
                if (fbRes.ok) {
                    upstreamRes = fbRes;
                    data = await fbRes.json();
                    usedJsonFallback = targetTool.function.name;
                }
            }

            if (!upstreamRes.ok) {
                res.writeHead(upstreamRes.status, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ type: 'error', error: { type: 'api_error', message: data?.error?.message || JSON.stringify(data) } }));
                return;
            }
            const choiceMsg = data?.choices?.[0]?.message || {};
            const text = choiceMsg.content || '';
            const toolCalls = Array.isArray(choiceMsg.tool_calls) ? choiceMsg.tool_calls : [];
            const contentBlocks = [];
            if (usedJsonFallback && !toolCalls.length && text) {
                const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
                const jsonMatch = cleaned.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
                let parsedInput = {};
                try { parsedInput = JSON.parse(jsonMatch ? jsonMatch[0] : cleaned); } catch { parsedInput = {}; }
                contentBlocks.push({
                    type: 'tool_use',
                    id: `toolu_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                    name: usedJsonFallback,
                    input: parsedInput,
                });
            } else {
                if (text) contentBlocks.push({ type: 'text', text });
                for (const tc of toolCalls) {
                    let parsedInput = {};
                    try { parsedInput = JSON.parse(tc.function?.arguments || '{}'); } catch { parsedInput = {}; }
                    contentBlocks.push({
                        type: 'tool_use',
                        id: tc.id || `toolu_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                        name: tc.function?.name || 'tool',
                        input: parsedInput,
                    });
                }
            }
            if (!contentBlocks.length) contentBlocks.push({ type: 'text', text: '' });
            const stopReason = (toolCalls.length || (usedJsonFallback && contentBlocks.some(b => b.type === 'tool_use'))) ? 'tool_use' : 'end_turn';
            const msgId = `msg_${Date.now()}`;
            const usage = {
                input_tokens: data?.usage?.prompt_tokens || 0,
                output_tokens: data?.usage?.completion_tokens || 0,
            };

            if (body.stream) {
                res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
                const sendEvt = (evt, payload) => res.write(`event: ${evt}\ndata: ${JSON.stringify(payload)}\n\n`);
                sendEvt('message_start', { type: 'message_start', message: { id: msgId, type: 'message', role: 'assistant', content: [], model: targetModel, stop_reason: null, usage } });
                contentBlocks.forEach((blk, idx) => {
                    if (blk.type === 'text') {
                        sendEvt('content_block_start', { type: 'content_block_start', index: idx, content_block: { type: 'text', text: '' } });
                        if (blk.text) sendEvt('content_block_delta', { type: 'content_block_delta', index: idx, delta: { type: 'text_delta', text: blk.text } });
                        sendEvt('content_block_stop', { type: 'content_block_stop', index: idx });
                    } else if (blk.type === 'tool_use') {
                        sendEvt('content_block_start', { type: 'content_block_start', index: idx, content_block: { type: 'tool_use', id: blk.id, name: blk.name, input: {} } });
                        sendEvt('content_block_delta', { type: 'content_block_delta', index: idx, delta: { type: 'input_json_delta', partial_json: JSON.stringify(blk.input || {}) } });
                        sendEvt('content_block_stop', { type: 'content_block_stop', index: idx });
                    }
                });
                sendEvt('message_delta', { type: 'message_delta', delta: { stop_reason: stopReason, stop_sequence: null }, usage });
                sendEvt('message_stop', { type: 'message_stop' });
                res.end();
            } else {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                    id: msgId,
                    type: 'message',
                    role: 'assistant',
                    model: targetModel,
                    content: contentBlocks,
                    stop_reason: stopReason,
                    stop_sequence: null,
                    usage,
                }));
            }
        })().catch(err => {
            if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ type: 'error', error: { type: 'api_error', message: err?.message || 'Anthropic shim error' } }));
        });
        return;
    }

    if (reqUrl.pathname === '/api/db/state' && req.method === 'GET') {
        readDbState().then(state => {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true, backend: pgPool ? 'postgres' : 'file', state }));
        }).catch(err => {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, state: {}, error: err?.message || 'DB read failed' }));
        });
        return;
    }

    if (reqUrl.pathname === '/api/db/state' && req.method === 'POST') {
        readJsonBody(req).then(body => {
            const patch = body?.state && typeof body.state === 'object' ? body.state : body;
            return writeDbState(patch);
        }).then(() => {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true, backend: pgPool ? 'postgres' : 'file' }));
        }).catch(err => {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: err?.message || 'DB write failed' }));
        });
        return;
    }

    if (reqUrl.pathname === '/api/workspace-files' && req.method === 'GET') {
        const wsId = String(reqUrl.searchParams.get('workspaceId') || '').replace(/[^a-zA-Z0-9_-]/g, '');
        if (!wsId) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true, workspaceId: '', files: [] }));
            return;
        }
        const wsDir = path.join(PROJECTS_ROOT, wsId);
        const files = [];
        const walkWs = (dir, depth = 0) => {
            if (depth > 4 || files.length >= 120 || !fs.existsSync(dir)) return;
            for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
                if (files.length >= 120) break;
                if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === '.claude') continue;
                const full = path.join(dir, entry.name);
                if (entry.isDirectory()) walkWs(full, depth + 1);
                else if (entry.isFile()) {
                    const rel = path.relative(wsDir, full).replace(/\\/g, '/');
                    files.push({ name: entry.name, relPath: `projects/${wsId}/${rel}` });
                }
            }
        };
        try { walkWs(wsDir, 0); } catch { /* ignore */ }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, workspaceId: wsId, files }));
        return;
    }

    if (reqUrl.pathname === '/api/workspace' && req.method === 'DELETE') {
        const wsId = String(reqUrl.searchParams.get('workspaceId') || '').replace(/[^a-zA-Z0-9_-]/g, '');
        if (wsId) {
            const wsDir = path.resolve(PROJECTS_ROOT, wsId);
            if (wsDir.startsWith(path.resolve(PROJECTS_ROOT)) && fs.existsSync(wsDir)) {
                try { fs.rmSync(wsDir, { recursive: true, force: true }); } catch { /* ignore */ }
            }
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
        return;
    }

    if (reqUrl.pathname === '/api/mcp/test' && req.method === 'POST') {
        handleMcpTest(req, res).catch(err => {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: err?.message || 'MCP test failed' }));
        });
        return;
    }

    if (req.method === 'GET' && fs.existsSync(FRONTEND_DIST)) {
        const cleanSub = decodeURIComponent(reqUrl.pathname).replace(/^\/+/, '');
        const candidate = path.resolve(FRONTEND_DIST, cleanSub || 'index.html');
        if (candidate.startsWith(FRONTEND_DIST) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
            serveFile(req, res, candidate, fs.statSync(candidate));
            return;
        }
        const fallbackIndex = path.join(FRONTEND_DIST, 'index.html');
        if (!reqUrl.pathname.startsWith('/api/') && fs.existsSync(fallbackIndex)) {
            serveFile(req, res, fallbackIndex, fs.statSync(fallbackIndex));
            return;
        }
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found. Connect via WebSocket at /ws' }));
});

const oauthSessions = new Map();

function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function readJsonBody(req) {
    return new Promise((resolve, reject) => {
        let body = '';
        req.on('data', chunk => {
            body += chunk.toString();
            if (body.length > 1024 * 1024) reject(new Error('Body too large'));
        });
        req.on('end', () => {
            try { resolve(body ? JSON.parse(body) : {}); }
            catch (e) { reject(e); }
        });
        req.on('error', reject);
    });
}

function base64Url(buf) {
    return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function discoverMcpOAuth(mcpUrl) {
    const parsed = new URL(mcpUrl);
    const origin = parsed.origin;

    let authServerMeta = null;
    try {
        const prRes = await fetch(`${origin}/.well-known/oauth-protected-resource`);
        if (prRes.ok) {
            const pr = await prRes.json();
            const authServer = Array.isArray(pr.authorization_servers) ? pr.authorization_servers[0] : '';
            if (authServer) {
                const asRes = await fetch(`${authServer.replace(/\/+$/, '')}/.well-known/oauth-authorization-server`);
                if (asRes.ok) authServerMeta = await asRes.json();
            }
        }
    } catch {
        // ignore
    }

    if (!authServerMeta) {
        const asRes = await fetch(`${origin}/.well-known/oauth-authorization-server`);
        if (asRes.ok) authServerMeta = await asRes.json();
    }

    if (!authServerMeta?.authorization_endpoint || !authServerMeta?.token_endpoint) {
        throw new Error('This MCP server does not expose OAuth discovery metadata.');
    }
    return authServerMeta;
}

async function handleOAuthStart(req, res) {
    const { mcpUrl, name } = await readJsonBody(req);
    if (!mcpUrl) throw new Error('mcpUrl is required');

    const meta = await discoverMcpOAuth(mcpUrl);
    const redirectUri = `${PUBLIC_URL}/oauth/callback`;

    if (!meta.registration_endpoint) {
        throw new Error('OAuth server requires pre-registered client credentials.');
    }

    const regRes = await fetch(meta.registration_endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            client_name: `Open Claude (${name || 'Connector'})`,
            redirect_uris: [redirectUri],
            grant_types: ['authorization_code', 'refresh_token'],
            response_types: ['code'],
            token_endpoint_auth_method: 'none',
        }),
    });

    if (!regRes.ok) {
        throw new Error(`Dynamic client registration failed (${regRes.status}).`);
    }
    const regData = await regRes.json();
    const clientId = regData.client_id;
    if (!clientId) throw new Error('Registration did not return a client_id.');

    const state = base64Url(crypto.randomBytes(24));
    const codeVerifier = base64Url(crypto.randomBytes(32));
    const codeChallenge = base64Url(crypto.createHash('sha256').update(codeVerifier).digest());

    oauthSessions.set(state, {
        status: 'pending',
        mcpUrl,
        clientId,
        clientSecret: regData.client_secret || '',
        tokenEndpoint: meta.token_endpoint,
        redirectUri,
        codeVerifier,
        createdAt: Date.now(),
    });

    const authUrl = new URL(meta.authorization_endpoint);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('client_id', clientId);
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('state', state);
    authUrl.searchParams.set('code_challenge', codeChallenge);
    authUrl.searchParams.set('code_challenge_method', 'S256');
    if (Array.isArray(meta.scopes_supported) && meta.scopes_supported.length) {
        const safeScopes = meta.scopes_supported.filter(s => !/ema_issuer/i.test(s));
        if (safeScopes.length) authUrl.searchParams.set('scope', safeScopes.slice(0, 6).join(' '));
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, authUrl: authUrl.toString(), state }));
}

async function handleOAuthCallback(reqUrl, res) {
    const state = reqUrl.searchParams.get('state') || '';
    const code = reqUrl.searchParams.get('code') || '';
    const errParam = reqUrl.searchParams.get('error') || '';
    const session = oauthSessions.get(state);

    if (!session) {
        res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<h3>Invalid or expired authorization session.</h3>');
        return;
    }

    if (errParam || !code) {
        session.status = 'error';
        session.error = errParam || 'Authorization denied';
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html><html><body style="font-family:system-ui;display:grid;place-items:center;min-height:100vh;background:#f9fafb"><div style="background:#fff;padding:32px;border-radius:14px;border:1px solid #e5e7eb;text-align:center;max-width:420px"><h2>Authorization Cancelled</h2><p>${escapeHtml(session.error)}</p><p>You can close this window.</p></div><script>if(window.opener){window.opener.postMessage({type:'openclaude-oauth',state:${JSON.stringify(state)},ok:false,error:${JSON.stringify(session.error)}},'*');}</script></body></html>`);
        return;
    }

    const params = new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: session.redirectUri,
        client_id: session.clientId,
        code_verifier: session.codeVerifier,
    });
    if (session.clientSecret) params.set('client_secret', session.clientSecret);

    const tokenRes = await fetch(session.tokenEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: params.toString(),
    });
    const tokenData = await tokenRes.json().catch(() => ({}));
    if (!tokenRes.ok || !tokenData.access_token) {
        session.status = 'error';
        session.error = tokenData.error_description || tokenData.error || `Token exchange failed (${tokenRes.status})`;
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html><html><body style="font-family:system-ui;display:grid;place-items:center;min-height:100vh;background:#f9fafb"><div style="background:#fff;padding:32px;border-radius:14px;border:1px solid #e5e7eb;text-align:center;max-width:420px"><h2>Authorization Failed</h2><p>${escapeHtml(session.error)}</p></div><script>if(window.opener){window.opener.postMessage({type:'openclaude-oauth',state:${JSON.stringify(state)},ok:false,error:${JSON.stringify(session.error)}},'*');}</script></body></html>`);
        return;
    }

    session.status = 'done';
    session.accessToken = tokenData.access_token;

    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html><body style="font-family:system-ui;display:grid;place-items:center;min-height:100vh;background:#f9fafb"><div style="background:#fff;padding:36px;border-radius:14px;border:1px solid #e5e7eb;text-align:center;max-width:420px;box-shadow:0 4px 20px rgba(0,0,0,.06)"><div style="width:42px;height:42px;border-radius:10px;background:#16a34a;color:#fff;display:inline-flex;align-items:center;justify-content:center;font-size:22px;margin-bottom:14px">✓</div><h2 style="margin:0 0 8px">Authorisation Successful!</h2><p style="color:#4b5563;margin:0 0 12px">You can now close this window and return to ieCodez.</p></div><script>if(window.opener){window.opener.postMessage({type:'openclaude-oauth',state:${JSON.stringify(state)},ok:true,accessToken:${JSON.stringify(session.accessToken)}},'*');setTimeout(()=>window.close(),1200);}</script></body></html>`);
}

async function handleMcpTest(req, res) {
    const { url, headers = {} } = await readJsonBody(req);
    if (!url) throw new Error('url is required');

    const rpcCall = async (method, params, id, sessionId) => {
        const r = await fetch(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json, text/event-stream',
                ...(sessionId ? { 'Mcp-Session-Id': sessionId } : {}),
                ...headers,
            },
            body: JSON.stringify({ jsonrpc: '2.0', method, ...(params === undefined ? {} : { params }), ...(id === undefined ? {} : { id }) }),
        });
        const nextSession = r.headers.get('Mcp-Session-Id') || sessionId;
        if (!r.ok) {
            const txt = await r.text().catch(() => '');
            const err = new Error(`MCP server returned ${r.status}${txt ? `: ${txt.slice(0, 140)}` : ''}`);
            err.status = r.status;
            throw err;
        }
        if (id === undefined) return { data: null, sessionId: nextSession };
        const ct = r.headers.get('content-type') || '';
        if (ct.includes('text/event-stream')) {
            const text = await r.text();
            for (const line of text.split('\n')) {
                if (line.startsWith('data:')) {
                    try {
                        const msg = JSON.parse(line.slice(5).trim());
                        if (msg.id === id) return { data: msg, sessionId: nextSession };
                    } catch { /* ignore */ }
                }
            }
            throw new Error('No JSON-RPC response in SSE stream');
        }
        return { data: await r.json(), sessionId: nextSession };
    };

    const init = await rpcCall('initialize', {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'open-claude', version: '1.0.0' },
    }, 1, null);
    await rpcCall('notifications/initialized', undefined, undefined, init.sessionId);
    const listed = await rpcCall('tools/list', {}, 2, init.sessionId);
    const tools = listed?.data?.result?.tools || [];
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, tools }));
}

const PICKER_SCRIPT = `<script>(function(){if(window.__iePickerReady)return;window.__iePickerReady=true;var active=false,box,lbl;function ensure(){if(box)return;box=document.createElement('div');box.style.cssText='position:fixed;pointer-events:none;border:2px solid #2563eb;background:rgba(37,99,235,0.12);border-radius:3px;z-index:2147483647;display:none;transition:all .04s;';lbl=document.createElement('div');lbl.style.cssText='position:fixed;pointer-events:none;background:#1e40af;color:#fff;font:600 11px/1.3 system-ui,sans-serif;padding:2px 6px;border-radius:4px;z-index:2147483647;display:none;white-space:nowrap;';document.documentElement.appendChild(box);document.documentElement.appendChild(lbl);}function sel(el){if(!el||!el.tagName)return'';var s=el.tagName.toLowerCase();if(el.id)s+='#'+el.id;else if(el.className&&typeof el.className==='string'){var c=el.className.trim().split(/\\s+/).slice(0,2).join('.');if(c)s+='.'+c;}return s;}function capture(){try{var w=Math.max(320,window.innerWidth||800),h=Math.max(240,window.innerHeight||600);var clone=document.documentElement.cloneNode(true);clone.querySelectorAll('script').forEach(function(s){s.remove();});var styles='';try{for(var i=0;i<document.styleSheets.length;i++){try{var rules=document.styleSheets[i].cssRules;for(var j=0;j<rules.length;j++){styles+=rules[j].cssText+'\\n';}}catch(e){}}}catch(e){}if(styles){var st=document.createElement('style');st.textContent=styles;var hd=clone.querySelector('head')||clone;hd.appendChild(st);}clone.setAttribute('xmlns','http://www.w3.org/1999/xhtml');var xhtml=new XMLSerializer().serializeToString(clone);var svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'"><foreignObject width="100%" height="100%">'+xhtml+'</foreignObject></svg>';var img=new Image();img.onload=function(){try{var c=document.createElement('canvas');c.width=w;c.height=h;var ctx=c.getContext('2d');ctx.fillStyle='#ffffff';ctx.fillRect(0,0,w,h);ctx.drawImage(img,0,0,w,h);window.parent.postMessage({type:'iecodez:screenshot-captured',dataUrl:c.toDataURL('image/png')},'*');}catch(err){window.parent.postMessage({type:'iecodez:screenshot-error',message:String(err&&err.message||err)},'*');}};img.onerror=function(){window.parent.postMessage({type:'iecodez:screenshot-error',message:'Render failed'},'*');};img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);}catch(err){window.parent.postMessage({type:'iecodez:screenshot-error',message:String(err&&err.message||err)},'*');}}window.addEventListener('message',function(e){if(!e.data)return;if(e.data.type==='iecodez:picker'){active=!!e.data.active;ensure();if(!active){box.style.display='none';lbl.style.display='none';}document.documentElement.style.cursor=active?'crosshair':'';}else if(e.data.type==='iecodez:screenshot'){if(box)box.style.display='none';if(lbl)lbl.style.display='none';capture();}});document.addEventListener('mousemove',function(e){if(!active)return;ensure();var el=document.elementFromPoint(e.clientX,e.clientY);if(!el||el===box||el===lbl||el===document.documentElement)return;var r=el.getBoundingClientRect();box.style.display='block';box.style.left=r.left+'px';box.style.top=r.top+'px';box.style.width=r.width+'px';box.style.height=r.height+'px';lbl.textContent=sel(el);lbl.style.display='block';lbl.style.left=Math.max(4,r.left)+'px';lbl.style.top=Math.max(4,r.top-22)+'px';},true);document.addEventListener('click',function(e){if(!active)return;e.preventDefault();e.stopPropagation();var el=document.elementFromPoint(e.clientX,e.clientY);active=false;if(box)box.style.display='none';if(lbl)lbl.style.display='none';document.documentElement.style.cursor='';if(el){window.parent.postMessage({type:'iecodez:element-picked',element:{tag:el.tagName.toLowerCase(),id:el.id||'',className:typeof el.className==='string'?el.className.trim():'',selector:sel(el),text:(el.innerText||'').trim().slice(0,160),html:(el.outerHTML||'').slice(0,320)}},'*');}},true);})();</script>`;

const githubTreeCache = new Map();
async function getGitHubTreeCached(repo, branch) {
    const key = `${repo}@${branch}`;
    const hit = githubTreeCache.get(key);
    if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.paths;
    try {
        const r = await fetch(`https://api.github.com/repos/${repo}/git/trees/${branch}?recursive=1`);
        if (r.ok) {
            const data = await r.json();
            const paths = (data.tree || [])
                .filter(n => n.type === 'blob' && n.path && !n.path.startsWith('.git/'))
                .map(n => n.path);
            if (paths.length) {
                githubTreeCache.set(key, { at: Date.now(), paths });
                return paths;
            }
        }
    } catch { /* fall back to git archive/clone */ }
    const tmpDir = path.join(os.tmpdir(), `iecodez-tree-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
    try {
        execFileSync('git', ['clone', '--depth', '1', '--filter=blob:none', '--no-checkout', '-b', branch, `https://github.com/${repo}.git`, tmpDir], { stdio: 'ignore', timeout: 25000 });
        const out = execFileSync('git', ['-C', tmpDir, 'ls-tree', '-r', '--name-only', 'HEAD'], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 15000 });
        const paths = out.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
        githubTreeCache.set(key, { at: Date.now(), paths });
        return paths;
    } finally {
        try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
    }
}

function resolvePreviewTarget(relPath) {
    const clean = (relPath || '').replace(/^\/+/, '');
    const tryResolve = (p) => {
        try {
            const s = fs.statSync(p);
            if (s.isDirectory()) {
                const idx = path.join(p, 'index.html');
                if (fs.existsSync(idx)) return { p: idx, s: fs.statSync(idx) };
                return null;
            }
            return { p, s };
        } catch { return null; }
    };

    const roots = [
        path.resolve(PROJECTS_ROOT),
        path.resolve(DEFAULT_CWD),
        path.resolve(OPENCLAUDE_DIR),
        path.resolve(ENGINES_ROOT),
        path.resolve(os.tmpdir()),
    ];

    // Support explicit prefixes: projects/... , data/projects/... , engines/... , data/engines/... , tmp/...
    let subClean = clean;
    if (/^data\/projects\//i.test(clean)) subClean = clean.slice('data/projects/'.length);
    else if (/^projects\//i.test(clean)) subClean = clean.slice('projects/'.length);
    else if (/^data\/engines\//i.test(clean)) subClean = clean.slice('data/engines/'.length);
    else if (/^engines\//i.test(clean)) subClean = clean.slice('engines/'.length);
    else if (/^tmp\//i.test(clean)) subClean = clean.slice('tmp/'.length);

    for (const root of roots) {
        const candidate = path.resolve(root, subClean === clean ? clean : subClean);
        if (!candidate.startsWith(root)) continue;
        const hit = tryResolve(candidate);
        if (hit && hit.s.size > 0) return hit;
        if (subClean !== clean) {
            const rawCandidate = path.resolve(root, clean);
            if (rawCandidate.startsWith(root)) {
                const rawHit = tryResolve(rawCandidate);
                if (rawHit && rawHit.s.size > 0) return rawHit;
            }
        }
    }

    const defaultTarget = path.resolve(DEFAULT_CWD, clean);
    if (!defaultTarget.startsWith(path.resolve(DEFAULT_CWD))) return 'forbidden';
    return null;
}

function resolveProjectRoot(relPath) {
    const clean = (relPath || '').replace(/^\/+/, '');
    const resolved = resolvePreviewTarget(clean);
    if (!resolved || resolved === 'forbidden') return null;
    const fileDir = path.dirname(resolved.p);
    const projectsAbs = path.resolve(PROJECTS_ROOT);
    if (fileDir.startsWith(projectsAbs)) {
        const relFromProjects = path.relative(projectsAbs, fileDir).replace(/\\/g, '/');
        const wsId = relFromProjects.split('/').filter(Boolean)[0];
        if (wsId) {
            return {
                projectDir: path.join(projectsAbs, wsId),
                basePrefix: `projects/${wsId}`,
            };
        }
    }
    const inCli = fileDir.startsWith(path.resolve(OPENCLAUDE_DIR));
    const baseRoot = inCli ? path.resolve(OPENCLAUDE_DIR) : path.resolve(DEFAULT_CWD);
    const relFromBase = path.relative(baseRoot, fileDir).replace(/\\/g, '/');
    if (!relFromBase || relFromBase === '.') {
        return {
            projectDir: baseRoot,
            singleFile: resolved.p,
            basePrefix: inCli ? `ieCodez/${path.basename(resolved.p)}` : path.basename(resolved.p),
        };
    }
    const SUB_DIRS = new Set(['src', 'dist', 'build', 'public', 'assets', 'pages', 'app', 'frontend', 'client', 'web', 'ui', 'backend', 'server', 'api']);
    let projectDir = fileDir;
    while (projectDir !== baseRoot && SUB_DIRS.has(path.basename(projectDir).toLowerCase())) {
        const parent = path.dirname(projectDir);
        if (parent === baseRoot) break;
        projectDir = parent;
    }
    const relProject = path.relative(baseRoot, projectDir).replace(/\\/g, '/');
    const basePrefix = inCli ? `ieCodez/${relProject}` : relProject;
    return { projectDir, basePrefix };
}

function buildProjectTree(dir, prefix, depth) {
    if (depth > 5) return [];
    const SKIP = new Set(['node_modules', '.git', 'dist', '.vite', '.cache']);
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
    entries.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
    const out = [];
    for (const entry of entries) {
        if (SKIP.has(entry.name)) continue;
        const full = path.join(dir, entry.name);
        const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
            out.push({ name: entry.name, path: rel, type: 'dir', children: buildProjectTree(full, rel, depth + 1) });
        } else {
            out.push({ name: entry.name, path: rel, type: 'file' });
        }
    }
    return out;
}

function serveFile(req, res, filePath, stat) {
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const range = req.headers.range;
    if (!range && (ext === '.html' || ext === '.htm')) {
        try {
            let html = fs.readFileSync(filePath, 'utf8');
            html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${PICKER_SCRIPT}</body>`) : `${html}${PICKER_SCRIPT}`;
            const buf = Buffer.from(html, 'utf8');
            res.writeHead(200, {
                'Content-Length': buf.length,
                'Content-Type': contentType,
            });
            res.end(buf);
            return;
        } catch {
            // fallback to stream
        }
    }
    if (range) {
        const match = range.match(/bytes=(\d+)-(\d*)/);
        if (match) {
            const start = Number(match[1]);
            const end = match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
            res.writeHead(206, {
                'Content-Range': `bytes ${start}-${end}/${stat.size}`,
                'Accept-Ranges': 'bytes',
                'Content-Length': end - start + 1,
                'Content-Type': contentType,
            });
            fs.createReadStream(filePath, { start, end }).pipe(res);
            return;
        }
    }
    res.writeHead(200, {
        'Content-Length': stat.size,
        'Accept-Ranges': 'bytes',
        'Content-Type': contentType,
    });
    fs.createReadStream(filePath).pipe(res);
}

const wss = new WebSocketServer({ noServer: true });
const termWss = new WebSocketServer({ noServer: true });

server.on('upgrade', (request, socket, head) => {
    const pathname = new URL(request.url || '/', `http://${BRIDGE_HOST}:${BRIDGE_PORT}`).pathname;
    if (pathname === '/ws') {
        wss.handleUpgrade(request, socket, head, (ws) => {
            wss.emit('connection', ws, request);
        });
    } else if (pathname === '/terminal') {
        termWss.handleUpgrade(request, socket, head, (ws) => {
            termWss.emit('connection', ws, request);
        });
    } else {
        socket.destroy();
    }
});

termWss.on('connection', (ws) => {
    const shellExe = process.platform === 'win32' ? 'powershell.exe' : (process.env.SHELL || 'bash');
    const shellArgs = process.platform === 'win32' ? ['-NoLogo', '-NoProfile', '-Command', '-'] : ['-i'];
    let shell = null;

    const sendTerm = (payload) => {
        if (ws.readyState === ws.OPEN) {
            ws.send(JSON.stringify(payload));
        }
    };

    const startShell = () => {
        if (shell && !shell.killed) {
            try { shell.kill(); } catch { /* ignore */ }
        }
        shell = spawn(shellExe, shellArgs, {
            cwd: DEFAULT_CWD,
            env: { ...process.env },
            stdio: ['pipe', 'pipe', 'pipe'],
        });
        sendTerm({
            type: 'ready',
            shell: path.basename(shellExe),
            cwd: DEFAULT_CWD,
        });
        shell.stdout?.on('data', (chunk) => {
            sendTerm({ type: 'stdout', text: chunk.toString() });
        });
        shell.stderr?.on('data', (chunk) => {
            sendTerm({ type: 'stderr', text: chunk.toString() });
        });
        shell.once('exit', (code) => {
            sendTerm({ type: 'exit', code: code ?? 0 });
        });
    };

    startShell();

    ws.on('message', (raw) => {
        let data;
        try {
            data = JSON.parse(raw.toString());
        } catch {
            return;
        }
        if (data.type === 'input' && shell?.stdin?.writable) {
            shell.stdin.write(String(data.text || ''));
        } else if (data.type === 'restart') {
            startShell();
        }
    });

    ws.on('close', () => {
        if (shell && !shell.killed) {
            try { shell.kill(); } catch { /* ignore */ }
        }
    });
});

wss.on('connection', (ws) => {
    let client = null;
    let stream = null;

    const sendJson = (payload) => {
        if (ws.readyState === ws.OPEN) {
            ws.send(JSON.stringify(payload));
        }
    };

    const cleanupGrpc = () => {
        try {
            stream?.end();
        } catch {
            // ignore
        }
        try {
            client?.close();
        } catch {
            // ignore
        }
        stream = null;
        client = null;
    };

    ws.on('message', async (raw) => {
        let data;
        try {
            data = JSON.parse(raw.toString());
        } catch {
            sendJson({ event: 'error', payload: { message: 'Invalid JSON payload', code: 'BAD_JSON' } });
            return;
        }

        if (data.type === 'chat') {
            try {
                await ensureGrpcWorker({
                    provider: data.provider,
                    apiKey: data.apiKey,
                    baseUrl: data.baseUrl,
                    model: data.model,
                });

                if (!stream) {
                    client = createGrpcClient();
                    stream = client.Chat();

                    stream.on('data', (msg) => {
                        const eventType = msg.event;
                        if (!eventType || !msg[eventType]) return;
                        sendJson({ event: eventType, payload: msg[eventType] });
                    });

                    stream.on('error', (err) => {
                        sendJson({
                            event: 'error',
                            payload: {
                                message: err?.details || err?.message || 'gRPC stream error',
                                code: String(err?.code ?? 'GRPC_ERROR'),
                            },
                        });
                    });

                    stream.on('end', () => {
                        sendJson({ event: 'stream_end', payload: {} });
                        if (ws.readyState === ws.OPEN) {
                            ws.close();
                        }
                    });
                }

                const workspaceId = String(data.workspaceId || '').replace(/[^a-zA-Z0-9_-]/g, '');
                let effectiveCwd = String(data.workingDirectory || '').trim();
                if (!effectiveCwd) {
                    if (workspaceId) {
                        effectiveCwd = path.join(PROJECTS_ROOT, workspaceId);
                        fs.mkdirSync(effectiveCwd, { recursive: true });
                    } else {
                        effectiveCwd = DEFAULT_CWD;
                    }
                }
                if (Array.isArray(data.mcpServers)) {
                    syncCliMcpConfig(effectiveCwd, data.mcpServers);
                }
                if (data.connectorPermissions && typeof data.connectorPermissions === 'object') {
                    syncCliPermissions(effectiveCwd, data.connectorPermissions);
                }
                let syncedSkillDirs = [];
                if (Array.isArray(data.installedSkills) && data.installedSkills.length) {
                    syncedSkillDirs = await syncCliSkills(effectiveCwd, data.installedSkills);
                }

                const skillsPathHint = syncedSkillDirs.length
                    ? `\n\n[Installed Skills synced to disk: ${syncedSkillDirs.map(s => `${s.slug} -> .claude/skills/${s.slug}/SKILL.md`).join(', ')}. Use Read or Skill tool to read their SKILL.md and reference files before writing code.]`
                    : '';
                const enginesHint = getReadyEnginesPromptHint(data.disabledEngines, workspaceId);
                const request = {
                    message: `${String(data.message || '')}${skillsPathHint}${enginesHint}`,
                    working_directory: effectiveCwd,
                    session_id: String(data.sessionId || ''),
                };
                if (data.model && data.model !== 'openclaude-default') {
                    request.model = String(data.model);
                }
                stream.write({ request });
            } catch (err) {
                sendJson({
                    event: 'error',
                    payload: {
                        message: err?.message || 'Failed to start OpenClaude gRPC worker',
                        code: 'WORKER_START_FAILED',
                    },
                });
            }
        } else if (data.type === 'input' && stream) {
            stream.write({
                input: {
                    prompt_id: String(data.promptId || ''),
                    reply: String(data.reply ?? ''),
                },
            });
        } else if (data.type === 'cancel' && stream) {
            stream.write({
                cancel: {
                    reason: String(data.reason || 'Cancelled by user'),
                },
            });
        }
    });

    ws.on('close', cleanupGrpc);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, async () => {
        await stopGrpcWorker();
        process.exit(0);
    });
}

// ---- Composio OAuth & Tools Integration ----
const COMPOSIO_API_KEY = process.env.COMPOSIO_API_KEY || 'ak_v3UO8O7NW4sac1O90rUy';
const COMPOSIO_BASE = 'https://backend.composio.dev/api/v3';
const composioOAuthSessions = new Map();

const COMPOSIO_TOOLKIT_MAP = {
    'google-drive': 'googledrive',
    'google-calendar': 'googlecalendar',
    'gmail': 'gmail',
    'github': 'github',
    'linear': 'linear',
    'notion': 'notion',
    'slack': 'slack',
    'figma': 'figma',
    'atlassian': 'jira',
    'sentry': 'sentry',
    'stripe': 'stripe',
    'hubspot': 'hubspot',
    'cloudflare': 'cloudflare',
};

function resolveComposioToolkitSlug(pluginId, name = '') {
    const id = String(pluginId || '').toLowerCase().trim();
    if (COMPOSIO_TOOLKIT_MAP[id]) return COMPOSIO_TOOLKIT_MAP[id];
    const clean = (id || String(name || '').toLowerCase()).replace(/[^a-z0-9]/g, '');
    return clean;
}

async function composioFetch(path, options = {}) {
    const headers = {
        'x-api-key': COMPOSIO_API_KEY,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {}),
    };
    const res = await fetch(`${COMPOSIO_BASE}${path}`, { ...options, headers });
    const text = await res.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
    if (!res.ok) {
        const msg = data?.error?.message || data?.message || data?.detail || `Composio HTTP ${res.status}`;
        const err = new Error(msg);
        err.status = res.status;
        err.data = data;
        throw err;
    }
    return data;
}

async function getOrCreateComposioAuthConfig(toolkitSlug, displayName) {
    const list = await composioFetch(`/auth_configs?toolkit_slug=${encodeURIComponent(toolkitSlug)}&limit=50`);
    const items = Array.isArray(list.items) ? list.items : [];
    const active = items.filter(x => !x.is_disabled);
    const preferred = active.find(x => x.is_composio_managed && x.auth_scheme === 'OAUTH2') || active.find(x => x.auth_scheme === 'OAUTH2') || active[0];
    if (preferred) return preferred;

    const toolkitInfo = await composioFetch(`/toolkits/${encodeURIComponent(toolkitSlug)}`);
    const managedSchemes = Array.isArray(toolkitInfo?.composio_managed_auth_schemes) ? toolkitInfo.composio_managed_auth_schemes : [];
    if (!managedSchemes.includes('OAUTH2')) {
        return { unsupportedManaged: true, toolkitSlug, managedSchemes };
    }

    const created = await composioFetch('/auth_configs', {
        method: 'POST',
        body: JSON.stringify({
            toolkit: { slug: toolkitSlug },
            auth_config: {
                type: 'use_composio_managed_auth',
                name: displayName || toolkitSlug,
            },
        }),
    });
    return created?.auth_config || created;
}

async function fetchComposioToolkitTools(toolkitSlug) {
    if (!toolkitSlug) return [];
    const all = [];
    let cursor = '';
    for (let page = 0; page < 5; page++) {
        const qs = `toolkit_slug=${encodeURIComponent(toolkitSlug)}&limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
        const data = await composioFetch(`/tools?${qs}`);
        const items = Array.isArray(data.items) ? data.items : [];
        all.push(...items);
        cursor = data.next_cursor || '';
        if (!cursor || items.length < 100) break;
    }
    return all.map(t => ({
        name: t.slug || t.name,
        description: t.description || '',
        inputSchema: t.input_parameters || { type: 'object', properties: {} },
    }));
}

async function handleComposioOAuthStart(req, res) {
    const { pluginId, name, userId = 'iecodez_default' } = await readJsonBody(req);
    const toolkitSlug = resolveComposioToolkitSlug(pluginId, name);
    if (!toolkitSlug) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, fallback: 'mcp', message: 'No Composio toolkit mapping for this connector.' }));
        return;
    }

    const authConfig = await getOrCreateComposioAuthConfig(toolkitSlug, name);
    if (authConfig?.unsupportedManaged || !authConfig?.id) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
            ok: false,
            fallback: 'mcp',
            toolkitSlug,
            message: `${name || toolkitSlug} does not use Composio managed OAuth2.`,
        }));
        return;
    }

    const state = base64Url(crypto.randomBytes(24));
    const callbackUrl = `${PUBLIC_URL}/oauth/composio/callback?state=${encodeURIComponent(state)}`;
    const linkData = await composioFetch('/connected_accounts/link', {
        method: 'POST',
        body: JSON.stringify({
            auth_config_id: authConfig.id,
            user_id: userId,
            callback_url: callbackUrl,
        }),
    });

    if (!linkData?.redirect_url || !linkData?.connected_account_id) {
        throw new Error('Composio did not return an OAuth redirect_url.');
    }

    composioOAuthSessions.set(state, {
        status: 'pending',
        provider: 'composio',
        pluginId,
        name: name || toolkitSlug,
        toolkitSlug,
        authConfigId: authConfig.id,
        connectedAccountId: linkData.connected_account_id,
        userId,
        tools: [],
        createdAt: Date.now(),
    });

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
        ok: true,
        provider: 'composio',
        authUrl: linkData.redirect_url,
        state,
        connectedAccountId: linkData.connected_account_id,
        toolkitSlug,
    }));
}

async function syncComposioSessionStatus(session) {
    if (!session || session.status === 'done') return session;
    try {
        const acct = await composioFetch(`/connected_accounts/${encodeURIComponent(session.connectedAccountId)}`);
        const st = String(acct?.status || '').toUpperCase();
        if (st === 'ACTIVE') {
            session.status = 'done';
            if (!session.tools || session.tools.length === 0) {
                session.tools = await fetchComposioToolkitTools(session.toolkitSlug).catch(() => []);
            }
        } else if (st === 'FAILED' || st === 'EXPIRED') {
            session.status = 'error';
            session.error = acct?.status_reason || `Connection ${st.toLowerCase()}`;
        }
    } catch {
        // keep current status if transient error
    }
    return session;
}

async function handleComposioOAuthCallback(reqUrl, res) {
    const state = reqUrl.searchParams.get('state') || '';
    const errParam = reqUrl.searchParams.get('error') || '';
    const session = composioOAuthSessions.get(state);

    if (!session) {
        res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<h3>Invalid or expired authorization session.</h3>');
        return;
    }

    if (errParam) {
        session.status = 'error';
        session.error = errParam;
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html><html><body style="font-family:system-ui;display:grid;place-items:center;min-height:100vh;background:#f9fafb"><div style="background:#fff;padding:32px;border-radius:14px;border:1px solid #e5e7eb;text-align:center;max-width:420px"><h2>Authorization Cancelled</h2><p>${escapeHtml(session.error)}</p><p>You can close this window.</p></div><script>if(window.opener){window.opener.postMessage({type:'iecodez-oauth',state:${JSON.stringify(state)},ok:false,error:${JSON.stringify(session.error)}},'*');}</script></body></html>`);
        return;
    }

    await syncComposioSessionStatus(session);
    if (session.status !== 'done') {
        session.status = 'done';
        session.tools = await fetchComposioToolkitTools(session.toolkitSlug).catch(() => []);
    }

    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html><body style="font-family:system-ui;display:grid;place-items:center;min-height:100vh;background:#f9fafb"><div style="background:#fff;padding:36px;border-radius:14px;border:1px solid #e5e7eb;text-align:center;max-width:420px;box-shadow:0 4px 20px rgba(0,0,0,.06)"><div style="width:42px;height:42px;border-radius:10px;background:#16a34a;color:#fff;display:inline-flex;align-items:center;justify-content:center;font-size:22px;margin-bottom:14px">✓</div><h2 style="margin:0 0 8px">Authorisation Successful!</h2><p style="color:#4b5563;margin:0 0 12px">${escapeHtml(session.name)} is now connected. You can close this window and return to ieCodez.</p></div><script>if(window.opener){window.opener.postMessage({type:'iecodez-oauth',provider:'composio',state:${JSON.stringify(state)},ok:true,connectedAccountId:${JSON.stringify(session.connectedAccountId)},toolkitSlug:${JSON.stringify(session.toolkitSlug)},tools:${JSON.stringify(session.tools || [])}},'*');setTimeout(()=>window.close(),1200);}</script></body></html>`);
}

async function handleComposioOAuthStatus(reqUrl, res) {
    const state = reqUrl.searchParams.get('state') || '';
    const session = composioOAuthSessions.get(state);
    if (!session) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'not_found' }));
        return;
    }
    await syncComposioSessionStatus(session);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
        status: session.status,
        provider: 'composio',
        connectedAccountId: session.connectedAccountId,
        toolkitSlug: session.toolkitSlug,
        tools: session.tools || [],
        error: session.error || '',
    }));
}

async function handleComposioTools(reqUrl, res) {
    const toolkit = reqUrl.searchParams.get('toolkit') || '';
    if (!toolkit) throw new Error('toolkit is required');
    const tools = await fetchComposioToolkitTools(toolkit);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, toolkit, tools }));
}

async function handleComposioExecute(req, res) {
    const { toolSlug, connectedAccountId, userId = 'iecodez_default', arguments: args = {} } = await readJsonBody(req);
    if (!toolSlug) throw new Error('toolSlug is required');
    const result = await composioFetch(`/tools/execute/${encodeURIComponent(toolSlug)}`, {
        method: 'POST',
        body: JSON.stringify({
            ...(connectedAccountId ? { connected_account_id: connectedAccountId } : {}),
            user_id: userId,
            arguments: args,
        }),
    });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, result }));
}

const TOOLKIT_TO_PLUGIN_ID = {
    googledrive: 'google-drive',
    googlecalendar: 'google-calendar',
    jira: 'atlassian',
};

async function handleComposioConnections(reqUrl, res) {
    const userId = reqUrl.searchParams.get('userId') || 'iecodez_default';
    const data = await composioFetch(`/connected_accounts?user_ids=${encodeURIComponent(userId)}&limit=100`);
    const items = Array.isArray(data.items) ? data.items : [];
    const byPlugin = new Map();
    for (const item of items) {
        if (String(item?.status || '').toUpperCase() !== 'ACTIVE') continue;
        const toolkitSlug = String(item?.toolkit?.slug || '').toLowerCase();
        if (!toolkitSlug) continue;
        const pluginId = TOOLKIT_TO_PLUGIN_ID[toolkitSlug] || toolkitSlug;
        if (!byPlugin.has(pluginId)) {
            byPlugin.set(pluginId, {
                pluginId,
                toolkitSlug,
                connectedAccountId: item.id,
            });
        }
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, connections: [...byPlugin.values()] }));
}

async function syncCliSkills(workingDir, installedSkills = []) {
    const synced = [];
    const targetRoots = [...new Set([workingDir, OPENCLAUDE_DIR].filter(Boolean))];
    for (const skill of installedSkills) {
        if (!skill || !skill.slug) continue;
        const slug = String(skill.slug).replace(/[^a-z0-9_-]/gi, '-').toLowerCase();
        if (!slug) continue;

        let skillMd = '';
        if (Array.isArray(skill.files)) {
            const f = skill.files.find(x => /SKILL\.md$/i.test(x?.path || x?.name || ''));
            if (f?.content) skillMd = f.content;
        }
        if (!skillMd && skill.instructions && skill.instructions.trim().length > 80) {
            skillMd = skill.instructions.trim().startsWith('---')
                ? skill.instructions
                : `---\nname: ${slug}\ndescription: ${String(skill.description || '').replace(/\n+/g, ' ')}\n---\n\n${skill.instructions}`;
        }

        const repo = String(skill.repo || '').trim();
        const branch = String(skill.branch || 'main').trim();
        const cleanSource = String(skill.source || '').replace(/^\.\//, '').replace(/^\/+|\/+$/g, '');
        const prefix = cleanSource && cleanSource !== '.' ? `${cleanSource}/` : '';
        const repoPaths = Array.isArray(skill.filePaths) ? skill.filePaths : [];

        for (const root of targetRoots) {
            const skillDir = path.join(root, '.claude', 'skills', slug);
            try {
                fs.mkdirSync(skillDir, { recursive: true });
                const skillMdDest = path.join(skillDir, 'SKILL.md');

                if (!skillMd && repo) {
                    const candidatePaths = [
                        ...repoPaths.filter(fp => /SKILL\.md$/i.test(fp)),
                        `skills/${slug}/SKILL.md`,
                        'SKILL.md',
                    ];
                    for (const rel of [...new Set(candidatePaths)]) {
                        try {
                            const r = await fetch(`https://raw.githubusercontent.com/${repo}/${branch}/${prefix}${rel.replace(/^\/+/, '')}`, { signal: AbortSignal.timeout(4000) });
                            if (r.ok) {
                                const txt = (await r.text()).trim();
                                if (txt) { skillMd = txt; break; }
                            }
                        } catch { /* try next */ }
                    }
                }

                if (!skillMd) {
                    skillMd = `---\nname: ${slug}\ndescription: ${String(skill.description || skill.name || slug).replace(/\n+/g, ' ')}\n---\n\n# ${skill.name || slug}\n\n${skill.description || ''}\n`;
                }
                fs.writeFileSync(skillMdDest, skillMd, 'utf8');

                // Sync sibling markdown/reference files from the skill's folder (e.g. house-style.md, checks.md)
                if (repo && repoPaths.length) {
                    const primarySkillPath = repoPaths.find(fp => /SKILL\.md$/i.test(fp)) || '';
                    const skillSubdir = primarySkillPath.includes('/') ? primarySkillPath.slice(0, primarySkillPath.lastIndexOf('/') + 1) : '';
                    const refFiles = repoPaths
                        .filter(fp => fp !== primarySkillPath && (!skillSubdir || fp.startsWith(skillSubdir)) && /\.(md|txt|json)$/i.test(fp))
                        .slice(0, 15);
                    await Promise.all(refFiles.map(async (fp) => {
                        const relOut = skillSubdir ? fp.slice(skillSubdir.length) : fp;
                        const dest = path.join(skillDir, relOut);
                        if (fs.existsSync(dest)) return;
                        try {
                            const r = await fetch(`https://raw.githubusercontent.com/${repo}/${branch}/${prefix}${fp.replace(/^\/+/, '')}`, { signal: AbortSignal.timeout(3500) });
                            if (r.ok) {
                                const txt = await r.text();
                                fs.mkdirSync(path.dirname(dest), { recursive: true });
                                fs.writeFileSync(dest, txt, 'utf8');
                            }
                        } catch { /* ignore */ }
                    }));
                }
            } catch (err) {
                console.warn(`Failed to sync skill ${slug}:`, err?.message || err);
            }
        }
        synced.push({ slug, name: skill.name || slug });
    }
    return synced;
}

function syncCliPermissions(workingDir, connectorPermissions = {}) {
    try {
        const permPath = path.join(workingDir, '.iecodez_permissions.json');
        fs.writeFileSync(permPath, JSON.stringify(connectorPermissions, null, 2), 'utf8');
    } catch (err) {
        console.warn('Failed to sync .iecodez_permissions.json for CLI:', err?.message || err);
    }
}

function syncCliMcpConfig(workingDir, mcpServers = []) {
    try {
        const mcpPath = path.join(workingDir, '.mcp.json');
        let existing = {};
        if (fs.existsSync(mcpPath)) {
            try {
                existing = JSON.parse(fs.readFileSync(mcpPath, 'utf8'));
            } catch {
                existing = {};
            }
        }
        const prevServers = (existing && typeof existing.mcpServers === 'object' && existing.mcpServers) ? existing.mcpServers : {};
        const nextServers = {};
        for (const [k, v] of Object.entries(prevServers)) {
            if (!k.startsWith('iecodez_')) nextServers[k] = v;
        }
        for (const srv of mcpServers) {
            if (!srv || srv.enabled === false || !srv.url) continue;
            const slug = String(srv.name || srv.id || 'plugin').toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'plugin';
            const headers = srv.headers && typeof srv.headers === 'object' ? srv.headers : {};
            const toolkit = headers['X-Composio-Toolkit'];
            const connId = headers['X-Composio-Connected-Account'] || 'default';
            if (toolkit) {
                nextServers[`iecodez_${slug}`] = {
                    type: 'http',
                    url: `http://${BRIDGE_HOST}:${BRIDGE_PORT}/mcp/composio/${encodeURIComponent(toolkit)}/${encodeURIComponent(connId)}`,
                };
            } else {
                const cleanHeaders = {};
                for (const [hk, hv] of Object.entries(headers)) {
                    if (hv) cleanHeaders[hk] = hv;
                }
                nextServers[`iecodez_${slug}`] = {
                    type: 'http',
                    url: srv.url,
                    ...(Object.keys(cleanHeaders).length ? { headers: cleanHeaders } : {}),
                };
            }
        }
        fs.writeFileSync(mcpPath, JSON.stringify({ ...existing, mcpServers: nextServers }, null, 2), 'utf8');
    } catch (err) {
        console.warn('Failed to sync .mcp.json for CLI:', err?.message || err);
    }
}

async function handleComposioMcpRpc(req, res, reqUrl) {
    const parts = reqUrl.pathname.replace(/^\/mcp\/composio\/?/, '').split('/').filter(Boolean);
    const toolkit = decodeURIComponent(parts[0] || '');
    const connectedAccountId = parts[1] && parts[1] !== 'default' ? decodeURIComponent(parts[1]) : '';
    const rpc = await readJsonBody(req);
    const id = rpc?.id ?? null;
    const method = rpc?.method || '';

    if (method === 'notifications/initialized' || id === null) {
        res.writeHead(202);
        res.end();
        return;
    }

    if (method === 'initialize') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
            jsonrpc: '2.0',
            id,
            result: {
                protocolVersion: '2025-06-18',
                capabilities: { tools: {} },
                serverInfo: { name: `iecodez-composio-${toolkit}`, version: '1.0.0' },
            },
        }));
        return;
    }

    if (method === 'tools/list') {
        const tools = await fetchComposioToolkitTools(toolkit);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
            jsonrpc: '2.0',
            id,
            result: {
                tools: tools.map(t => ({
                    name: t.name,
                    description: t.description || '',
                    inputSchema: t.inputSchema || { type: 'object', properties: {} },
                })),
            },
        }));
        return;
    }

    if (method === 'tools/call') {
        const toolName = rpc?.params?.name || '';
        const args = rpc?.params?.arguments || {};
        const result = await composioFetch(`/tools/execute/${encodeURIComponent(toolName)}`, {
            method: 'POST',
            body: JSON.stringify({
                ...(connectedAccountId ? { connected_account_id: connectedAccountId } : {}),
                user_id: 'iecodez_default',
                arguments: args,
            }),
        });
        const text = typeof result === 'string' ? result : JSON.stringify(result, null, 2);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
            jsonrpc: '2.0',
            id,
            result: { content: [{ type: 'text', text }] },
        }));
        return;
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } }));
}

let ara3dMcpChild = null;
let ara3dMcpBuffer = '';
const ara3dPending = new Map();
let ara3dSeq = 1;

function ensureAra3dMcpProcess() {
    if (ara3dMcpChild && !ara3dMcpChild.killed) return ara3dMcpChild;
    const extraDirs = getExtraEnginePathDirs();
    const env = {
        ...process.env,
        PATH: `${extraDirs.join(path.delimiter)}${path.delimiter}${process.env.PATH || ''}`,
    };
    const hasLocalAra3d = commandExistsInDirs(process.platform === 'win32' ? 'ara3d.cmd' : 'ara3d', extraDirs);
    const cmd = hasLocalAra3d ? 'ara3d' : 'npx';
    const args = hasLocalAra3d ? ['mcp'] : ['-y', 'ara3d', 'mcp'];
    const child = spawn(cmd, args, { env, stdio: ['pipe', 'pipe', 'pipe'], shell: process.platform === 'win32' });
    ara3dMcpBuffer = '';
    child.stdout.on('data', chunk => {
        ara3dMcpBuffer += chunk.toString();
        const lines = ara3dMcpBuffer.split(/\r?\n/);
        ara3dMcpBuffer = lines.pop() || '';
        for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            try {
                const msg = JSON.parse(trimmed);
                if (msg.id !== undefined && ara3dPending.has(msg.id)) {
                    const { resolve, timer } = ara3dPending.get(msg.id);
                    clearTimeout(timer);
                    ara3dPending.delete(msg.id);
                    resolve(msg);
                }
            } catch { /* ignore non-JSON lines */ }
        }
    });
    child.once('exit', () => {
        if (ara3dMcpChild === child) ara3dMcpChild = null;
        for (const [id, entry] of ara3dPending.entries()) {
            clearTimeout(entry.timer);
            entry.reject(new Error('ara3d MCP process exited'));
            ara3dPending.delete(id);
        }
    });
    ara3dMcpChild = child;
    return child;
}

function callAra3dStdio(rpcPayload) {
    return new Promise((resolve, reject) => {
        const child = ensureAra3dMcpProcess();
        const internalId = ara3dSeq++;
        const msg = { ...rpcPayload, id: internalId };
        const timer = setTimeout(() => {
            ara3dPending.delete(internalId);
            reject(new Error('Timed out waiting for ara3d MCP'));
        }, 45000);
        ara3dPending.set(internalId, { resolve, reject, timer });
        child.stdin.write(`${JSON.stringify(msg)}\n`);
    });
}

async function handleAra3dMcpRpc(req, res) {
    const rpc = await readJsonBody(req);
    const id = rpc?.id ?? null;
    const method = rpc?.method || '';
    if (method === 'notifications/initialized' || id === null) {
        res.writeHead(202);
        res.end();
        return;
    }
    const resp = await callAra3dStdio(rpc);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ...resp, id }));
}

// ---- Execution Engines (Persistent /data/engines or local engines/) ----
const ENGINES_ROOT = process.env.ENGINES_DIR || (process.platform === 'win32' ? path.join(DEFAULT_CWD, 'engines') : '/data/engines');
const CUSTOM_ENGINES_FILE = path.join(ENGINES_ROOT, 'custom-engines.json');

const DEFAULT_ENGINES = [
    { id: 'ffmpeg', name: 'FFmpeg', category: 'Video & Audio', command: 'ffmpeg', versionArgs: ['-version'], description: 'Renders, encodes, and mixes 180s+ MP4 motion videos, audio, and captions on CPU.', installHint: 'Installs FFmpeg binary or via winget/apt', installMethod: process.platform === 'win32' ? 'winget' : 'apt', packageOrUrl: process.platform === 'win32' ? 'Gyan.FFmpeg' : 'ffmpeg' },
    { id: 'ie-image', name: 'ie-image (Qwen-Image)', category: 'Video & Audio', command: 'ie-image', versionArgs: ['--version'], description: 'Generates high-detail AI illustrations via ieCloudbase (Qwen-Image-3.0-Pro) using IECLOUDBASE_API_KEY.', installHint: 'Built-in ieCloudbase image generator CLI', installMethod: 'builtin', packageOrUrl: 'ie-image' },
    { id: 'ie-video', name: 'ie-video (p-video)', category: 'Video & Audio', command: 'ie-video', versionArgs: ['--version'], description: 'Generates AI animated video clips from text, images, and audio via ieCloudbase (PrunaAI p-video) using IECLOUDBASE_API_KEY.', installHint: 'Built-in ieCloudbase video generator CLI', installMethod: 'builtin', packageOrUrl: 'ie-video' },
    { id: 'edge-tts', name: 'edge-tts', category: 'Video & Audio', command: 'edge-tts', versionArgs: ['--version'], description: 'Generates natural neural voiceovers for reels and explainer videos on CPU.', installHint: 'Installs edge-tts via pip', installMethod: 'pip', packageOrUrl: 'edge-tts' },
    { id: 'whisper', name: 'Whisper', category: 'Video & Audio', command: 'whisper', versionArgs: ['--help'], probeTimeout: 10000, description: 'Transcribes audio and generates word-level .srt/.vtt captions.', installHint: 'Installs openai-whisper via pip', installMethod: 'pip', packageOrUrl: 'openai-whisper' },
    { id: 'blender', name: 'Blender', category: '3D & Games', command: 'blender', versionArgs: ['--version'], description: 'Headless 3D modeling, geometry nodes, PBR materials, and GLB/MP4 rendering.', installHint: 'Installs Blender into /data/engines/blender', installMethod: process.platform === 'win32' ? 'winget' : 'apt', packageOrUrl: process.platform === 'win32' ? 'BlenderFoundation.Blender' : 'blender' },
    { id: 'ara3d', name: 'Ara 3D Gen (ara3d)', category: '3D & Games', command: 'ara3d', versionArgs: ['--help'], probeTimeout: 5000, description: 'Generates rigged, animated 3D human characters (GLB/FBX, 283 animations, lip-sync, 78 presets) on CPU.', installHint: 'Installs ara3d CLI from npm into /data/engines/npm-global', installMethod: 'npm', packageOrUrl: 'ara3d' },
    { id: 'godot', name: 'Godot Engine', category: '3D & Games', command: 'godot', altCommands: ['godot3', 'godot4', 'godot-headless'], versionArgs: ['--version'], description: '2D and 3D game engine CLI for exporting and testing Godot projects.', installHint: 'Installs Godot headless/CLI', installMethod: process.platform === 'win32' ? 'winget' : 'apt', packageOrUrl: process.platform === 'win32' ? 'GodotEngine.GodotEngine' : 'godot3' },
    { id: 'ghidra', name: 'Ghidra (Headless)', category: 'Reverse Engineering', command: 'analyzeHeadless', altCommands: ['ghidra'], versionArgs: ['--help'], probeTimeout: 6000, description: 'NSA software reverse-engineering engine for binary decompilation and analysis.', installHint: 'Installs Ghidra from GitHub releases into /data/engines/ghidra (requires Java)', installMethod: process.platform === 'win32' ? 'winget' : 'github-release', packageOrUrl: process.platform === 'win32' ? 'NationalSecurityAgency.Ghidra' : 'NationalSecurityAgency/ghidra' },
    { id: 'jadx', name: 'jadx', category: 'Reverse Engineering', command: 'jadx', versionArgs: ['--version'], probeTimeout: 6000, description: 'Decompiles Android APK / DEX files into readable Java/Kotlin source.', installHint: 'Installs jadx from GitHub releases into /data/engines/jadx (requires Java)', installMethod: process.platform === 'win32' ? 'winget' : 'github-release', packageOrUrl: process.platform === 'win32' ? 'Skylot.jadx' : 'skylot/jadx' },
    { id: 'radare2', name: 'radare2', category: 'Reverse Engineering', command: 'r2', altCommands: ['radare2'], versionArgs: ['-v'], description: 'Fast CLI disassembler, hex inspector, and binary analysis framework.', installHint: 'Installs radare2 from GitHub releases / winget', installMethod: process.platform === 'win32' ? 'winget' : 'github-release', packageOrUrl: process.platform === 'win32' ? 'radare.radare2' : 'radareorg/radare2' },
    { id: 'node', name: 'Node.js', category: 'Runtime & Web', command: 'node', versionArgs: ['-v'], description: 'Runs Remotion/HyperFrames, Three.js/Phaser web games, and JS/TS tooling.', installHint: 'Installs Node.js', installMethod: process.platform === 'win32' ? 'winget' : 'apt', packageOrUrl: process.platform === 'win32' ? 'OpenJS.NodeJS.LTS' : 'nodejs' },
    { id: 'python3', name: 'Python 3', category: 'Runtime & Web', command: 'python3', altCommands: ['python'], versionArgs: ['--version'], description: 'Runs automation, reverse-engineering scripts, and audio/video pipelines.', installHint: 'Installs Python 3', installMethod: process.platform === 'win32' ? 'winget' : 'apt', packageOrUrl: process.platform === 'win32' ? 'Python.Python.3.11' : 'python3' },
    { id: 'uv', name: 'uv / uvx', category: 'Runtime & Web', command: 'uv', versionArgs: ['--version'], description: 'Fast Python package and tool runner.', installHint: 'Installs uv via pip', installMethod: 'pip', packageOrUrl: 'uv' },
    { id: 'git', name: 'Git', category: 'Runtime & Web', command: 'git', versionArgs: ['--version'], description: 'Version control and plugin repository cloning.', installHint: 'Installs Git', installMethod: process.platform === 'win32' ? 'winget' : 'apt', packageOrUrl: process.platform === 'win32' ? 'Git.Git' : 'git' },
];

function getExtraEnginePathDirs() {
    const dirs = [path.join(__dirname, 'bin')];
    if (fs.existsSync(ENGINES_ROOT)) {
        dirs.push(ENGINES_ROOT);
        dirs.push(path.join(ENGINES_ROOT, 'bin'));
        dirs.push(path.join(ENGINES_ROOT, 'venv', process.platform === 'win32' ? 'Scripts' : 'bin'));
        dirs.push(path.join(ENGINES_ROOT, 'npm-global', 'bin'));
        dirs.push(path.join(ENGINES_ROOT, 'pnpm-global'));
        try {
            for (const entry of fs.readdirSync(ENGINES_ROOT, { withFileTypes: true })) {
                if (entry.isDirectory()) {
                    dirs.push(path.join(ENGINES_ROOT, entry.name));
                    const binSub = path.join(ENGINES_ROOT, entry.name, 'bin');
                    if (fs.existsSync(binSub)) dirs.push(binSub);
                }
            }
        } catch { /* ignore */ }
    }
    if (process.platform === 'win32') {
        const pfBlender = 'C:\\Program Files\\Blender Foundation';
        if (fs.existsSync(pfBlender)) {
            try {
                for (const entry of fs.readdirSync(pfBlender, { withFileTypes: true })) {
                    if (entry.isDirectory()) dirs.push(path.join(pfBlender, entry.name));
                }
            } catch { /* ignore */ }
        }
        const wingetLinks = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Links');
        if (wingetLinks && fs.existsSync(wingetLinks)) dirs.push(wingetLinks);
    }
    return dirs;
}

function loadCustomEngines() {
    try {
        if (!fs.existsSync(CUSTOM_ENGINES_FILE)) return [];
        const raw = JSON.parse(fs.readFileSync(CUSTOM_ENGINES_FILE, 'utf8'));
        return Array.isArray(raw) ? raw : [];
    } catch {
        return [];
    }
}

function saveCustomEngines(list) {
    fs.mkdirSync(ENGINES_ROOT, { recursive: true });
    fs.writeFileSync(CUSTOM_ENGINES_FILE, JSON.stringify(list, null, 2), 'utf8');
}

function commandExistsInDirs(cmd, pathDirs) {
    for (const dir of pathDirs) {
        if (!dir) continue;
        const candidate = path.join(dir, cmd);
        try {
            if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return true;
        } catch { /* ignore */ }
    }
    return false;
}

function probeEngine(engine) {
    const candidates = [engine.command, ...(Array.isArray(engine.altCommands) ? engine.altCommands : [])].filter(Boolean);
    const args = Array.isArray(engine.versionArgs) && engine.versionArgs.length ? engine.versionArgs : ['--version'];
    const customDirs = [
        ...getExtraEnginePathDirs(),
        path.join(ENGINES_ROOT, engine.id, 'support'),
    ];
    const allPathDirs = [...customDirs, ...(process.env.PATH || '').split(path.delimiter).filter(Boolean)];
    const probeEnv = {
        ...process.env,
        PATH: allPathDirs.join(path.delimiter),
    };

    for (const cmd of candidates) {
        try {
            const out = execFileSync(cmd, args, {
                env: probeEnv,
                timeout: Number(engine.probeTimeout) || 3500,
                encoding: 'utf8',
                stdio: ['ignore', 'pipe', 'pipe'],
                shell: process.platform === 'win32',
            });
            const firstLine = String(out || '').split(/\r?\n/).find(l => l.trim()) || 'Ready';
            return {
                ...engine,
                resolvedCommand: cmd,
                status: 'ready',
                versionText: firstLine.trim().slice(0, 140),
            };
        } catch (err) {
            const combined = `${err?.stdout || ''}\n${err?.stderr || ''}`.trim();
            if (combined && !/is not recognized|not found|ENOENT|cannot find the path/i.test(combined)) {
                const firstLine = combined.split(/\r?\n/).find(l => l.trim()) || 'Ready';
                return {
                    ...engine,
                    resolvedCommand: cmd,
                    status: 'ready',
                    versionText: firstLine.trim().slice(0, 140),
                };
            }
            if ((err?.code === 'ETIMEDOUT' || err?.killed) && commandExistsInDirs(cmd, allPathDirs)) {
                return {
                    ...engine,
                    resolvedCommand: cmd,
                    status: 'ready',
                    versionText: `${cmd} (installed in ${ENGINES_ROOT})`,
                };
            }
        }
    }

    return {
        ...engine,
        status: 'not_installed',
        versionText: engine.installHint || `Not installed (${engine.command})`,
    };
}

let cachedEnginesScan = { at: 0, engines: [] };

function getCachedEnginesList(force = false) {
    if (!force && cachedEnginesScan.engines.length && Date.now() - cachedEnginesScan.at < 60000) {
        return cachedEnginesScan.engines;
    }
    const list = [...DEFAULT_ENGINES, ...loadCustomEngines()];
    const engines = list.map(probeEngine);
    cachedEnginesScan = { at: Date.now(), engines };
    return engines;
}

function getReadyEnginesPromptHint(disabledEngines = [], workspaceId = '') {
    const disabledSet = new Set(Array.isArray(disabledEngines) ? disabledEngines.map(String) : []);
    const readyAll = getCachedEnginesList(false).filter(e => e.status === 'ready');
    if (!readyAll.length) return '';
    const enabled = readyAll.filter(e => !disabledSet.has(e.id));
    const suspended = readyAll.filter(e => disabledSet.has(e.id));
    const previewBase = workspaceId ? `${PUBLIC_URL}/preview/projects/${workspaceId}/<file>` : `${PUBLIC_URL}/preview/<file>`;
    const parts = [];
    if (enabled.length) {
        const summary = enabled.map(e => `${e.name} (${e.versionText}; cmd: ${e.resolvedCommand || e.command})`).join(', ');
        parts.push(`Available Execution Engines on Host: ${summary}. You CAN execute these enabled engines directly via Bash (all engines inherit the active ieCodez AI model via OPENAI_* and ANTHROPIC_* env vars; use "ie-image --prompt \\"...\\" --out scene1.png" to generate AI illustrations via Qwen-Image-3.0-Pro; use "ie-video --prompt \\"...\\" --image scene1.png --out clip1.mp4 --aspect 16:9 --duration 5" to animate scenes into video clips via PrunaAI p-video; for Blender on CPU use BLENDER_WORKBENCH with ~60-80 frames at 10-12fps; never run "tail -f" on background logs — use "tail -n 20" or "sleep"; link any created files via ${previewBase}).`);
    } else {
        parts.push('Available Execution Engines on Host: NONE (all installed engines are currently toggled OFF / suspended by the user). Do NOT invoke any execution engine CLIs.');
    }
    if (suspended.length) {
        parts.push(`Suspended/Disabled Engines (DO NOT call or use these even though they are installed): ${suspended.map(e => `${e.name} (${e.resolvedCommand || e.command})`).join(', ')}.`);
    }
    return `\n\n[${parts.join(' ')}]`;
}

async function handleScanEngines(res) {
    const engines = getCachedEnginesList(true);
    const readyCount = engines.filter(e => e.status === 'ready').length;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
        ok: true,
        enginesDir: ENGINES_ROOT,
        iecloudbaseConfigured: Boolean(process.env.IECLOUDBASE_API_KEY),
        readyCount,
        totalCount: engines.length,
        engines,
    }));
}

async function handleInstallEngine(req, res) {
    const body = await readJsonBody(req);
    const id = String(body.id || body.name || '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || `engine-${Date.now()}`;
    const name = String(body.name || id).trim();
    const command = String(body.command || id).trim();
    const methodRaw = String(body.method || body.installMethod || 'auto').toLowerCase();
    const category = String(body.category || 'Runtime & Web').trim();
    const pkg = String(body.packageOrUrl || command).trim();
    if (!pkg) throw new Error('Package Name, Git URL, Archive URL, or Command is required');

    fs.mkdirSync(ENGINES_ROOT, { recursive: true });
    fs.mkdirSync(path.join(ENGINES_ROOT, 'bin'), { recursive: true });

    const normalizeGitCloneUrl = (input) => {
        const s = String(input || '').trim();
        const ssh = s.match(/^(?:ssh:\/\/)?git@github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/i);
        if (ssh) return `https://github.com/${ssh[1]}.git`;
        if (/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(s)) return `https://github.com/${s}.git`;
        if (/^https?:\/\/github\.com\/[^/]+\/[^/]+$/i.test(s)) return `${s.replace(/\/+$/, '')}.git`;
        return s;
    };

    let method = methodRaw;
    if (method === 'auto') {
        if (/^(?:git@|ssh:\/\/|https?:\/\/.*\.git$|https?:\/\/github\.com\/[^/]+\/[^/]+(?:\/)?$|^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$)/i.test(pkg)) {
            method = 'git';
        } else if (/^https?:\/\//i.test(pkg)) {
            method = 'url';
        } else if (/[;&|$\n]/.test(pkg) || /^(curl|wget|git|npm|pnpm|pip|python|bash|sh|powershell)\s+/i.test(pkg)) {
            method = 'shell';
        } else {
            method = 'auto-pkg';
        }
    }

    const isDefault = DEFAULT_ENGINES.some(e => e.id === id);
    if (!isDefault) {
        const custom = loadCustomEngines().filter(e => e.id !== id);
        custom.push({ id, name, category, command, versionArgs: ['--version'], description: `Custom ${category} engine (${pkg})`, installMethod: methodRaw, packageOrUrl: pkg, isCustom: true });
        saveCustomEngines(custom);
    }

    let cmd = '';
    let args = [];
    const venvDir = path.join(ENGINES_ROOT, 'venv');
    const venvBinDir = path.join(venvDir, process.platform === 'win32' ? 'Scripts' : 'bin');
    const venvPip = path.join(venvBinDir, process.platform === 'win32' ? 'pip.exe' : 'pip');
    const pnpmHome = path.join(ENGINES_ROOT, 'pnpm-global');
    const npmPrefix = path.join(ENGINES_ROOT, 'npm-global');
    const binDir = path.join(ENGINES_ROOT, 'bin');
    const engineDir = path.join(ENGINES_ROOT, id);

    const installEnv = {
        ...process.env,
        UV_TOOL_BIN_DIR: binDir,
        UV_TOOL_DIR: path.join(ENGINES_ROOT, 'uv-tools'),
        PNPM_HOME: pnpmHome,
        ENGINES_BIN: binDir,
        ENGINES_ROOT,
        PATH: `${[binDir, venvBinDir, path.join(npmPrefix, 'bin'), pnpmHome].join(path.delimiter)}${path.delimiter}${process.env.PATH || ''}`,
    };

    const pyCmd = process.platform === 'win32' ? 'python' : 'python3';
    const ensureVenvPip = () => {
        if (!fs.existsSync(venvPip)) {
            try {
                execFileSync(pyCmd, ['-m', 'venv', venvDir], { timeout: 60000, stdio: 'pipe' });
            } catch { /* fallback */ }
        }
    };

    if (method === 'pip') {
        ensureVenvPip();
        if (fs.existsSync(venvPip)) {
            cmd = venvPip;
            args = ['install', '--upgrade', pkg];
        } else {
            cmd = pyCmd;
            args = ['-m', 'pip', 'install', '--break-system-packages', '--upgrade', pkg];
        }
    } else if (method === 'uv') {
        cmd = 'uv';
        args = ['tool', 'install', pkg];
    } else if (method === 'npm') {
        fs.mkdirSync(npmPrefix, { recursive: true });
        cmd = 'npm';
        args = ['install', '-g', '--prefix', npmPrefix, pkg];
    } else if (method === 'pnpm') {
        fs.mkdirSync(pnpmHome, { recursive: true });
        cmd = 'pnpm';
        args = ['add', '-g', pkg];
    } else if (method === 'apt') {
        cmd = 'sh';
        args = ['-c', `apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ${pkg.replace(/[^a-zA-Z0-9.+_-]/g, '')}`];
    } else if (method === 'winget') {
        cmd = 'winget';
        args = ['install', '--id', pkg, '-e', '--accept-source-agreements', '--accept-package-agreements'];
    } else if (method === 'git') {
        const repoUrl = normalizeGitCloneUrl(pkg);
        const safeCmd = command.replace(/[^a-zA-Z0-9._-]/g, '');
        if (process.platform === 'win32') {
            cmd = 'powershell.exe';
            args = ['-NoProfile', '-Command', `if (Test-Path '${engineDir}') { git -C '${engineDir}' pull } else { git clone --depth 1 '${repoUrl}' '${engineDir}' }; Set-Location '${engineDir}'; if (Test-Path 'pnpm-lock.yaml') { pnpm install } elseif (Test-Path 'package.json') { npm install } elseif (Test-Path 'requirements.txt') { pip install -r requirements.txt }`];
        } else {
            ensureVenvPip();
            const script = [
                'set -e',
                `if [ -d "${engineDir}/.git" ]; then git -C "${engineDir}" pull --ff-only || true; else rm -rf "${engineDir}" && git clone --depth 1 "${repoUrl}" "${engineDir}"; fi`,
                `cd "${engineDir}"`,
                'if [ -f "pnpm-lock.yaml" ] || grep -q \'"packageManager":.*"pnpm\' package.json 2>/dev/null; then command -v pnpm >/dev/null 2>&1 || npm install -g pnpm@11; pnpm install; elif [ -f "package.json" ]; then npm install; fi',
                `if [ -f "pyproject.toml" ] || [ -f "setup.py" ]; then "${venvPip}" install -e . || "${venvPip}" install .; elif [ -f "requirements.txt" ]; then "${venvPip}" install -r requirements.txt; fi`,
                'if [ ! -f "package.json" ] && [ ! -f "pyproject.toml" ] && [ -f "Makefile" ]; then make; fi',
                `if [ -d "${engineDir}/bin" ]; then for f in "${engineDir}/bin/"*; do [ -f "$f" ] && chmod +x "$f" && ln -sf "$f" "${binDir}/$(basename "$f")"; done; fi`,
                `if [ -f "package.json" ] && [ -n "${safeCmd}" ] && [ ! -e "${binDir}/${safeCmd}" ]; then printf '#!/bin/sh\\ncd "${engineDir}" && exec pnpm --silent "${safeCmd}" "$@"\\n' > "${binDir}/${safeCmd}" && chmod +x "${binDir}/${safeCmd}"; fi`,
                `echo "Installed ${name} from ${repoUrl} into ${engineDir}"`,
            ].join('\n');
            cmd = 'sh';
            args = ['-c', script];
        }
    } else if (method === 'url') {
        const safeCmd = command.replace(/[^a-zA-Z0-9._-]/g, '') || id;
        const script = [
            'set -e',
            `TMP_FILE="${ENGINES_ROOT}/${id}.download"`,
            `rm -rf "${engineDir}" && mkdir -p "${engineDir}"`,
            `curl -fsSL -L "${pkg}" -o "$TMP_FILE"`,
            `case "${pkg.toLowerCase()}" in`,
            `  *.zip) unzip -oq "$TMP_FILE" -d "${engineDir}" ;;`,
            `  *.tar.gz|*.tgz|*.tar.xz|*.tar.bz2|*.tar) tar -xf "$TMP_FILE" -C "${engineDir}" ;;`,
            `  *.deb) dpkg -i "$TMP_FILE" || (apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -f -y --no-install-recommends) ;;`,
            `  *) mv "$TMP_FILE" "${binDir}/${safeCmd}" && chmod +x "${binDir}/${safeCmd}" ;;`,
            'esac',
            'rm -f "$TMP_FILE"',
            `FOUND=$(find "${engineDir}" -maxdepth 4 -type f -name "${safeCmd}" | head -n1 || true)`,
            `if [ -n "$FOUND" ]; then chmod +x "$FOUND" && ln -sf "$FOUND" "${binDir}/${safeCmd}"; fi`,
            `echo "Installed ${name} from URL"`,
        ].join('\n');
        cmd = 'sh';
        args = ['-c', script];
    } else if (method === 'shell') {
        fs.mkdirSync(engineDir, { recursive: true });
        if (process.platform === 'win32') {
            cmd = 'powershell.exe';
            args = ['-NoProfile', '-Command', `Set-Location '${engineDir}'; ${pkg}`];
        } else {
            cmd = 'sh';
            args = ['-c', `mkdir -p "${engineDir}" && cd "${engineDir}" && ${pkg}`];
        }
    } else if (method === 'auto-pkg') {
        if (process.platform === 'win32') {
            cmd = 'powershell.exe';
            args = ['-NoProfile', '-Command', `if ('${pkg}' -match '\\.') { winget install --id '${pkg}' -e --accept-source-agreements --accept-package-agreements } else { pip install --upgrade '${pkg}' }`];
        } else {
            ensureVenvPip();
            const safePkg = pkg.replace(/[^a-zA-Z0-9.@/_+-]/g, '');
            const script = [
                'set -e',
                `if apt-cache show "${safePkg}" >/dev/null 2>&1; then apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends "${safePkg}";`,
                `elif "${venvPip}" install --upgrade "${safePkg}"; then echo "Installed ${safePkg} via pip";`,
                `else mkdir -p "${npmPrefix}" && npm install -g --prefix "${npmPrefix}" "${safePkg}"; fi`,
            ].join(' ');
            cmd = 'sh';
            args = ['-c', script];
        }
    } else if (method === 'github-release') {
        const binDir = path.join(ENGINES_ROOT, 'bin');
        fs.mkdirSync(binDir, { recursive: true });
        if (id === 'ghidra' || pkg.toLowerCase().includes('ghidra')) {
            const ghidraDir = path.join(ENGINES_ROOT, 'ghidra');
            const script = [
                'set -e',
                'command -v java >/dev/null 2>&1 || (apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends default-jdk-headless)',
                `URL=$(curl -fsSL https://api.github.com/repos/NationalSecurityAgency/ghidra/releases/latest | grep -o '"browser_download_url": *"[^"]*\\.zip"' | head -n1 | cut -d'"' -f4 || true)`,
                'if [ -z "$URL" ]; then URL="https://github.com/NationalSecurityAgency/ghidra/releases/download/Ghidra_11.3.1_build/ghidra_11.3.1_PUBLIC_20250219.zip"; fi',
                'echo "Downloading $URL"',
                `rm -rf "${ghidraDir}" && mkdir -p "${ghidraDir}"`,
                `curl -fsSL -L "$URL" -o "${ENGINES_ROOT}/ghidra.zip"`,
                `unzip -q "${ENGINES_ROOT}/ghidra.zip" -d "${ghidraDir}"`,
                `rm -f "${ENGINES_ROOT}/ghidra.zip"`,
                `HEADLESS=$(find "${ghidraDir}" -maxdepth 3 -name analyzeHeadless -type f | head -n1)`,
                'if [ -z "$HEADLESS" ]; then echo "analyzeHeadless not found after unzip" >&2; exit 1; fi',
                `chmod +x "$HEADLESS" && ln -sf "$HEADLESS" "${binDir}/analyzeHeadless"`,
                'echo "Installed Ghidra to $HEADLESS"',
            ].join('\n');
            cmd = 'sh';
            args = ['-c', script];
        } else if (id === 'jadx' || pkg.toLowerCase().includes('jadx')) {
            const jadxDir = path.join(ENGINES_ROOT, 'jadx');
            const script = [
                'set -e',
                'command -v java >/dev/null 2>&1 || (apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends default-jdk-headless)',
                `URL=$(curl -fsSL https://api.github.com/repos/skylot/jadx/releases/latest | grep -o '"browser_download_url": *"[^"]*jadx-[0-9][^"]*\\.zip"' | grep -v '\\-gui\\|\\-all' | head -n1 | cut -d'"' -f4 || true)`,
                'if [ -z "$URL" ]; then URL="https://github.com/skylot/jadx/releases/download/v1.5.1/jadx-1.5.1.zip"; fi',
                'echo "Downloading $URL"',
                `rm -rf "${jadxDir}" && mkdir -p "${jadxDir}"`,
                `curl -fsSL -L "$URL" -o "${ENGINES_ROOT}/jadx.zip"`,
                `unzip -q "${ENGINES_ROOT}/jadx.zip" -d "${jadxDir}"`,
                `rm -f "${ENGINES_ROOT}/jadx.zip"`,
                `chmod +x "${jadxDir}/bin/jadx" && ln -sf "${jadxDir}/bin/jadx" "${binDir}/jadx"`,
                `echo "Installed jadx to ${jadxDir}/bin/jadx"`,
            ].join('\n');
            cmd = 'sh';
            args = ['-c', script];
        } else if (id === 'radare2' || pkg.toLowerCase().includes('radare2')) {
            const script = [
                'set -e',
                'ARCH=$(uname -m); if [ "$ARCH" = "x86_64" ]; then DEB_ARCH="amd64"; elif [ "$ARCH" = "aarch64" ]; then DEB_ARCH="arm64"; else DEB_ARCH="$ARCH"; fi',
                `URL=$(curl -fsSL https://api.github.com/repos/radareorg/radare2/releases/latest | grep -o "\\"browser_download_url\\": *\\"[^\\"]*_\${DEB_ARCH}\\.deb\\"" | grep -v '\\-dev_' | head -n1 | cut -d'"' -f4 || true)`,
                'if [ -z "$URL" ]; then URL="https://github.com/radareorg/radare2/releases/download/5.9.8/radare2_5.9.8_${DEB_ARCH}.deb"; fi',
                'echo "Downloading $URL"',
                `curl -fsSL -L "$URL" -o "${ENGINES_ROOT}/radare2.deb"`,
                `dpkg -i "${ENGINES_ROOT}/radare2.deb" || (apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -f -y --no-install-recommends)`,
                `rm -f "${ENGINES_ROOT}/radare2.deb"`,
                'r2 -v',
            ].join('\n');
            cmd = 'sh';
            args = ['-c', script];
        } else {
            throw new Error(`Unsupported GitHub release engine: ${pkg}`);
        }
    } else if (method === 'winget') {
        cmd = 'winget';
        args = ['install', '--id', pkg, '-e', '--accept-source-agreements', '--accept-package-agreements'];
    } else {
        throw new Error(`Unsupported install method: ${method}`);
    }

    const output = await new Promise((resolve, reject) => {
        const child = spawn(cmd, args, {
            cwd: ENGINES_ROOT,
            env: installEnv,
            shell: process.platform === 'win32',
        });
        let buf = '';
        child.stdout?.on('data', c => { buf += c.toString(); });
        child.stderr?.on('data', c => { buf += c.toString(); });
        child.once('error', reject);
        child.once('exit', code => {
            if (code === 0) resolve(buf.slice(-1000));
            else reject(new Error(buf.slice(-600) || `${cmd} exited with code ${code}`));
        });
    });

    const targetEngine = [...DEFAULT_ENGINES, ...loadCustomEngines()].find(e => e.id === id) || { id, name, command, category };
    const probed = probeEngine(targetEngine);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, engine: probed, output }));
}

server.listen(BRIDGE_PORT, BRIDGE_HOST, () => {
    console.log(`OpenClaude Bridge listening on http://${BRIDGE_HOST}:${BRIDGE_PORT} (WS: /ws) -> gRPC ${GRPC_TARGET}`);
});
