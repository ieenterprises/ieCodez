// MCP client for the browser: Streamable HTTP transport only (JSON-RPC over POST,
// responses as JSON or SSE). stdio servers cannot run in a browser tab.
import { readStreamLines } from './llm/clients.js';

const slug = value => String(value).toLowerCase().replace(/[^a-z0-9_]+/g, '-').replace(/^-+|-+$/g, '') || 'server';

export const mcpFunctionName = (server, toolName) => `${slug(server.name)}__${slug(toolName)}`.slice(0, 64);

export function loadMcpServers() {
    try {
        const value = JSON.parse(localStorage.getItem('mcp_servers') || '[]');
        return Array.isArray(value) ? value.filter(server => server && typeof server.id === 'string' && typeof server.name === 'string' && /^https?:\/\//i.test(server.url || '')) : [];
    } catch { return []; }
}

export function saveMcpServers(servers) {
    localStorage.setItem('mcp_servers', JSON.stringify(servers));
}

export class McpClient {
    constructor(url, { headers = {} } = {}) {
        this.url = url;
        this.headers = headers;
        this.sessionId = null;
        this.nextId = 1;
        this.serverInfo = null;
    }

    async rpc(method, params, { signal, notification = false } = {}) {
        const id = notification ? undefined : this.nextId++;
        const response = await fetch(this.url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json, text/event-stream',
                ...(this.sessionId ? { 'Mcp-Session-Id': this.sessionId } : {}),
                ...this.headers
            },
            body: JSON.stringify({ jsonrpc: '2.0', method, ...(params === undefined ? {} : { params }), ...(id === undefined ? {} : { id }) }),
            signal
        });
        const session = response.headers.get('Mcp-Session-Id');
        if (session) this.sessionId = session;
        if (notification) {
            if (!response.ok) throw new Error(`MCP server returned ${response.status} for ${method}`);
            return null;
        }
        if (!response.ok) {
            const detail = await response.text().catch(() => '');
            throw new Error(`MCP server returned ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ''}`);
        }
        if ((response.headers.get('content-type') || '').includes('text/event-stream')) {
            for await (const lines of readStreamLines(response.body)) {
                for (const line of lines) {
                    if (!line.startsWith('data:')) continue;
                    let message;
                    try { message = JSON.parse(line.slice(5).trim()); } catch { continue; }
                    if (message.id === id) return message;
                }
            }
            throw new Error('MCP stream closed before answering the request');
        }
        return response.json();
    }

    async connect(signal) {
        const init = await this.rpc('initialize', {
            protocolVersion: '2025-06-18',
            capabilities: {},
            clientInfo: { name: 'open-claude', version: '1.0.0' }
        }, { signal });
        if (init?.error) throw new Error(init.error.message || 'MCP initialize failed');
        this.serverInfo = init?.result?.serverInfo || null;
        await this.rpc('notifications/initialized', undefined, { signal, notification: true });
        return init?.result;
    }

    async listTools(signal) {
        const result = await this.rpc('tools/list', {}, { signal });
        if (result?.error) throw new Error(result.error.message || 'MCP tools/list failed');
        return result?.result?.tools || [];
    }

    async callTool(name, args, signal) {
        const result = await this.rpc('tools/call', { name, arguments: args }, { signal });
        if (result?.error) throw new Error(result.error.message || 'MCP tools/call failed');
        const text = (result?.result?.content || []).map(part => part.type === 'text' ? part.text : `[${part.type} content]`).join('\n');
        if (result?.result?.isError) throw new Error(text || 'The tool reported an error');
        return text;
    }

    async readResource(uri, signal) {
        const result = await this.rpc('resources/read', { uri }, { signal });
        if (result?.error) throw new Error(result.error.message || 'MCP resources/read failed');
        const contents = Array.isArray(result?.result?.contents) ? result.result.contents : [];
        return contents[0]?.text || '';
    }

    async callToolRich(name, args, signal, metaUiUri = '') {
        const result = await this.rpc('tools/call', { name, arguments: args }, { signal });
        if (result?.error) throw new Error(result.error.message || 'MCP tools/call failed');
        const parts = Array.isArray(result?.result?.content) ? result.result.content : [];
        const text = parts.map(part => part.type === 'text' ? part.text : (part.type === 'resource' ? `[MCP App Resource: ${part.resource?.uri || ''}]` : `[${part.type} content]`)).join('\n');
        if (result?.result?.isError) throw new Error(text || 'The tool reported an error');
        const resourceUri = result?.result?._meta?.ui?.resourceUri || parts.find(p => p.type === 'resource' && p.resource?.uri?.startsWith('ui://'))?.resource?.uri || metaUiUri || '';
        let uiHtml = parts.find(p => p.type === 'resource' && typeof p.resource?.text === 'string' && /<html|<div|<svg/i.test(p.resource.text))?.resource?.text || '';
        if (!uiHtml && resourceUri) {
            try { uiHtml = await this.readResource(resourceUri, signal); } catch { /* ignore */ }
        }
        return { text, uiHtml, resourceUri };
    }
}

const BRIDGE_HTTP = (typeof window !== 'undefined' && window.location?.port !== '5174' && /^https?:$/i.test(window.location?.protocol || ''))
    ? window.location.origin
    : 'http://127.0.0.1:3001';

export class ComposioMcpClient {
    constructor({ connectedAccountId = '', toolkitSlug = '', name = '' } = {}) {
        this.connectedAccountId = connectedAccountId;
        this.toolkitSlug = toolkitSlug;
        this.name = name;
    }

    async connect() {
        return { serverInfo: { name: `composio-${this.toolkitSlug || 'connector'}`, version: '1.0.0' } };
    }

    async listTools(signal) {
        if (!this.toolkitSlug) return [];
        const res = await fetch(`${BRIDGE_HTTP}/api/composio/tools?toolkit=${encodeURIComponent(this.toolkitSlug)}`, { signal });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok) throw new Error(data?.error || `Composio tools failed (${res.status})`);
        return Array.isArray(data.tools) ? data.tools : [];
    }

    async callTool(name, args, signal) {
        const res = await fetch(`${BRIDGE_HTTP}/api/composio/execute`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                toolSlug: name,
                connectedAccountId: this.connectedAccountId,
                arguments: args || {},
            }),
            signal,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok) throw new Error(data?.error || `Composio execute failed (${res.status})`);
        const result = data.result;
        return typeof result === 'string' ? result : JSON.stringify(result, null, 2);
    }
}

// Connects every enabled server and flattens its tools into one callable list.
export async function collectMcpTools(servers, signal) {
    const tools = [];
    const errors = [];
    const clients = new Map();
    for (const server of servers.filter(item => item.enabled !== false)) {
        try {
            const headers = server.headers || {};
            const isComposio = Boolean(headers['X-Composio-Connected-Account'] || headers['X-Composio-Toolkit']);
            const client = isComposio
                ? new ComposioMcpClient({
                    connectedAccountId: headers['X-Composio-Connected-Account'] || '',
                    toolkitSlug: headers['X-Composio-Toolkit'] || '',
                    name: server.name,
                })
                : new McpClient(server.url, { headers });
            await client.connect(signal);
            for (const tool of await client.listTools(signal)) {
                if (!tool?.name) continue;
                tools.push({
                    serverId: server.id,
                    serverName: server.name,
                    toolkitSlug: headers['X-Composio-Toolkit'] || '',
                    name: tool.name,
                    functionName: mcpFunctionName(server, tool.name),
                    description: tool.description || '',
                    inputSchema: tool.inputSchema || { type: 'object', properties: {} },
                    uiResourceUri: tool._meta?.ui?.resourceUri || '',
                });
            }
            clients.set(server.id, client);
        } catch (error) {
            if (signal?.aborted) throw error;
            errors.push(`${server.name}: ${error.message}`);
        }
    }
    return { tools, errors, clients };
}