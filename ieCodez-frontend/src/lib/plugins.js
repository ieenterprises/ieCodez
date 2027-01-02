import { loadMcpServers, saveMcpServers } from './mcp.js';

const INSTALLED_PLUGINS_KEY = 'openclaude_installed_plugins_v1';
const CUSTOM_PLUGINS_KEY = 'openclaude_custom_plugins_v1';
const CONNECTOR_STATES_KEY = 'openclaude_connector_states_v1';
const CONNECTOR_PERMISSIONS_KEY = 'openclaude_connector_permissions_v1';
const MARKETPLACE_SYNC_KEY = 'openclaude_marketplace_synced_v1';
const MARKETPLACES_KEY = 'openclaude_marketplaces_v1';
const PROJECTS_KEY = 'openclaude_projects_v1';

export const BRIDGE_HTTP = (typeof window !== 'undefined' && window.location?.port !== '5174' && /^https?:$/i.test(window.location?.protocol || ''))
    ? window.location.origin
    : 'http://127.0.0.1:3001';
export const DEFAULT_MARKETPLACE_REPOS = ['anthropics/knowledge-work-plugins'];

export const CATALOG_PLUGINS = [
    { id: 'context7', name: 'Context7', kind: 'Connector', author: 'By Upstash', homepage: 'https://context7.com', tier: 'Verified', category: 'Developer tools', authRequired: false, description: 'Up-to-date library documentation lookup via MCP', mcpUrl: 'https://mcp.context7.com/mcp' },
    { id: 'deepwiki', name: 'DeepWiki', kind: 'Connector', author: 'By Cognition', homepage: 'https://deepwiki.com', tier: 'Verified', category: 'Developer tools', authRequired: false, description: 'Search and ask questions about public GitHub repositories via MCP', mcpUrl: 'https://mcp.deepwiki.com/mcp' },
    { id: 'ara3d', name: 'Ara 3D Gen', kind: 'Connector', author: 'olatunde85/3d-gen', homepage: 'https://github.com/olatunde85/3d-gen', repo: 'olatunde85/3d-gen', tier: 'Community', category: '3D & Games', authRequired: false, description: 'Generate rigged, animated 3D human characters (GLB/FBX, 283 animations, lip-sync, 78 presets) via MCP', tryPrompts: ['Export The Soldier as a rigged GLB with walk and idle animations', 'List available 3D character presets and animations'], mcpUrl: `${BRIDGE_HTTP}/mcp/ara3d` },
    { id: 'github', name: 'GitHub', kind: 'Connector', authMode: 'composio', author: 'By Anthropic', homepage: 'https://github.com', repo: 'anthropics/claude-plugins-official', source: 'external_plugins/github', branch: 'main', tier: 'Verified', category: 'Code & repos', authRequired: true, description: 'Connect your GitHub account for repos, PRs, and issues', tryPrompts: ['Summarize open pull requests', 'Find recent issues assigned to me', 'Inspect latest commits on main'], mcpUrl: 'https://api.githubcopilot.com/mcp/' },
    { id: 'linear', name: 'Linear', kind: 'Connector', authMode: 'direct_mcp', author: 'By Linear', homepage: 'https://linear.app', tier: 'Verified', category: 'Project management', authRequired: true, description: 'Manage issues, cycles, and project roadmaps via MCP', tryPrompts: ['Show my active cycle issues', 'Draft a bug report in Linear'], mcpUrl: 'https://mcp.linear.app/mcp' },
    { id: 'notion', name: 'Notion', kind: 'Connector', authMode: 'direct_mcp', author: 'By Notion', homepage: 'https://www.notion.so', tier: 'Verified', category: 'Productivity', authRequired: true, description: 'Connect your Notion workspace to search, update, and create pages', tryPrompts: ['Find pages to merge', 'Show what’s on my plate', 'Build my project hub'], mcpUrl: 'https://mcp.notion.com/mcp' },
    { id: 'slack', name: 'Slack', kind: 'Connector', authMode: 'composio', author: 'By Slack', homepage: 'https://slack.com', tier: 'Verified', category: 'Communication', authRequired: true, description: 'Send messages, create canvases, and fetch Slack data', tryPrompts: ['Find questions I left hanging', 'Collect what people sent me', 'Catch me up'], mcpUrl: 'https://mcp.slack.com/mcp' },
    { id: 'figma', name: 'Figma', kind: 'Connector', authMode: 'composio', author: 'By Figma', homepage: 'https://www.figma.com', tier: 'Verified', category: 'Design', authRequired: true, description: 'Generate diagrams and better code from Figma context', tryPrompts: ['Run an accessibility pass', 'Tour my latest file', 'Turn my design into code'], mcpUrl: 'https://mcp.figma.com/mcp' },
    { id: 'atlassian', name: 'Atlassian', kind: 'Connector', authMode: 'composio', author: 'By Atlassian', homepage: 'https://www.atlassian.com', tier: 'Verified', category: 'Project management', authRequired: true, description: 'Search, read, and update Jira issues and Confluence pages', mcpUrl: 'https://mcp.atlassian.com/v1/mcp' },
    { id: 'sentry', name: 'Sentry', kind: 'Connector', authMode: 'composio', author: 'By Sentry', homepage: 'https://sentry.io', tier: 'Verified', category: 'Observability', authRequired: true, description: 'Inspect errors, stack traces, and performance issues', mcpUrl: 'https://mcp.sentry.dev/mcp' },
    { id: 'stripe', name: 'Stripe', kind: 'Connector', authMode: 'composio', author: 'By Stripe', homepage: 'https://stripe.com', tier: 'Verified', category: 'Payments', authRequired: true, description: 'Inspect payments, customers, and billing via MCP', mcpUrl: 'https://mcp.stripe.com/mcp' },
    { id: 'cloudflare', name: 'Cloudflare', kind: 'Connector', author: 'By Cloudflare', homepage: 'https://www.cloudflare.com', tier: 'Verified', category: 'Infrastructure', authRequired: true, description: 'Manage Workers, KV, R2, and Cloudflare docs via MCP', mcpUrl: 'https://mcp.cloudflare.com/mcp' },
    { id: 'hubspot', name: 'HubSpot', kind: 'Connector', authMode: 'composio', author: 'By HubSpot', homepage: 'https://www.hubspot.com', tier: 'Verified', category: 'CRM & Sales', authRequired: true, description: 'Access CRM contacts, deals, and tickets via MCP', mcpUrl: 'https://mcp.hubspot.com/anthropic' },
    { id: 'google-drive', name: 'Google Drive', kind: 'Connector', authMode: 'composio', author: 'By Google', homepage: 'https://drive.google.com', tier: 'Verified', category: 'Files & storage', authRequired: true, description: 'Search, read, and upload files instantly', tryPrompts: ['Find my latest design docs', 'Summarize recent shared files'], mcpUrl: 'https://drivemcp.googleapis.com/mcp/v1' },
    { id: 'gmail', name: 'Gmail', kind: 'Connector', authMode: 'composio', author: 'By Google', homepage: 'https://mail.google.com', tier: 'Verified', category: 'Email & messages', authRequired: true, description: 'Draft replies, summarize threads, & search your inbox', tryPrompts: ['Summarize unread emails today', 'Draft a follow-up reply'], mcpUrl: 'https://gmailmcp.googleapis.com/mcp/v1' },
    { id: 'google-calendar', name: 'Google Calendar', kind: 'Connector', authMode: 'composio', author: 'By Google', homepage: 'https://calendar.google.com', tier: 'Verified', category: 'Calendar', authRequired: true, description: 'Manage your schedule and coordinate meetings effortlessly', mcpUrl: 'https://calendarmcp.googleapis.com/mcp/v1' },
    { id: 'superpowers', name: 'Superpowers', kind: 'Skill', author: 'obra/superpowers', repo: 'obra/superpowers', source: '', branch: 'main', tier: 'Community', category: 'Engineering', description: 'Core skills library: TDD, debugging, planning, and verification', instructions: 'Follow strict test-driven development, root-cause debugging, and verification before claiming completion.' },
    { id: 'frontend-design', name: 'frontend-design', kind: 'Skill', author: 'anthropics/claude-plugins-official', repo: 'anthropics/claude-plugins-official', source: 'plugins/frontend-design', branch: 'main', tier: 'Verified', category: 'Designs & media', description: 'Create distinctive, production-grade frontend interfaces with high design quality.', instructions: 'Think like a studio design lead: choose an intentional aesthetic direction, expressive typography (avoid generic defaults), cohesive high-contrast palette, purposeful motion, and responsive layout.' },
    { id: 'skill-creator', name: 'skill-creator', kind: 'Skill', included: true, author: 'anthropics/skills', repo: 'anthropics/skills', source: 'skills/skill-creator', branch: 'main', tier: 'Verified', category: 'AI models & agents', description: 'Create new skills, modify and improve existing skills, and measure skill performance.', instructions: 'Design modular SKILL.md playbooks with clear triggers, concise instructions, eval prompts, and packaging.' },
    { id: 'google-workspace', name: 'google-workspace', kind: 'Skill', included: true, author: 'By ieCodez', homepage: 'https://github.com/anthropics/skills', tier: 'Verified', category: 'Files & documents', description: 'Work effectively across Docs, Sheets, Slides, Drive, Calendar, and Gmail.', instructions: 'Structure Google Workspace deliverables cleanly with clear summaries, action items, and shareable formatting.' },
    { id: 'import-memory', name: 'import-memory', kind: 'Skill', included: true, author: 'By ieCodez', homepage: 'https://github.com/anthropics/skills', tier: 'Verified', category: 'Notes & memory', description: 'Import and organize your personal preferences, context, and memory into your workspace.', instructions: 'Extract key user preferences, projects, and recurring facts into concise structured memory notes.' },
    { id: 'morning', name: 'morning', kind: 'Skill', included: true, author: 'By ieCodez', homepage: 'https://github.com/anthropics/skills', tier: 'Verified', category: 'Automation & workflows', description: 'Prepare a focused morning briefing covering priorities, tasks, and schedule.', instructions: 'Synthesize today’s priorities, open tasks, and key reminders into a crisp morning briefing.' },
    { id: 'engineering', name: 'Engineering', kind: 'Skill', author: 'anthropics/knowledge-work-plugins', repo: 'anthropics/knowledge-work-plugins', source: 'engineering', branch: 'main', tier: 'Verified', category: 'Engineering', description: 'Streamline engineering workflows — standups, code review, specs', instructions: 'Structure engineering outputs with clear trade-offs, edge cases, and actionable verification steps.' },
];

export const PLUGIN_CATEGORIES = [
    'AI models & agents',
    'APIs',
    'Automation & workflows',
    'ieCodez history',
    'Code',
    'Contacts & leads',
    'Databases',
    'Designs & media',
    'Email & messages',
    'Engineering',
    'Files & documents',
    'Finances',
    'Logs & errors',
    'Marketing',
    'Notes & memory',
    'Reference docs',
    'Sales',
    'Servers & cloud',
    'Tickets & tasks',
    'Websites',
];

export const PUBLIC_MARKETPLACES = [
    { name: 'Official MCP Registry', url: 'https://registry.modelcontextprotocol.io', description: 'Canonical MCP server metadata feed' },
    { name: 'Anthropic Official Plugins', url: 'https://github.com/anthropics/claude-plugins-official', description: 'Official Claude plugins & skills repository' },
    { name: 'Anthropic Knowledge Work Plugins', url: 'https://github.com/anthropics/knowledge-work-plugins', description: '120+ open-source role & workflow plugins on GitHub' },
    { name: 'Smithery', url: 'https://smithery.ai', description: 'MCP server directory & discovery hub' },
    { name: 'mcp.so', url: 'https://mcp.so', description: 'Community MCP connectors directory' },
    { name: 'PulseMCP', url: 'https://www.pulsemcp.com', description: 'MCP server directory and updates' },
];

export function loadInstalledPluginIds() {
    try {
        const raw = JSON.parse(localStorage.getItem(INSTALLED_PLUGINS_KEY) || '[]');
        return Array.isArray(raw) ? raw : [];
    } catch {
        return [];
    }
}

export function saveInstalledPluginIds(ids) {
    localStorage.setItem(INSTALLED_PLUGINS_KEY, JSON.stringify(ids));
}

export function loadCustomPlugins() {
    try {
        const raw = JSON.parse(localStorage.getItem(CUSTOM_PLUGINS_KEY) || '[]');
        return Array.isArray(raw) ? raw : [];
    } catch {
        return [];
    }
}

export function saveCustomPlugins(list) {
    localStorage.setItem(CUSTOM_PLUGINS_KEY, JSON.stringify(list));
}

export function installConnectorToMcp(name, url, { headers = {}, enabled = true } = {}) {
    const servers = loadMcpServers();
    const cleanUrl = (url || '').trim();
    if (!/^https?:\/\//i.test(cleanUrl)) return false;
    const idx = servers.findIndex(s => s.url === cleanUrl);
    if (idx === -1) {
        saveMcpServers([...servers, { id: `mcp-${Date.now()}`, name: name.slice(0, 40), url: cleanUrl, headers, enabled }]);
    } else {
        const updated = [...servers];
        updated[idx] = { ...updated[idx], headers: { ...updated[idx].headers, ...headers }, enabled };
        saveMcpServers(updated);
    }
    return true;
}

export function setConnectorEnabledInMcp(url, enabled, headers) {
    const servers = loadMcpServers();
    const next = servers.map(s => s.url === url ? { ...s, enabled, ...(headers ? { headers } : {}) } : s);
    saveMcpServers(next);
}

export function removeConnectorFromMcp(url) {
    if (!url) return;
    const servers = loadMcpServers();
    saveMcpServers(servers.filter(s => s.url !== url));
}

export function loadConnectorStates() {
    try {
        const raw = JSON.parse(localStorage.getItem(CONNECTOR_STATES_KEY) || '{}');
        return raw && typeof raw === 'object' ? raw : {};
    } catch {
        return {};
    }
}

export function saveConnectorStates(states) {
    localStorage.setItem(CONNECTOR_STATES_KEY, JSON.stringify(states));
}

export function loadConnectorPermissions() {
    try {
        const raw = JSON.parse(localStorage.getItem(CONNECTOR_PERMISSIONS_KEY) || '{}');
        return raw && typeof raw === 'object' ? raw : {};
    } catch {
        return {};
    }
}

export function saveConnectorPermissions(perms) {
    localStorage.setItem(CONNECTOR_PERMISSIONS_KEY, JSON.stringify(perms));
}

export function classifyConnectorTool(toolName = '') {
    const n = String(toolName || '').toLowerCase();
    if (/generate_diagram|upload_asset|create_pull_request|update_pull_request|issue_write|get_me|whoami/.test(n)) {
        return 'interactive';
    }
    if (/^(get_|list_|search_|read_|fetch_|find_|view_|inspect_|download_|export_|run_secret|pull_request_read|issue_read|whoami)|(_get_|_list_|_search_|_read_|_fetch_|_find_|_view_)/.test(n)) {
        return 'read';
    }
    if (/^(create_|update_|delete_|send_|post_|add_|remove_|push_|merge_|write_|set_|edit_|draft_|fork_|request_|save_|html_to_|use_|accept_|approve_|assign_|block_|cancel_|clear_|configure_|convert_|star_)|(_create_|_update_|_delete_|_send_|_post_|_add_|_remove_|_write_|_draft_|_modify_|_archive_|_trash_|_accept_|_approve_|_assign_|_block_|_cancel_|_clear_|_configure_|_convert_|_star_)/.test(n)) {
        return 'write';
    }
    return 'read';
}

export function formatToolDisplayTitle(toolName = '') {
    const cleaned = String(toolName || '')
        .replace(/^[A-Z0-9]+_/, '')
        .replace(/[_-]+/g, ' ')
        .trim()
        .toLowerCase();
    if (!cleaned) return String(toolName || '');
    return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

export async function startConnectorOAuth(plugin) {
    // Connectors with Direct MCP OAuth (DCR: true, e.g. Figma, Notion, Linear) must connect
    // directly to their native MCP server so they receive full MCP tools & interactive widgets.
    if (plugin?.authMode !== 'composio' && plugin?.mcpUrl) {
        try {
            const mcpRes = await fetch(`${BRIDGE_HTTP}/api/mcp/oauth/start`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ mcpUrl: plugin.mcpUrl, name: plugin.name }),
            });
            const mcpData = await mcpRes.json();
            if (mcpData?.ok && mcpData?.authUrl) {
                return { ...mcpData, provider: 'mcp' };
            }
            if (plugin?.authMode === 'direct_mcp') {
                return mcpData;
            }
        } catch (err) {
            if (plugin?.authMode === 'direct_mcp') {
                return { ok: false, message: err?.message || 'Direct MCP OAuth start failed' };
            }
        }
    }

    try {
        const composioRes = await fetch(`${BRIDGE_HTTP}/api/composio/oauth/start`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ pluginId: plugin.id, name: plugin.name }),
        });
        const composioData = await composioRes.json();
        return composioData;
    } catch (err) {
        return { ok: false, message: err?.message || 'OAuth start failed' };
    }
}

export async function pollConnectorOAuth(state, provider = '') {
    const endpoint = provider === 'composio'
        ? `${BRIDGE_HTTP}/api/composio/oauth/status?state=${encodeURIComponent(state)}`
        : `${BRIDGE_HTTP}/api/mcp/oauth/status?state=${encodeURIComponent(state)}`;
    const res = await fetch(endpoint);
    return res.json();
}

export async function fetchComposioTools(toolkitSlug) {
    const res = await fetch(`${BRIDGE_HTTP}/api/composio/tools?toolkit=${encodeURIComponent(toolkitSlug)}`);
    return res.json();
}

export async function fetchComposioConnections(userId = 'iecodez_default') {
    const res = await fetch(`${BRIDGE_HTTP}/api/composio/connections?userId=${encodeURIComponent(userId)}`);
    return res.json();
}

export async function testConnectorTools(url, headers = {}) {
    const res = await fetch(`${BRIDGE_HTTP}/api/mcp/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, headers }),
    });
    return res.json();
}

export function loadMarketplaces() {
    try {
        const raw = JSON.parse(localStorage.getItem(MARKETPLACES_KEY) || '[]');
        return Array.isArray(raw) ? raw : [];
    } catch {
        return [];
    }
}

export function saveMarketplaces(list) {
    localStorage.setItem(MARKETPLACES_KEY, JSON.stringify(list));
}

export function normalizeGitRepoInput(repoInput) {
    const raw = (repoInput || '').trim();
    if (!raw) return null;
    const cleaned = raw.replace(/\.git$/i, '').replace(/\/+$/, '');
    let ownerRepo = cleaned;
    const sshMatch = cleaned.match(/^(?:ssh:\/\/)?git@github\.com[:/]([^/]+\/[^/]+)$/i);
    if (sshMatch) {
        ownerRepo = sshMatch[1];
    } else {
        const ghMatch = cleaned.match(/github\.com\/([^/]+\/[^/]+)/i);
        if (ghMatch) ownerRepo = ghMatch[1];
    }
    if (!/^[^/\s]+\/[^/\s]+$/.test(ownerRepo)) return null;
    return {
        ownerRepo,
        httpsUrl: `https://github.com/${ownerRepo}`,
        name: ownerRepo.split('/')[1],
    };
}

export async function syncMarketplaceRepo(repoInput) {
    const normalized = normalizeGitRepoInput(repoInput);
    if (!normalized) {
        throw new Error('Enter a GitHub owner/repo, HTTPS URL, or SSH URL (e.g. git@github.com:owner/repo.git)');
    }
    const { ownerRepo, httpsUrl, name: repoName } = normalized;

    for (const branch of ['main', 'master']) {
        const url = `https://raw.githubusercontent.com/${ownerRepo}/${branch}/.claude-plugin/marketplace.json`;
        try {
            const res = await fetch(url);
            if (!res.ok) continue;
            const data = await res.json();
            let lastSyncedSha = '';
            try {
                const commitRes = await fetch(`https://api.github.com/repos/${ownerRepo}/commits/${branch}`);
                if (commitRes.ok) {
                    const commitData = await commitRes.json();
                    if (commitData?.sha) lastSyncedSha = String(commitData.sha).slice(0, 7);
                }
            } catch {
                // ignore rate limit on optional SHA lookup
            }
            let treePaths = [];
            try {
                const treeRes = await fetch(`https://api.github.com/repos/${ownerRepo}/git/trees/${branch}?recursive=1`);
                if (treeRes.ok) {
                    const treeData = await treeRes.json();
                    treePaths = (treeData.tree || [])
                        .filter(node => node.type === 'blob' && node.path && !node.path.startsWith('.git/'))
                        .map(node => node.path);
                }
            } catch {
                // ignore optional tree fetch failure
            }
            const list = Array.isArray(data.plugins) ? data.plugins : (Array.isArray(data) ? data : []);
            const plugins = list.filter(p => p?.name).map((p) => {
                const slug = String(p.name).toLowerCase().replace(/[^a-z0-9_-]/g, '-');
                const surfaces = Array.isArray(p.surfaces) ? p.surfaces : (Array.isArray(data.surfaces) ? data.surfaces : null);
                let targetRepo = ownerRepo;
                let targetBranch = branch;
                let cleanSource = '';
                if (typeof p.source === 'string') {
                    cleanSource = p.source.replace(/^\.\//, '').replace(/^\/+|\/+$/g, '');
                } else if (p.source && typeof p.source === 'object') {
                    const extNorm = normalizeGitRepoInput(p.source.url || p.source.repo || '');
                    if (extNorm) targetRepo = extNorm.ownerRepo;
                    targetBranch = p.source.ref || 'main';
                    cleanSource = String(p.source.path || '').replace(/^\.\//, '').replace(/^\/+|\/+$/g, '');
                }
                const scopedPaths = targetRepo === ownerRepo
                    ? (cleanSource && cleanSource !== '.'
                        ? treePaths.filter(fp => fp === cleanSource || fp.startsWith(`${cleanSource}/`)).map(fp => fp.slice(cleanSource.length + 1))
                        : treePaths)
                    : undefined;
                return {
                    id: `mkt-${ownerRepo.replace('/', '-')}-${slug}`,
                    name: String(p.displayName || p.name),
                    slug,
                    kind: p.mcpUrl ? 'Connector' : 'Skill',
                    author: ownerRepo,
                    tier: ownerRepo.startsWith('anthropics/') ? 'Verified' : 'Community',
                    description: String(p.description || `Synced from ${ownerRepo}`),
                    mcpUrl: p.mcpUrl || '',
                    repo: targetRepo,
                    marketplaceRepo: ownerRepo,
                    marketplaceName: String(data.name || repoName),
                    branch: targetBranch,
                    source: cleanSource === '.' ? '' : cleanSource,
                    version: p.version || data.version || '1.0.0',
                    category: p.category || '',
                    homepage: p.homepage || httpsUrl,
                    surfaces,
                    filePaths: scopedPaths && scopedPaths.length && scopedPaths.length <= 500 ? scopedPaths : undefined,
                    skills: Array.isArray(p.skills) ? p.skills : undefined,
                };
            });
            plugins._meta = {
                id: `mkt-${ownerRepo.replace('/', '-')}`,
                name: String(data.name || repoName),
                ownerRepo,
                sourceUrl: httpsUrl,
                branch,
                lastSyncedSha,
                syncedAt: Date.now(),
            };
            return plugins;
        } catch {
            // try next branch
        }
    }
    throw new Error(`Could not find .claude-plugin/marketplace.json in ${ownerRepo}`);
}

export async function ensureDefaultMarketplaceSynced({ force = false } = {}) {
    try {
        const existing = loadCustomPlugins();
        const needsTreeRefresh = existing.some(p =>
            (p.repo && (!Array.isArray(p.filePaths) || p.filePaths.length === 0))
            || (p.source && typeof p.source === 'object')
        );
        const lastSync = Number(localStorage.getItem(MARKETPLACE_SYNC_KEY) || 0);
        const oneDay = 24 * 60 * 60 * 1000;
        if (!force && !needsTreeRefresh && lastSync && Date.now() - lastSync < oneDay) {
            return existing;
        }
        const byId = new Map(existing.map(p => [p.id, p]));
        const reposToRefresh = new Set(DEFAULT_MARKETPLACE_REPOS);
        for (const p of existing) {
            const mkt = p.marketplaceRepo || (String(p.id || '').startsWith('mkt-') ? p.repo : '');
            if (mkt) reposToRefresh.add(mkt);
        }
        for (const repo of reposToRefresh) {
            try {
                const synced = await syncMarketplaceRepo(repo);
                for (const item of synced) {
                    const prev = byId.get(item.id);
                    byId.set(item.id, prev ? { ...prev, ...item, instructions: prev.instructions || item.instructions } : item);
                }
            } catch {
                // ignore network failures on auto-sync
            }
        }
        const merged = Array.from(byId.values());
        saveCustomPlugins(merged);
        localStorage.setItem(MARKETPLACE_SYNC_KEY, String(Date.now()));
        return merged;
    } catch {
        return loadCustomPlugins();
    }
}

export async function hydratePluginInstructions(plugin) {
    if (!plugin || (plugin.instructions && plugin.instructions.length > 200)) return plugin;
    const repo = resolvePluginGitHubRepo(plugin);
    if (!repo) return plugin;
    const branch = plugin.branch || 'main';
    let cleanSource = '';
    if (typeof plugin.source === 'string') {
        cleanSource = plugin.source.replace(/^\.\//, '').replace(/^\/+|\/+$/g, '');
    } else if (plugin.source?.path) {
        cleanSource = String(plugin.source.path).replace(/^\.\//, '').replace(/^\/+|\/+$/g, '');
    }
    const baseRaw = cleanSource && cleanSource !== '.'
        ? `https://raw.githubusercontent.com/${repo}/${branch}/${cleanSource}`
        : `https://raw.githubusercontent.com/${repo}/${branch}`;

    try {
        const mcpRes = await fetch(`${baseRaw}/.mcp.json`);
        if (mcpRes.ok) {
            const mcpData = await mcpRes.json();
            const servers = mcpData?.mcpServers || {};
            for (const [srvName, srvCfg] of Object.entries(servers)) {
                if (srvCfg?.url && /^https?:\/\//i.test(srvCfg.url)) {
                    installConnectorToMcp(`${plugin.name} (${srvName})`, srvCfg.url);
                }
            }
        }
    } catch {
        // ignore
    }

    const candidates = [];
    if (Array.isArray(plugin.filePaths)) {
        for (const fp of plugin.filePaths) {
            if (/SKILL\.md$/i.test(fp)) candidates.push(fp);
        }
    }
    const slug = toSlug(plugin.slug || plugin.id || plugin.name);
    candidates.push('SKILL.md', `skills/${slug}/SKILL.md`, 'skills/skill/SKILL.md', 'README.md');

    for (const rel of [...new Set(candidates)]) {
        try {
            const url = `https://raw.githubusercontent.com/${repo}/${branch}/${cleanSource && cleanSource !== '.' ? `${cleanSource}/` : ''}${rel.replace(/^\/+/, '')}`;
            const res = await fetch(url);
            if (res.ok) {
                const text = (await res.text()).trim();
                if (text) {
                    return { ...plugin, instructions: text.slice(0, 12000) };
                }
            }
        } catch {
            // try next path
        }
    }
    return plugin;
}

export function getActiveSkillsPayload() {
    if (typeof localStorage === 'undefined') return [];
    const installedIds = loadInstalledPluginIds();
    if (!installedIds.length) return [];
    const all = [...loadCustomPlugins(), ...CATALOG_PLUGINS];
    return all
        .filter(p => p.kind !== 'Connector' && installedIds.includes(p.id))
        .map(p => ({
            id: p.id,
            slug: toSlug(p.slug || p.id || p.name),
            name: p.name,
            description: p.description || '',
            repo: resolvePluginGitHubRepo(p),
            branch: p.branch || 'main',
            source: typeof p.source === 'string' ? p.source : (p.source?.path || ''),
            filePaths: Array.isArray(p.filePaths) ? p.filePaths.slice(0, 80) : [],
            instructions: p.instructions || '',
            files: Array.isArray(p.files) ? p.files.slice(0, 20) : [],
        }));
}

export function getActivePluginInstructions() {
    if (typeof localStorage === 'undefined') return '';
    const installedIds = loadInstalledPluginIds();
    if (!installedIds.length) return '';
    const all = [...loadCustomPlugins(), ...CATALOG_PLUGINS];
    const active = all.filter(p => installedIds.includes(p.id));
    const blocks = active
        .map(p => {
            const body = p.instructions || (p.files && p.files.map(f => f.content).join('\n\n')) || p.description;
            return body ? `### Plugin: ${p.name}\n${body}` : '';
        })
        .filter(Boolean);
    return blocks.join('\n\n');
}

export function formatSkillMarkdown(skill) {
    if (!skill) return '';
    if (skill.rawMd && skill.rawMd.trim().startsWith('---')) return skill.rawMd;
    const slug = skill.slug || toSlug(skill.name || skill.id);
    const desc = (skill.description || '').replace(/\n+/g, ' ').trim();
    const body = skill.instructions || skill.rawMd || desc || 'Follow the instructions for this skill.';
    return `---\nname: ${slug}\ndescription: ${desc}\n---\n\n# ${skill.name || slug}\n\n${body}\n`;
}

function toSlug(raw) {
    return String(raw || '').toLowerCase().trim().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '') || 'skill';
}

export function isPluginSupportedOnSurface(plugin, surface = 'chat') {
    if (!plugin || !Array.isArray(plugin.surfaces) || plugin.surfaces.length === 0) return true;
    const normalized = plugin.surfaces.map(s => String(s).toLowerCase());
    if (surface === 'cowork') {
        return normalized.includes('cowork') || normalized.includes('claude_ai') || normalized.includes('chat');
    }
    return normalized.includes('claude_ai') || normalized.includes('chat');
}

export function getAvailableConnectors() {
    const installedIds = loadInstalledPluginIds();
    const connStates = loadConnectorStates();
    const mcpServers = loadMcpServers();
    const all = [...loadCustomPlugins(), ...CATALOG_PLUGINS].filter(p => p.kind === 'Connector');
    return all
        .filter(p => installedIds.includes(p.id) || connStates[p.id]?.status === 'connected')
        .map(p => {
            const st = connStates[p.id] || {};
            const mcp = mcpServers.find(s => s.url === p.mcpUrl);
            const connected = st.status === 'connected' || !p.authRequired;
            const enabled = mcp ? mcp.enabled !== false : connected;
            return {
                ...p,
                connected,
                enabled,
                badge: (p.name || p.id || '?').charAt(0).toUpperCase(),
            };
        });
}

export function getAvailableSkillData(surface = 'chat') {
    const installedIds = loadInstalledPluginIds();
    const all = [...loadCustomPlugins(), ...CATALOG_PLUGINS]
        .filter(p => p.kind !== 'Connector' && isPluginSupportedOnSurface(p, surface))
        .sort((a, b) => Number(installedIds.includes(b.id)) - Number(installedIds.includes(a.id)));

    const flatSkills = [];
    const groupedPlugins = [];

    for (const plugin of all) {
        const pluginSlug = toSlug(plugin.slug || plugin.id || plugin.name);
        const skillFiles = (plugin.files || []).filter(f => /SKILL\.md$/i.test(f.name || f.path || ''));
        if (Array.isArray(plugin.skills) && plugin.skills.length > 1) {
            const subSkills = plugin.skills.map(s => {
                const subName = typeof s === 'string' ? s : (s.name || s.slug || 'skill');
                const subSlug = toSlug(subName);
                const matchedFile = skillFiles.find(f => (f.path || f.name || '').toLowerCase().includes(subSlug));
                const skillObj = {
                    id: `${plugin.id}:${subSlug}`,
                    slug: subSlug,
                    name: subName,
                    pluginId: plugin.id,
                    pluginName: plugin.name,
                    author: plugin.author || 'Community',
                    description: (typeof s === 'object' && s.description) || plugin.description || '',
                    instructions: (typeof s === 'object' && s.instructions) || matchedFile?.content || plugin.instructions || plugin.description || '',
                    rawMd: matchedFile?.content || '',
                    filePath: matchedFile?.path || `skills/${subSlug}/SKILL.md`,
                    installed: installedIds.includes(plugin.id),
                };
                skillObj.skillMd = formatSkillMarkdown(skillObj);
                flatSkills.push(skillObj);
                return skillObj;
            });
            groupedPlugins.push({ plugin, slug: pluginSlug, skills: subSkills });
        } else {
            const matchedFile = skillFiles[0] || (plugin.files || [])[0];
            const repoSkillPath = Array.isArray(plugin.filePaths) ? plugin.filePaths.find(fp => /SKILL\.md$/i.test(fp)) : '';
            const skillObj = {
                id: plugin.id,
                slug: pluginSlug,
                name: plugin.name,
                pluginId: plugin.id,
                pluginName: plugin.name,
                author: plugin.author || 'Verified',
                description: plugin.description || '',
                instructions: plugin.instructions || matchedFile?.content || plugin.description || '',
                rawMd: matchedFile?.content || (plugin.instructions && plugin.instructions.trim().startsWith('---') ? plugin.instructions : ''),
                filePath: matchedFile?.path || repoSkillPath || `skills/${pluginSlug}/SKILL.md`,
                installed: installedIds.includes(plugin.id),
            };
            skillObj.skillMd = formatSkillMarkdown(skillObj);
            flatSkills.push(skillObj);
            groupedPlugins.push({ plugin, slug: pluginSlug, skills: [skillObj] });
        }
    }
    return { groupedPlugins, flatSkills };
}

const repoFileCache = new Map();

export function resolvePluginGitHubRepo(plugin) {
    if (!plugin) return '';
    if (plugin.repo) return plugin.repo;
    const author = String(plugin.author || '').trim();
    if (/^[^/\s]+\/[^/\s]+$/.test(author)) return author;
    return '';
}

const repoTreeCache = new Map();

export async function fetchPluginRepoTree(plugin) {
    const repo = resolvePluginGitHubRepo(plugin);
    if (!repo) return [];
    const branch = plugin.branch || 'main';
    const cacheKey = `${repo}@${branch}`;
    let allPaths = repoTreeCache.get(cacheKey);
    if (!allPaths) {
        try {
            const res = await fetch(`https://api.github.com/repos/${repo}/git/trees/${branch}?recursive=1`);
            if (res.ok) {
                const data = await res.json();
                allPaths = (data.tree || [])
                    .filter(n => n.type === 'blob' && n.path && !n.path.startsWith('.git/'))
                    .map(n => n.path);
            }
        } catch { /* fall back to bridge */ }
        if (!allPaths || !allPaths.length) {
            try {
                const bRes = await fetch(`${BRIDGE_HTTP}/api/github-tree?repo=${encodeURIComponent(repo)}&branch=${encodeURIComponent(branch)}`);
                if (bRes.ok) {
                    const bData = await bRes.json();
                    if (Array.isArray(bData.paths) && bData.paths.length) allPaths = bData.paths;
                }
            } catch { /* ignore */ }
        }
        if (allPaths && allPaths.length) repoTreeCache.set(cacheKey, allPaths);
    }
    if (!allPaths || !allPaths.length) return [];
    const cleanSource = typeof plugin.source === 'string'
        ? plugin.source.replace(/^\.\//, '').replace(/^\/+|\/+$/g, '')
        : '';
    if (cleanSource && cleanSource !== '.') {
        return allPaths
            .filter(fp => fp === cleanSource || fp.startsWith(`${cleanSource}/`))
            .map(fp => fp.slice(cleanSource.length + 1));
    }
    return allPaths;
}

export async function fetchRepoFileContent(plugin, relPath) {
    const repo = resolvePluginGitHubRepo(plugin);
    if (!repo || !relPath) return '';
    const branch = plugin.branch || 'main';
    const cleanSource = typeof plugin.source === 'string'
        ? plugin.source.replace(/^\.\//, '').replace(/^\/+|\/+$/g, '')
        : '';
    const fullPath = cleanSource && cleanSource !== '.' ? `${cleanSource}/${relPath}` : relPath;
    const cacheKey = `${repo}@${branch}:${fullPath}`;
    if (repoFileCache.has(cacheKey)) return repoFileCache.get(cacheKey);
    const res = await fetch(`https://raw.githubusercontent.com/${repo}/${branch}/${fullPath}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    repoFileCache.set(cacheKey, text);
    return text;
}

export function buildNestedFileTree(paths) {
    const root = { name: '', path: '', type: 'dir', children: [] };
    for (const rawPath of paths || []) {
        const parts = String(rawPath).split('/').filter(Boolean);
        let cur = root;
        let acc = '';
        for (let i = 0; i < parts.length; i++) {
            const name = parts[i];
            acc = acc ? `${acc}/${name}` : name;
            const isFile = i === parts.length - 1;
            let child = cur.children.find(c => c.name === name && c.type === (isFile ? 'file' : 'dir'));
            if (!child) {
                child = isFile
                    ? { name, path: acc, type: 'file' }
                    : { name, path: acc, type: 'dir', children: [] };
                cur.children.push(child);
            }
            cur = child;
        }
    }
    const sortTree = (nodes) => {
        nodes.sort((a, b) => Number(b.type === 'dir') - Number(a.type === 'dir') || a.name.localeCompare(b.name));
        for (const n of nodes) if (n.children) sortTree(n.children);
    };
    sortTree(root.children);
    return root.children;
}

export function getPluginFiles(plugin) {
    if (!plugin) return [];
    if (Array.isArray(plugin.filePaths) && plugin.filePaths.length > 0) {
        return plugin.filePaths.map(p => ({ path: p, content: null }));
    }
    if (Array.isArray(plugin.files) && plugin.files.length > 0) {
        return plugin.files.map(f => ({
            path: f.path || f.name || 'README.md',
            content: f.content || '',
        }));
    }
    const slug = toSlug(plugin.slug || plugin.id || plugin.name);
    const files = [
        {
            path: 'README.md',
            content: `# ${plugin.name}\n\n${plugin.description || ''}\n\n- **Type:** ${plugin.kind || 'Skill'}\n- **Author:** ${plugin.author || 'Community'}\n- **Category:** ${plugin.category || 'General'}\n`,
        },
        {
            path: '.claude-plugin/plugin.json',
            content: JSON.stringify({
                name: slug,
                version: plugin.version || '1.0.0',
                description: plugin.description || '',
                author: plugin.author || 'Community',
            }, null, 2),
        },
    ];
    if (plugin.kind !== 'Connector') {
        files.push({
            path: `skills/${slug}/SKILL.md`,
            content: formatSkillMarkdown({ ...plugin, slug }),
        });
    }
    return files;
}

export function loadProjects() {
    try {
        const raw = JSON.parse(localStorage.getItem(PROJECTS_KEY) || '[]');
        return Array.isArray(raw) ? raw : [];
    } catch {
        return [];
    }
}

export function saveProjects(projects) {
    localStorage.setItem(PROJECTS_KEY, JSON.stringify(projects));
}
