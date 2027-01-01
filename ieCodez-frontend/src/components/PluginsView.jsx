import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
    Search, SlidersHorizontal, ChevronDown, ChevronRight, Plus, Check, BadgeCheck,
    MoreHorizontal, Upload, Link2, PenLine, Globe, Trash2, ExternalLink,
    AlertTriangle, Info, ArrowLeft, Folder, FileText, Eye, Code2, GitBranch,
    Layers, Copy, RefreshCw, Unplug, Download, Play, CheckCircle2, Hand, Ban
} from 'lucide-react';
import { Menu } from './Menu';
import { Dialog } from './Dialog';
import {
    CATALOG_PLUGINS, PUBLIC_MARKETPLACES, PLUGIN_CATEGORIES, getPluginFiles,
    fetchPluginRepoTree, fetchRepoFileContent, buildNestedFileTree, resolvePluginGitHubRepo,
    loadInstalledPluginIds, saveInstalledPluginIds,
    loadCustomPlugins, saveCustomPlugins,
    loadConnectorStates, saveConnectorStates,
    loadConnectorPermissions, saveConnectorPermissions, classifyConnectorTool, formatToolDisplayTitle,
    loadMarketplaces, saveMarketplaces, normalizeGitRepoInput,
    installConnectorToMcp, setConnectorEnabledInMcp, removeConnectorFromMcp,
    startConnectorOAuth, pollConnectorOAuth, testConnectorTools, fetchComposioTools, fetchComposioConnections,
    syncMarketplaceRepo, ensureDefaultMarketplaceSynced, hydratePluginInstructions
} from '../lib/plugins';
import { downloadText } from '../lib/chat-ui';
import { loadMcpServers } from '../lib/mcp';
import { PluginLogo } from './PluginLogo';

export function PluginsView({ compact = false, initialPluginId = null, onConsumeInitialPlugin, onTryInChat }) {
    const [query, setQuery] = useState('');
    const [kindFilter, setKindFilter] = useState('All');
    const [tierFilter, setTierFilter] = useState('All');
    const [categoryFilter, setCategoryFilter] = useState(null);
    const [searchDropdownOpen, setSearchDropdownOpen] = useState(false);
    const [installedIds, setInstalledIds] = useState(() => loadInstalledPluginIds());
    const [customPlugins, setCustomPlugins] = useState(() => loadCustomPlugins());
    const [connectorStates, setConnectorStates] = useState(() => loadConnectorStates());

    // Selected plugin detail view
    const [selectedPlugin, setSelectedPlugin] = useState(null);
    const [detailTab, setDetailTab] = useState('overview');
    const [showAllTools, setShowAllTools] = useState(false);
    const [connectorDetailsExpanded, setConnectorDetailsExpanded] = useState(false);
    const [toolsModalPlugin, setToolsModalPlugin] = useState(null);
    const [toolsModalSearch, setToolsModalSearch] = useState('');
    const [connectorPermissions, setConnectorPermissions] = useState(() => loadConnectorPermissions());
    const [expandedPermCategories, setExpandedPermCategories] = useState({ interactive: true, read: true, write: true });
    const [expandedPermTools, setExpandedPermTools] = useState({});
    const [expandedRawSchemas, setExpandedRawSchemas] = useState({});
    const [expandedSkillRow, setExpandedSkillRow] = useState(false);
    const [selectedDetailFile, setSelectedDetailFile] = useState('README.md');
    const [detailFileMode, setDetailFileMode] = useState('preview');
    const [repoTreePaths, setRepoTreePaths] = useState({});
    const [repoTreeLoadingId, setRepoTreeLoadingId] = useState(null);
    const [expandedPluginDirs, setExpandedPluginDirs] = useState({});
    const [detailFileContent, setDetailFileContent] = useState('');
    const [detailFileLoading, setDetailFileLoading] = useState(false);

    // Section views: 'directory' | 'yours' | 'popular' | 'workflows' | 'trending' | 'new' | 'categories'
    const [sectionView, setSectionView] = useState('directory');
    const [includedExpanded, setIncludedExpanded] = useState(false);

    useEffect(() => {
        if (!selectedPlugin) return;
        const effectiveRepo = resolvePluginGitHubRepo(selectedPlugin);
        if (!effectiveRepo) return;
        const existingPaths = selectedPlugin.filePaths?.length ? selectedPlugin.filePaths : repoTreePaths[selectedPlugin.id];
        if (existingPaths?.length) return;
        let cancelled = false;
        const pluginId = selectedPlugin.id;
        setRepoTreeLoadingId(pluginId);
        fetchPluginRepoTree({ ...selectedPlugin, repo: effectiveRepo }).then(paths => {
            if (!cancelled && paths.length) {
                setRepoTreePaths(prev => ({ ...prev, [pluginId]: paths }));
                if (!paths.includes(selectedDetailFile)) {
                    const preferred = paths.find(p => /readme\.md$/i.test(p)) || paths.find(p => /skill\.md$/i.test(p)) || paths[0];
                    setSelectedDetailFile(preferred);
                }
            }
        }).catch(() => { /* ignore */ }).finally(() => {
            if (!cancelled) setRepoTreeLoadingId(prev => prev === pluginId ? null : prev);
        });
        return () => { cancelled = true; };
    }, [selectedPlugin?.id]);

    useEffect(() => {
        if (!selectedPlugin || detailTab !== 'files') return;
        const dynamicPaths = repoTreePaths[selectedPlugin.id];
        const effectivePlugin = dynamicPaths?.length ? { ...selectedPlugin, filePaths: dynamicPaths } : selectedPlugin;
        const files = getPluginFiles(effectivePlugin);
        const active = files.find(f => f.path === selectedDetailFile) || files[0];
        if (!active) return;
        if (active.content !== null && active.content !== undefined) {
            setDetailFileContent(active.content);
            setDetailFileLoading(false);
            return;
        }
        let cancelled = false;
        setDetailFileLoading(true);
        fetchRepoFileContent(effectivePlugin, active.path)
            .then(txt => { if (!cancelled) setDetailFileContent(txt); })
            .catch(() => { if (!cancelled) setDetailFileContent('Unable to load file from GitHub.'); })
            .finally(() => { if (!cancelled) setDetailFileLoading(false); });
        return () => { cancelled = true; };
    }, [selectedPlugin?.id, detailTab, selectedDetailFile, repoTreePaths]);

    useEffect(() => {
        if (!initialPluginId) return;
        const all = [...customPlugins, ...CATALOG_PLUGINS];
        const target = String(initialPluginId).toLowerCase();
        const found = all.find(p =>
            String(p.id).toLowerCase() === target
            || String(p.slug || '').toLowerCase() === target
            || String(p.name || '').toLowerCase() === target
        );
        if (found) {
            setSelectedPlugin(found);
            setDetailTab('overview');
            setShowAllTools(false);
        }
        onConsumeInitialPlugin?.();
    }, [initialPluginId]);

    // OAuth / Bearer auth modal fallback
    const [authModalPlugin, setAuthModalPlugin] = useState(null);
    const [authTokenInput, setAuthTokenInput] = useState('');
    const [authBusyId, setAuthBusyId] = useState(null);

    // Disconnect / Remove confirmation modals
    const [confirmDisconnect, setConfirmDisconnect] = useState(null);
    const [confirmRemove, setConfirmRemove] = useState(null);

    // Add custom connector modal
    const [connectorModal, setConnectorModal] = useState(null);
    const [connectorUrl, setConnectorUrl] = useState('');

    // Create a plugin modal (multi-file SKILL.md editor)
    const [createModal, setCreateModal] = useState(false);
    const [newName, setNewName] = useState('');
    const [newDesc, setNewDesc] = useState('');
    const [pluginFiles, setPluginFiles] = useState([
        { path: '/skills/skill/SKILL.md', name: 'SKILL.md', content: '---\nname: ""\n---\n\n#\n' }
    ]);
    const [activeFilePath, setActiveFilePath] = useState('/skills/skill/SKILL.md');
    const [previewSkill, setPreviewSkill] = useState(false);

    // Add marketplace modal
    // Add / Manage marketplaces
    const [marketplaceModal, setMarketplaceModal] = useState(false);
    const [marketplaceStep, setMarketplaceStep] = useState('choose');
    const [repoInput, setRepoInput] = useState('');
    const [autoSyncInput, setAutoSyncInput] = useState(false);
    const [syncingRepo, setSyncingRepo] = useState(false);
    const [marketplaces, setMarketplaces] = useState(() => loadMarketplaces());
    const [manageMarketplacesModal, setManageMarketplacesModal] = useState(false);
    const [activeMarketplaceRepo, setActiveMarketplaceRepo] = useState(null);

    // Upload a plugin screen
    const [uploadPage, setUploadPage] = useState(false);
    const [stagedFiles, setStagedFiles] = useState([]);
    const [draggingUpload, setDraggingUpload] = useState(false);
    const uploadRef = useRef(null);

    const [notice, setNotice] = useState('');

    useEffect(() => {
        let cancelled = false;
        const syncActiveConnections = () => fetchComposioConnections().then(async (res) => {
            if (cancelled || !res?.ok || !Array.isArray(res.connections)) return;
            for (const conn of res.connections) {
                const plugin = CATALOG_PLUGINS.find(p => p.id === conn.pluginId && p.kind === 'Connector');
                if (!plugin) continue;
                const current = connectorStates[plugin.id];
                if (plugin.authMode === 'direct_mcp') {
                    continue;
                }
                if (current?.disconnected || (current?.status === 'connected' && current?.provider === 'mcp' && current?.token)) {
                    continue;
                }
                if (/mcp\.(figma|notion)\.(com)|mcp\.linear\.app/i.test(plugin.mcpUrl || '')) {
                    continue;
                }
                if (current?.status === 'connected' && current?.connectedAccountId === conn.connectedAccountId && current?.tools?.length) {
                    continue;
                }
                let tools = current?.tools || [];
                if (!tools.length) {
                    try {
                        const tRes = await fetchComposioTools(conn.toolkitSlug);
                        if (tRes?.ok && Array.isArray(tRes.tools)) tools = tRes.tools;
                    } catch { /* ignore */ }
                }
                if (cancelled) return;
                installConnectorToMcp(plugin.name, plugin.mcpUrl, {
                    headers: { 'X-Composio-Connected-Account': conn.connectedAccountId, 'X-Composio-Toolkit': conn.toolkitSlug },
                    enabled: true,
                });
                setConnectorStates(prev => {
                    const next = {
                        ...prev,
                        [plugin.id]: {
                            ...(prev[plugin.id] || {}),
                            status: 'connected',
                            provider: 'composio',
                            connectedAccountId: conn.connectedAccountId,
                            toolkitSlug: conn.toolkitSlug,
                            tools,
                        },
                    };
                    saveConnectorStates(next);
                    return next;
                });
            }
        }).catch(() => { /* ignore if bridge offline */ });
        syncActiveConnections();
        window.addEventListener('focus', syncActiveConnections);
        return () => {
            cancelled = true;
            window.removeEventListener('focus', syncActiveConnections);
        };
    }, []);

    useEffect(() => {
        let cancelled = false;
        ensureDefaultMarketplaceSynced().then(merged => {
            if (!cancelled && Array.isArray(merged)) {
                setCustomPlugins(merged);
            }
        });
        return () => { cancelled = true; };
    }, []);

    const allPlugins = [...customPlugins, ...CATALOG_PLUGINS];
    const mcpServers = loadMcpServers();

    const filtered = allPlugins.filter(item => {
        if (kindFilter === 'Connectors' && item.kind !== 'Connector') return false;
        if (kindFilter === 'Skills' && item.kind !== 'Skill') return false;
        if (tierFilter !== 'All' && item.tier !== tierFilter) return false;
        if (categoryFilter && String(item.category || '').toLowerCase() !== categoryFilter.toLowerCase()) return false;
        if (query.trim()) {
            const q = query.toLowerCase();
            return `${item.name} ${item.description} ${item.author} ${item.kind} ${item.category || ''}`.toLowerCase().includes(q);
        }
        return true;
    });
    const includedList = allPlugins.filter(p => p.included);
    const searchMatches = query.trim()
        ? allPlugins.filter(p => `${p.name} ${p.description} ${p.author} ${p.kind}`.toLowerCase().includes(query.toLowerCase())).slice(0, 5)
        : [];
    const matchingCategories = query.trim()
        ? PLUGIN_CATEGORIES.filter(c => c.toLowerCase().includes(query.toLowerCase())).slice(0, 3)
        : [];

    const installedList = allPlugins.filter(p => installedIds.includes(p.id));
    const popularList = filtered.filter(p => CATALOG_PLUGINS.some(c => c.id === p.id));
    const trendingList = filtered.filter(p => !CATALOG_PLUGINS.some(c => c.id === p.id));
    const isSearchingOrFiltered = Boolean(query.trim()) || kindFilter !== 'All' || tierFilter !== 'All';

    const updateConnState = (pluginId, patch) => {
        setConnectorStates(prev => {
            const next = { ...prev, [pluginId]: { ...(prev[pluginId] || {}), ...patch } };
            saveConnectorStates(next);
            return next;
        });
    };

    const finalizeConnectorSuccess = async (plugin, authInfo = '') => {
        const isObj = authInfo && typeof authInfo === 'object';
        const accessToken = isObj ? (authInfo.accessToken || '') : String(authInfo || '');
        const provider = isObj ? (authInfo.provider || '') : '';
        const connectedAccountId = isObj ? (authInfo.connectedAccountId || '') : '';
        const toolkitSlug = isObj ? (authInfo.toolkitSlug || '') : '';
        let tools = isObj && Array.isArray(authInfo.tools) ? authInfo.tools : [];

        const headers = accessToken
            ? { Authorization: `Bearer ${accessToken}` }
            : (connectedAccountId ? { 'X-Composio-Connected-Account': connectedAccountId, ...(toolkitSlug ? { 'X-Composio-Toolkit': toolkitSlug } : {}) } : {});
        installConnectorToMcp(plugin.name, plugin.mcpUrl, { headers, enabled: true });

        if (!tools.length && plugin.mcpUrl && provider !== 'composio') {
            try {
                const res = await testConnectorTools(plugin.mcpUrl, headers);
                if (res.ok && Array.isArray(res.tools)) tools = res.tools;
            } catch {
                // keep connected even if tool probe fails
            }
        }
        updateConnState(plugin.id, {
            status: 'connected',
            tools,
            token: accessToken,
            provider,
            connectedAccountId,
            toolkitSlug,
        });
        setNotice(`Connected ${plugin.name}${tools.length ? ` (${tools.length} tools loaded)` : ''}.`);
    };

    const handleConnectClick = async (plugin, e) => {
        if (e) e.stopPropagation();
        if (!plugin.mcpUrl) {
            setConnectorUrl('');
            setConnectorModal(plugin);
            return;
        }

        if (!plugin.authRequired) {
            setAuthBusyId(plugin.id);
            await finalizeConnectorSuccess(plugin);
            setAuthBusyId(null);
            return;
        }

        setAuthBusyId(plugin.id);
        const popup = window.open('about:blank', '_blank', 'width=540,height=680');
        try {
            const start = await startConnectorOAuth(plugin);
            if (start.ok && start.authUrl && start.state) {
                const oauthProvider = start.provider || '';
                if (popup && !popup.closed) {
                    popup.location.href = start.authUrl;
                } else {
                    window.open(start.authUrl, '_blank');
                }
                const finished = await new Promise((resolve) => {
                    let done = false;
                    const cleanup = () => {
                        window.removeEventListener('message', onMsg);
                        clearInterval(poller);
                        clearTimeout(timeout);
                    };
                    const onMsg = (ev) => {
                        if ((ev.data?.type === 'iecodez-oauth' || ev.data?.type === 'openclaude-oauth') && ev.data?.state === start.state) {
                            done = true;
                            cleanup();
                            resolve(ev.data);
                        }
                    };
                    window.addEventListener('message', onMsg);
                    const poller = setInterval(async () => {
                        if (done) return;
                        try {
                            const st = await pollConnectorOAuth(start.state, oauthProvider);
                            if (st.status === 'done') {
                                done = true;
                                cleanup();
                                resolve({
                                    ok: true,
                                    provider: st.provider || oauthProvider,
                                    accessToken: st.accessToken,
                                    connectedAccountId: st.connectedAccountId,
                                    toolkitSlug: st.toolkitSlug,
                                    tools: st.tools,
                                });
                            } else if (st.status === 'error') {
                                done = true;
                                cleanup();
                                resolve({ ok: false, error: st.error });
                            }
                        } catch { /* ignore */ }
                    }, 1000);
                    const timeout = setTimeout(() => {
                        if (!done) {
                            done = true;
                            cleanup();
                            resolve({ ok: false, error: 'Authorization timed out.' });
                        }
                    }, 600000);
                });

                if (finished.ok && (finished.accessToken || finished.connectedAccountId)) {
                    await finalizeConnectorSuccess(plugin, finished);
                } else {
                    setNotice(finished.error || 'Authorization was not completed.');
                }
            } else {
                if (popup && !popup.closed) popup.close();
                // Provider does not expose managed OAuth2 (e.g. Cloudflare API Key) -> prompt for Bearer token
                setAuthTokenInput('');
                setAuthModalPlugin(plugin);
            }
        } catch {
            if (popup && !popup.closed) popup.close();
            setAuthTokenInput('');
            setAuthModalPlugin(plugin);
        } finally {
            setAuthBusyId(null);
        }
    };

    const submitBearerAuth = async (e) => {
        e.preventDefault();
        if (!authModalPlugin) return;
        const plugin = authModalPlugin;
        const token = authTokenInput.trim();
        setAuthModalPlugin(null);
        setAuthTokenInput('');
        setAuthBusyId(plugin.id);
        await finalizeConnectorSuccess(plugin, token);
        setAuthBusyId(null);
    };

    const refreshTools = async (plugin) => {
        const st = connectorStates[plugin.id] || {};
        const headers = st.token ? { Authorization: `Bearer ${st.token}` } : {};
        setAuthBusyId(plugin.id);
        try {
            const res = st.provider === 'composio' && st.toolkitSlug
                ? await fetchComposioTools(st.toolkitSlug)
                : await testConnectorTools(plugin.mcpUrl, headers);
            if (res.ok) {
                updateConnState(plugin.id, { status: 'connected', tools: res.tools || [] });
                setNotice(`Refreshed ${plugin.name}: ${(res.tools || []).length} tools available.`);
            } else {
                setNotice(res.error || `Could not refresh tools for ${plugin.name}.`);
            }
        } catch (err) {
            setNotice(err?.message || 'Failed to refresh tools.');
        } finally {
            setAuthBusyId(null);
        }
    };

    const addOrInstallPlugin = async (plugin, e) => {
        if (e) e.stopPropagation();
        if (installedIds.includes(plugin.id)) {
            setConfirmRemove(plugin);
            return;
        }
        if (plugin.kind === 'Connector') {
            if (!plugin.mcpUrl) {
                setConnectorUrl('');
                setConnectorModal(plugin);
                return;
            }
            const next = [...installedIds, plugin.id];
            setInstalledIds(next);
            saveInstalledPluginIds(next);
            if (plugin.authRequired) {
                installConnectorToMcp(plugin.name, plugin.mcpUrl, { enabled: false });
                updateConnState(plugin.id, { status: 'not_connected', tools: [] });
            } else {
                await finalizeConnectorSuccess(plugin);
            }
            return;
        }

        const next = [...installedIds, plugin.id];
        setInstalledIds(next);
        saveInstalledPluginIds(next);

        if (plugin.repo && !plugin.instructions) {
            const hydrated = await hydratePluginInstructions(plugin);
            if (hydrated.instructions) {
                const updated = customPlugins.map(item => item.id === plugin.id ? hydrated : item);
                setCustomPlugins(updated);
                saveCustomPlugins(updated);
            }
        }
    };

    const executeDisconnect = (plugin) => {
        setConnectorEnabledInMcp(plugin.mcpUrl, false, {});
        updateConnState(plugin.id, { status: 'not_connected', disconnected: true, provider: '', connectedAccountId: '', toolkitSlug: '', token: '', tools: [] });
        setConfirmDisconnect(null);
        setNotice(`Disconnected ${plugin.name}.`);
    };

    const executeRemove = (plugin) => {
        const next = installedIds.filter(id => id !== plugin.id);
        setInstalledIds(next);
        saveInstalledPluginIds(next);
        if (plugin.kind === 'Connector' && plugin.mcpUrl) {
            removeConnectorFromMcp(plugin.mcpUrl);
        }
        setConnectorStates(prev => {
            const copy = { ...prev };
            delete copy[plugin.id];
            saveConnectorStates(copy);
            return copy;
        });
        setConfirmRemove(null);
        setNotice(`Removed ${plugin.name}.`);
    };

    const submitConnector = (e) => {
        e.preventDefault();
        const url = connectorUrl.trim();
        if (!/^https?:\/\//i.test(url)) {
            setNotice('Enter a valid http:// or https:// MCP server URL.');
            return;
        }
        const label = connectorModal?.name || (() => {
            try { return new URL(url).hostname; } catch { return 'Custom Connector'; }
        })();
        const targetId = connectorModal?.id || `custom-mcp-${Date.now()}`;
        const pluginObj = connectorModal?.id ? { ...connectorModal, mcpUrl: url } : {
            id: targetId,
            name: label,
            kind: 'Connector',
            author: 'Custom MCP',
            tier: 'Community',
            authRequired: true,
            description: url,
            mcpUrl: url,
        };
        if (!connectorModal?.id) {
            const nextCustom = [pluginObj, ...customPlugins];
            setCustomPlugins(nextCustom);
            saveCustomPlugins(nextCustom);
        }
        if (!installedIds.includes(targetId)) {
            const nextIds = [...installedIds, targetId];
            setInstalledIds(nextIds);
            saveInstalledPluginIds(nextIds);
        }
        installConnectorToMcp(label, url, { enabled: false });
        updateConnState(targetId, { status: 'not_connected', tools: [] });
        setConnectorModal(null);
        setConnectorUrl('');
        handleConnectClick(pluginObj);
    };

    const openCreateModal = () => {
        setNewName('');
        setNewDesc('');
        setPluginFiles([{ path: '/skills/skill/SKILL.md', name: 'SKILL.md', content: '---\nname: ""\n---\n\n#\n' }]);
        setActiveFilePath('/skills/skill/SKILL.md');
        setPreviewSkill(false);
        setCreateModal(true);
    };

    const activePluginFile = pluginFiles.find(f => f.path === activeFilePath) || pluginFiles[0];

    const addPluginFile = () => {
        const idx = pluginFiles.length + 1;
        const name = `helper-${idx}.md`;
        const path = `/skills/skill/${name}`;
        setPluginFiles(prev => [...prev, { path, name, content: `# ${name}\n` }]);
        setActiveFilePath(path);
    };

    const submitCreatePlugin = (e) => {
        e.preventDefault();
        const name = newName.trim() || 'custom-skill';
        const created = {
            id: `custom-${Date.now()}`,
            name,
            kind: 'Skill',
            author: 'Created by you',
            tier: 'Community',
            description: newDesc.trim() || 'Custom skill plugin',
            files: pluginFiles,
        };
        const nextCustom = [created, ...customPlugins];
        setCustomPlugins(nextCustom);
        saveCustomPlugins(nextCustom);
        const nextIds = [...installedIds, created.id];
        setInstalledIds(nextIds);
        saveInstalledPluginIds(nextIds);
        setCreateModal(false);
        setNotice(`Saved plugin "${name}".`);
    };

    const handleSyncRepo = async (e) => {
        e.preventDefault();
        setSyncingRepo(true);
        try {
            const synced = await syncMarketplaceRepo(repoInput);
            const meta = synced._meta;
            if (!synced.length) {
                setNotice('No plugins found in that repository.');
            } else {
                const byId = new Map(customPlugins.map(p => [p.id, p]));
                for (const p of synced) byId.set(p.id, p);
                const nextCustom = Array.from(byId.values());
                setCustomPlugins(nextCustom);
                saveCustomPlugins(nextCustom);
                if (meta) {
                    const nextMkts = [
                        { ...meta, autoSync: autoSyncInput, pluginIds: synced.map(p => p.id) },
                        ...marketplaces.filter(m => m.ownerRepo !== meta.ownerRepo),
                    ];
                    setMarketplaces(nextMkts);
                    saveMarketplaces(nextMkts);
                    setActiveMarketplaceRepo(meta.ownerRepo);
                }
                setMarketplaceModal(false);
                setRepoInput('');
                setAutoSyncInput(false);
                setNotice(`Synced ${synced.length} plugin(s) from ${meta?.ownerRepo || repoInput.trim()}.`);
            }
        } catch (err) {
            setNotice(err.message || 'Failed to sync repository.');
        } finally {
            setSyncingRepo(false);
        }
    };

    const refreshMarketplace = async (mkt) => {
        try {
            const synced = await syncMarketplaceRepo(mkt.ownerRepo);
            const meta = synced._meta;
            const byId = new Map(customPlugins.map(p => [p.id, p]));
            for (const p of synced) byId.set(p.id, p);
            const nextCustom = Array.from(byId.values());
            setCustomPlugins(nextCustom);
            saveCustomPlugins(nextCustom);
            const nextMkts = marketplaces.map(m => m.ownerRepo === mkt.ownerRepo
                ? { ...m, ...(meta || {}), pluginIds: synced.map(p => p.id) }
                : m);
            setMarketplaces(nextMkts);
            saveMarketplaces(nextMkts);
            setNotice(`Updated ${mkt.name} (${synced.length} plugin(s)).`);
        } catch (err) {
            setNotice(err.message || `Failed to update ${mkt.name}.`);
        }
    };

    const removeMarketplace = (mkt) => {
        const idsToRemove = new Set(mkt.pluginIds || customPlugins.filter(p => p.repo === mkt.ownerRepo).map(p => p.id));
        const nextCustom = customPlugins.filter(p => !idsToRemove.has(p.id));
        setCustomPlugins(nextCustom);
        saveCustomPlugins(nextCustom);
        const nextInstalled = installedIds.filter(id => !idsToRemove.has(id));
        setInstalledIds(nextInstalled);
        saveInstalledPluginIds(nextInstalled);
        const nextMkts = marketplaces.filter(m => m.ownerRepo !== mkt.ownerRepo);
        setMarketplaces(nextMkts);
        saveMarketplaces(nextMkts);
        if (activeMarketplaceRepo === mkt.ownerRepo) setActiveMarketplaceRepo(null);
        setNotice(`Removed marketplace ${mkt.name}.`);
    };

    const processUploadedFiles = async () => {
        if (!stagedFiles.length) return;
        const added = [];
        for (const file of stagedFiles) {
            const lower = file.name.toLowerCase();
            if (lower.endsWith('.json')) {
                try {
                    const parsed = JSON.parse(await file.text());
                    const items = Array.isArray(parsed) ? parsed : [parsed];
                    items.filter(x => x?.name).forEach((x, idx) => {
                        added.push({
                            id: `upload-${Date.now()}-${idx}`,
                            name: String(x.name),
                            kind: x.kind === 'Connector' || x.mcpUrl ? 'Connector' : 'Skill',
                            author: String(x.author || 'Uploaded'),
                            tier: 'Community',
                            description: String(x.description || 'Uploaded plugin manifest'),
                            mcpUrl: x.mcpUrl || '',
                        });
                    });
                } catch { /* skip */ }
            } else {
                const text = lower.endsWith('.md') || lower.endsWith('.skill') ? await file.text() : '';
                const base = file.name.replace(/\.(zip|plugin|skill|md)$/i, '');
                added.push({
                    id: `upload-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                    name: base || file.name,
                    kind: 'Skill',
                    author: 'Uploaded file',
                    tier: 'Community',
                    description: text ? text.slice(0, 110).replace(/\s+/g, ' ') : `Uploaded from ${file.name}`,
                });
            }
        }
        if (added.length) {
            const nextCustom = [...added, ...customPlugins];
            setCustomPlugins(nextCustom);
            saveCustomPlugins(nextCustom);
            const nextIds = [...installedIds, ...added.map(a => a.id)];
            setInstalledIds(nextIds);
            saveInstalledPluginIds(nextIds);
            setNotice(`Uploaded ${added.length} plugin(s).`);
        }
        setStagedFiles([]);
        setUploadPage(false);
    };

    // 1. Upload a plugin page
    if (uploadPage) {
        return (
            <div className={compact ? 'plugins-scroller is-compact' : 'library-scroller'}>
                <section className="plugins-upload-page">
                    <button type="button" className="text-button plugins-back-link" onClick={() => { setUploadPage(false); setStagedFiles([]); }}>
                        <ArrowLeft size={15} />Plugins
                    </button>
                    <h1>Upload a plugin</h1>
                    <p className="plugins-subtext">Add a plugin to your workspace from a <code>.zip</code> or <code>.plugin</code> archive, or a skill from a <code>.skill</code>, <code>.zip</code>, or <code>.md</code> file.</p>

                    <div className="plugins-info-box">
                        <Info size={16} />
                        <span>Only upload plugins you trust, because custom plugins are not verified.</span>
                    </div>

                    <label className="field-label">Plugin file</label>
                    <input ref={uploadRef} type="file" multiple accept=".zip,.plugin,.skill,.md,.json" className="sr-only" onChange={e => setStagedFiles(Array.from(e.target.files || []))} />
                    <div
                        className={`plugins-dropzone ${draggingUpload ? 'is-dragging' : ''}`}
                        role="button"
                        tabIndex={0}
                        onClick={() => uploadRef.current?.click()}
                        onKeyDown={e => { if (e.key === 'Enter') uploadRef.current?.click(); }}
                        onDragOver={e => { e.preventDefault(); setDraggingUpload(true); }}
                        onDragLeave={() => setDraggingUpload(false)}
                        onDrop={e => { e.preventDefault(); setDraggingUpload(false); setStagedFiles(Array.from(e.dataTransfer.files || [])); }}
                    >
                        <Upload size={20} />
                        <span>{stagedFiles.length ? stagedFiles.map(f => f.name).join(', ') : 'Drag and drop plugin or skill files here, or browse — you can add several at once'}</span>
                    </div>
                    <p className="plugins-upload-hint">
                        The archive must contain a <code>.claude-plugin/plugin.json</code> manifest, or a top-level <code>SKILL.md</code> that declares the plugin’s components.
                    </p>

                    <div className="plugins-upload-actions">
                        <button type="button" className="primary-button" disabled={!stagedFiles.length} onClick={processUploadedFiles}>Upload</button>
                        <button type="button" className="secondary-button" onClick={() => { setUploadPage(false); setStagedFiles([]); }}>Cancel</button>
                        {!stagedFiles.length && <span className="plugins-subtext">Choose a file to continue.</span>}
                    </div>
                </section>
            </div>
        );
    }

    // 2. Plugin Detail Page (matches Screenshots 8 & 9)
    if (selectedPlugin) {
        const plugin = allPlugins.find(p => p.id === selectedPlugin.id) || selectedPlugin;
        const isInstalled = installedIds.includes(plugin.id);
        const connState = connectorStates[plugin.id] || {};
        const isConnected = connState.status === 'connected';
        const tools = Array.isArray(connState.tools) ? connState.tools : [];
        const visibleTools = showAllTools ? tools : tools.slice(0, 8);
        let hostName = '';
        try { if (plugin.mcpUrl) hostName = new URL(plugin.mcpUrl).hostname; } catch { /* ignore */ }

        return (
            <div className={compact ? 'plugins-scroller is-compact' : 'library-scroller'}>
                <section className="plugin-detail-page">
                    <button type="button" className="text-button plugins-back-link" onClick={() => { setSelectedPlugin(null); setShowAllTools(false); }}>
                        <ArrowLeft size={15} />All
                    </button>

                    <div className="plugin-detail-top">
                        <div className="plugin-detail-identity">
                            <div className="plugin-icon-badge is-large"><PluginLogo plugin={plugin} size={30} /></div>
                            <div>
                                <div className="plugin-card-title">
                                    <h1>{plugin.name}</h1>
                                    {plugin.tier === 'Verified' && <BadgeCheck size={17} className="plugin-verified" />}
                                </div>
                                <p className="plugins-subtext">{plugin.author} · {plugin.description}</p>
                            </div>
                        </div>
                        <div className="plugin-detail-actions">
                            {isInstalled && onTryInChat && (
                                <button type="button" className="secondary-button" onClick={() => onTryInChat(plugin)}>
                                    Try in chat
                                </button>
                            )}
                            <button
                                type="button"
                                className={isInstalled ? 'secondary-button' : 'primary-button'}
                                onClick={() => addOrInstallPlugin(plugin)}
                            >
                                {isInstalled ? '✓ Added' : 'Add'}
                            </button>
                        </div>
                    </div>

                    {notice && <div className="workspace-notice" role="status">{notice}<button className="icon-button" onClick={() => setNotice('')} aria-label="Dismiss">×</button></div>}

                    <div className={compact ? 'plugin-detail-layout is-compact' : 'plugin-detail-layout'}>
                        <div className="plugin-detail-main">
                            {(() => {
                                const dynamicPaths = repoTreePaths[plugin.id];
                                const effectivePlugin = dynamicPaths?.length ? { ...plugin, filePaths: dynamicPaths } : plugin;
                                const hasRepoFiles = Boolean(resolvePluginGitHubRepo(plugin) || plugin.filePaths?.length || plugin.files?.length);
                                const isLoadingTree = repoTreeLoadingId === plugin.id && !dynamicPaths?.length && !plugin.filePaths?.length;
                                const files = hasRepoFiles || plugin.kind === 'Skill' ? getPluginFiles(effectivePlugin) : [];
                                if (plugin.kind === 'Connector' && !isInstalled) return null;
                                return (
                                    <div className="plugin-detail-tabs">
                                        <button type="button" className={detailTab === 'overview' ? 'is-active' : ''} onClick={() => setDetailTab('overview')}>Overview</button>
                                        {plugin.kind === 'Connector' && isInstalled && (
                                            <button type="button" className={detailTab === 'permissions' ? 'is-active' : ''} onClick={() => setDetailTab('permissions')}>Permissions</button>
                                        )}
                                        {(plugin.kind === 'Skill' || hasRepoFiles) && (
                                            <button type="button" className={detailTab === 'files' ? 'is-active' : ''} onClick={() => { setDetailTab('files'); if (files[0] && !files.some(f => f.path === selectedDetailFile)) setSelectedDetailFile(files.find(f => /readme\.md$/i.test(f.path))?.path || files[0].path); }}>Files · {isLoadingTree ? '…' : files.length}</button>
                                        )}
                                    </div>
                                );
                            })()}

                            {plugin.kind === 'Connector' && detailTab === 'permissions' && isInstalled ? (() => {
                                const pluginPerms = connectorPermissions[plugin.id] || {};
                                const defaultModeForCategory = (cat) => (cat === 'read' ? 'allow' : 'approval');
                                const getToolMode = (toolName, cat) => pluginPerms[toolName] || defaultModeForCategory(cat);
                                const setToolMode = (toolName, mode) => {
                                    setConnectorPermissions(prev => {
                                        const next = {
                                            ...prev,
                                            [plugin.id]: { ...(prev[plugin.id] || {}), [toolName]: mode },
                                        };
                                        saveConnectorPermissions(next);
                                        return next;
                                    });
                                };
                                const setCategoryMode = (catTools, mode) => {
                                    setConnectorPermissions(prev => {
                                        const updated = { ...(prev[plugin.id] || {}) };
                                        for (const t of catTools) updated[t.name] = mode;
                                        const next = { ...prev, [plugin.id]: updated };
                                        saveConnectorPermissions(next);
                                        return next;
                                    });
                                };
                                const groups = [
                                    { key: 'interactive', label: 'Interactive tools', items: tools.filter(t => classifyConnectorTool(t.name) === 'interactive') },
                                    { key: 'read', label: 'Read-only tools', items: tools.filter(t => classifyConnectorTool(t.name) === 'read') },
                                    { key: 'write', label: 'Write/delete tools', items: tools.filter(t => classifyConnectorTool(t.name) === 'write') },
                                ].filter(g => g.items.length > 0);
                                return (
                                    <div className="perm-section">
                                        <p className="plugins-subtext">Choose when ieCodez is allowed to use these tools.</p>
                                        {groups.length === 0 ? (
                                            <div className="connector-detail-card">
                                                <p className="plugins-subtext">{isConnected ? 'No tools loaded yet. Click Refresh tools list in the connector menu.' : 'Connect this plugin first to configure tool permissions.'}</p>
                                            </div>
                                        ) : groups.map(group => {
                                            const isCatOpen = expandedPermCategories[group.key] !== false;
                                            const modes = new Set(group.items.map(t => getToolMode(t.name, group.key)));
                                            const catValue = modes.size === 1 ? [...modes][0] : 'custom';
                                            return (
                                                <div key={group.key} className="perm-category-card">
                                                    <div className="perm-category-head">
                                                        <button
                                                            type="button"
                                                            className="perm-category-toggle"
                                                            onClick={() => setExpandedPermCategories(prev => ({ ...prev, [group.key]: !isCatOpen }))}
                                                        >
                                                            {isCatOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                                                            <span>{group.label}</span>
                                                            <span className="plugins-subtext">({group.items.length})</span>
                                                        </button>
                                                        <select
                                                            className="perm-category-select"
                                                            aria-label={`${group.label}: permission for all tools`}
                                                            value={catValue}
                                                            onChange={(e) => { if (e.target.value !== 'custom') setCategoryMode(group.items, e.target.value); }}
                                                        >
                                                            <option value="allow">Always allow</option>
                                                            <option value="approval">Needs approval</option>
                                                            <option value="blocked">Blocked</option>
                                                            {catValue === 'custom' && <option value="custom">Custom</option>}
                                                        </select>
                                                    </div>
                                                    {isCatOpen && (
                                                        <div className="perm-tool-list">
                                                            {group.items.map(tool => {
                                                                const mode = getToolMode(tool.name, group.key);
                                                                const isToolOpen = Boolean(expandedPermTools[tool.name]);
                                                                const isRawOpen = Boolean(expandedRawSchemas[tool.name]);
                                                                return (
                                                                    <div key={tool.name} className="perm-tool-row">
                                                                        <div className="perm-tool-main">
                                                                            <div className="perm-tool-info">
                                                                                <strong className="perm-tool-title">{formatToolDisplayTitle(tool.name)}</strong>
                                                                                <p className="perm-tool-desc">{tool.description || tool.name}</p>
                                                                            </div>
                                                                            <div className="perm-tool-controls">
                                                                                <div className="perm-radio-group" role="radiogroup" aria-label={`Permission for ${tool.name}`}>
                                                                                    <button type="button" role="radio" aria-checked={mode === 'allow'} title="Always allow" className={`perm-radio-btn ${mode === 'allow' ? 'is-active is-allow' : ''}`} onClick={() => setToolMode(tool.name, 'allow')}><CheckCircle2 size={14} /></button>
                                                                                    <button type="button" role="radio" aria-checked={mode === 'approval'} title="Needs approval" className={`perm-radio-btn ${mode === 'approval' ? 'is-active is-approval' : ''}`} onClick={() => setToolMode(tool.name, 'approval')}><Hand size={14} /></button>
                                                                                    <button type="button" role="radio" aria-checked={mode === 'blocked'} title="Blocked" className={`perm-radio-btn ${mode === 'blocked' ? 'is-active is-blocked' : ''}`} onClick={() => setToolMode(tool.name, 'blocked')}><Ban size={14} /></button>
                                                                                </div>
                                                                                <button type="button" className="icon-button" aria-label={`Details for ${tool.name}`} onClick={() => setExpandedPermTools(prev => ({ ...prev, [tool.name]: !isToolOpen }))}>
                                                                                    {isToolOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                                                                                </button>
                                                                            </div>
                                                                        </div>
                                                                        {isToolOpen && (
                                                                            <div className="perm-tool-expanded">
                                                                                <div className="perm-meta-row">
                                                                                    <span>Tool name</span>
                                                                                    <code>{tool.name}</code>
                                                                                </div>
                                                                                <div className="perm-meta-row">
                                                                                    <span>Inputs</span>
                                                                                    <span>{tool.inputSchema?.properties ? Object.keys(tool.inputSchema.properties).join(', ') : 'Configured at runtime'}</span>
                                                                                </div>
                                                                                <div>
                                                                                    <button type="button" className="text-button" onClick={() => setExpandedRawSchemas(prev => ({ ...prev, [tool.name]: !isRawOpen }))}>
                                                                                        {isRawOpen ? '▾ Raw schema' : '▸ Raw schema'}
                                                                                    </button>
                                                                                    {isRawOpen && (
                                                                                        <pre className="perm-raw-schema">{JSON.stringify({ name: tool.name, description: tool.description || '', inputSchema: tool.inputSchema || { type: 'object' } }, null, 2)}</pre>
                                                                                    )}
                                                                                </div>
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                );
                                                            })}
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                );
                            })() : plugin.kind === 'Connector' && detailTab === 'overview' ? (() => {
                                const showDetails = !isConnected || connectorDetailsExpanded;
                                const interactiveTools = tools.filter(t => classifyConnectorTool(t.name) === 'interactive');
                                const readTools = tools.filter(t => classifyConnectorTool(t.name) === 'read');
                                const writeTools = tools.filter(t => classifyConnectorTool(t.name) === 'write');
                                const relatedList = allPlugins.filter(p => p.id !== plugin.id && (p.category === plugin.category || p.kind === 'Connector')).slice(0, 6);
                                return (
                                    <>
                                        <p className="plugin-detail-desc">{plugin.description}</p>
                                        <h2>Connectors</h2>
                                        <div className="connector-detail-card">
                                            <div className="connector-detail-head">
                                                <div className="connector-detail-title">
                                                    <PluginLogo plugin={plugin} size={22} />
                                                    <strong>{plugin.name}</strong>
                                                    <span className={`connector-status-pill ${isConnected ? 'is-connected' : 'is-disconnected'}`}>
                                                        {isConnected ? '✓ Connected' : 'Not connected'}
                                                    </span>
                                                </div>
                                                <div className="connector-detail-actions">
                                                    {!isConnected ? (
                                                        <button
                                                            type="button"
                                                            className="secondary-button"
                                                            disabled={authBusyId === plugin.id}
                                                            onClick={() => {
                                                                if (!isInstalled) {
                                                                    const next = [...installedIds, plugin.id];
                                                                    setInstalledIds(next);
                                                                    saveInstalledPluginIds(next);
                                                                }
                                                                handleConnectClick(plugin);
                                                            }}
                                                        >
                                                            {authBusyId === plugin.id ? 'Connecting…' : 'Connect'}
                                                        </button>
                                                    ) : (
                                                        <>
                                                            <button type="button" className="connector-details-toggle" onClick={() => setConnectorDetailsExpanded(s => !s)}>
                                                                {connectorDetailsExpanded ? 'Hide details' : 'Show details'}
                                                                {connectorDetailsExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                                                            </button>
                                                            <Menu label="Connector options" align="right" trigger={<MoreHorizontal size={17} />}>
                                                                <button role="menuitem" onClick={() => refreshTools(plugin)}><RefreshCw size={15} />Refresh tools list</button>
                                                                <button role="menuitem" onClick={() => setConfirmDisconnect(plugin)}><Unplug size={15} />Disconnect</button>
                                                                <button role="menuitem" className="danger-text" onClick={() => setConfirmRemove(plugin)}><Trash2 size={15} />Remove</button>
                                                            </Menu>
                                                        </>
                                                    )}
                                                </div>
                                            </div>

                                            {showDetails && (
                                                <div className="connector-meta-grid">
                                                    <span>Connector URL</span>
                                                    <div className="connector-url-copy">
                                                        <code>{plugin.mcpUrl || 'Custom URL'}</code>
                                                        {plugin.mcpUrl && (
                                                            <button type="button" className="icon-button" title="Copy URL" onClick={() => { navigator.clipboard?.writeText(plugin.mcpUrl); setNotice('Connector URL copied.'); }}>
                                                                <Copy size={13} />
                                                            </button>
                                                        )}
                                                    </div>

                                                    <span>Features</span>
                                                    <div><span className="connector-feature-pill">Interactive</span></div>

                                                    {isConnected && tools.length > 0 ? (
                                                        <>
                                                            {interactiveTools.length > 0 && (
                                                                <>
                                                                    <span>Interactive tools</span>
                                                                    <p className="connector-tools-list">{interactiveTools.slice(0, 6).map(t => t.name).join(', ')}{interactiveTools.length > 6 ? ', …' : ''}</p>
                                                                </>
                                                            )}
                                                            {readTools.length > 0 && (
                                                                <>
                                                                    <span>Read-only tools</span>
                                                                    <p className="connector-tools-list">{readTools.slice(0, 8).map(t => t.name).join(', ')}{readTools.length > 8 ? ', …' : ''}</p>
                                                                </>
                                                            )}
                                                            {writeTools.length > 0 && (
                                                                <>
                                                                    <span>Write/delete tools</span>
                                                                    <div>
                                                                        <p className="connector-tools-list">{writeTools.slice(0, 8).map(t => t.name).join(', ')}{writeTools.length > 8 ? ', …' : ''}</p>
                                                                        <button type="button" className="text-button" onClick={() => { setToolsModalSearch(''); setToolsModalPlugin(plugin); }}>
                                                                            Show all {tools.length}
                                                                        </button>
                                                                    </div>
                                                                </>
                                                            )}
                                                            {writeTools.length === 0 && tools.length > 0 && (
                                                                <>
                                                                    <span>All tools</span>
                                                                    <button type="button" className="text-button" onClick={() => { setToolsModalSearch(''); setToolsModalPlugin(plugin); }}>
                                                                        Show all {tools.length}
                                                                    </button>
                                                                </>
                                                            )}
                                                        </>
                                                    ) : (
                                                        <>
                                                            <span>Tools</span>
                                                            <div>
                                                                {tools.length > 0 ? (
                                                                    <>
                                                                        <p className="connector-tools-list">{visibleTools.map(t => t.name).join(', ')}{tools.length > 8 ? ', …' : ''}</p>
                                                                        <button type="button" className="text-button" onClick={() => { setToolsModalSearch(''); setToolsModalPlugin(plugin); }}>
                                                                            Show all {tools.length}
                                                                        </button>
                                                                    </>
                                                                ) : (
                                                                    <span className="plugins-subtext">{isConnected ? 'Connected (click Refresh tools list to inspect)' : 'Available after connecting'}</span>
                                                                )}
                                                            </div>
                                                        </>
                                                    )}

                                                    <span>Sign-in</span>
                                                    <span>{plugin.authRequired ? 'Required' : 'Not required'}</span>
                                                </div>
                                            )}
                                        </div>

                                        {Array.isArray(plugin.tryPrompts) && plugin.tryPrompts.length > 0 && (
                                            <div className="plugin-try-it-section">
                                                <h2>Try it</h2>
                                                <div className="plugin-try-it-chips">
                                                    {plugin.tryPrompts.map(prompt => (
                                                        <button
                                                            key={prompt}
                                                            type="button"
                                                            className="plugin-try-chip"
                                                            disabled={!isInstalled}
                                                            onClick={() => onTryInChat && onTryInChat({ ...plugin, initialPrompt: prompt })}
                                                        >
                                                            “{prompt}”
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>
                                        )}

                                        {relatedList.length > 0 && (
                                            <div className="plugin-related-section">
                                                <h2>Related plugins</h2>
                                                <div className="plugin-related-grid">
                                                    {relatedList.map(rel => (
                                                        <button key={rel.id} type="button" className="plugin-related-card" onClick={() => { setSelectedPlugin(rel); setDetailTab('overview'); setConnectorDetailsExpanded(false); }}>
                                                            <PluginLogo plugin={rel} size={22} />
                                                            <div>
                                                                <strong>{rel.name}</strong>
                                                                <small>{rel.kind}</small>
                                                            </div>
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                    </>
                                );
                            })() : detailTab === 'overview' ? (
                                <>
                                    <p className="plugin-detail-desc">{plugin.description}</p>
                                    <h2>Skills</h2>
                                    <div className="connector-detail-card">
                                        <button type="button" className="skill-accordion-row" aria-expanded={expandedSkillRow} onClick={() => setExpandedSkillRow(s => !s)}>
                                            <FileText size={16} />
                                            <strong>{plugin.name}</strong>
                                            {expandedSkillRow ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                                        </button>
                                        {expandedSkillRow ? (
                                            <div className="skill-accordion-body">
                                                <p className="plugins-subtext">File: <code>skills/{(plugin.slug || plugin.id).toLowerCase()}/SKILL.md</code></p>
                                                <p className="plugins-subtext">{plugin.instructions || plugin.description}</p>
                                            </div>
                                        ) : (
                                            <p className="plugins-subtext">{plugin.instructions || plugin.description}</p>
                                        )}
                                    </div>
                                </>
                            ) : (() => {
                                const dynamicPaths = repoTreePaths[plugin.id];
                                const effectivePlugin = dynamicPaths?.length ? { ...plugin, filePaths: dynamicPaths } : plugin;
                                const files = getPluginFiles(effectivePlugin);
                                const activeFile = files.find(f => f.path === selectedDetailFile) || files[0];
                                const isMd = /\.md$/i.test(activeFile?.path || '');
                                const treeNodes = buildNestedFileTree(files.map(f => f.path));
                                const renderTreeNodes = (nodes, depth = 0) => nodes.map(node => {
                                    if (node.type === 'dir') {
                                        const isExp = Boolean(expandedPluginDirs[node.path]);
                                        return (
                                            <div key={node.path}>
                                                <button type="button" className="ag-tree-row" style={{ paddingLeft: 8 + depth * 12 }} onClick={() => setExpandedPluginDirs(d => ({ ...d, [node.path]: !isExp }))}>
                                                    {isExp ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                                                    <Folder size={13} /><span>{node.name}</span>
                                                </button>
                                                {isExp && renderTreeNodes(node.children, depth + 1)}
                                            </div>
                                        );
                                    }
                                    return (
                                        <button
                                            key={node.path}
                                            type="button"
                                            className={`ag-tree-row ${activeFile?.path === node.path ? 'is-active' : ''}`}
                                            style={{ paddingLeft: 20 + depth * 12 }}
                                            onClick={() => setSelectedDetailFile(node.path)}
                                        >
                                            <FileText size={13} /><span>{node.name}</span>
                                        </button>
                                    );
                                });
                                return (
                                    <div className="plugin-files-split">
                                        <div className="plugin-files-toolbar">
                                            <span className="plugin-version-pill">{plugin.name} {plugin.version || '1.0.0'} · current</span>
                                            {activeFile && (
                                                <button type="button" className="icon-button" title={`Download ${activeFile.path}`} aria-label="Download file" onClick={() => downloadText(activeFile.path.split('/').pop(), detailFileContent || activeFile.content || '', 'text/plain')}>
                                                    <Download size={14} />
                                                </button>
                                            )}
                                        </div>
                                        <div className="plugin-files-panes">
                                            <div className="plugin-files-tree">
                                                {renderTreeNodes(treeNodes)}
                                            </div>
                                            <div className="plugin-files-preview">
                                                <div className="plugin-files-preview-head">
                                                    <span>/{activeFile?.path}</span>
                                                    {isMd && (
                                                        <div className="ag-browser-mode" role="radiogroup" aria-label="File view mode">
                                                            <button type="button" role="radio" aria-checked={detailFileMode === 'preview'} className={detailFileMode === 'preview' ? 'is-active' : ''} title="Preview" onClick={() => setDetailFileMode('preview')}><Eye size={13} /></button>
                                                            <button type="button" role="radio" aria-checked={detailFileMode === 'code'} className={detailFileMode === 'code' ? 'is-active' : ''} title="Code" onClick={() => setDetailFileMode('code')}><Code2 size={13} /></button>
                                                        </div>
                                                    )}
                                                </div>
                                                <div className="plugin-files-preview-body">
                                                    {detailFileLoading ? (
                                                        <p className="plugins-subtext">Loading {activeFile?.path}…</p>
                                                    ) : isMd && detailFileMode === 'preview' ? (
                                                        <div className="oc-markdown"><ReactMarkdown remarkPlugins={[remarkGfm]}>{detailFileContent}</ReactMarkdown></div>
                                                    ) : (
                                                        <pre className="create-plugin-preview">{detailFileContent}</pre>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })()}
                        </div>

                        <aside className="plugin-detail-sidebar">
                            <div><small>Developer tier</small><p>{plugin.tier}</p></div>
                            <div>
                                <small>Safety and access</small>
                                <p>{plugin.kind === 'Connector' && hostName ? `Can send data to ${hostName}` : 'Only adds instructions for ieCodez'}</p>
                            </div>
                            {plugin.kind === 'Connector' && (
                                <div><small>Authorization</small><p>{plugin.authRequired ? 'Sign-in required' : 'Open (no sign-in required)'}</p></div>
                            )}
                            <div>
                                <small>Source</small>
                                {(() => {
                                    const effectiveRepo = resolvePluginGitHubRepo(plugin);
                                    const sourceUrl = effectiveRepo
                                        ? `https://github.com/${effectiveRepo}`
                                        : (plugin.homepage || plugin.mcpUrl || 'https://github.com/anthropics/claude-plugins-official');
                                    let sourceLabel = effectiveRepo ? `github.com/${effectiveRepo}` : sourceUrl;
                                    if (!effectiveRepo) {
                                        try { sourceLabel = new URL(sourceUrl).host + (new URL(sourceUrl).pathname !== '/' ? new URL(sourceUrl).pathname : ''); } catch { /* keep */ }
                                    }
                                    return (
                                        <p>
                                            <a className="plugin-source-link" href={sourceUrl} target="_blank" rel="noopener noreferrer">
                                                {sourceLabel}
                                            </a>
                                        </p>
                                    );
                                })()}
                            </div>
                            {plugin.category && (
                                <div><small>Category</small><span className="plugin-category-tag">{plugin.category}</span></div>
                            )}
                        </aside>
                    </div>
                </section>
            </div>
        );
    }

    // 3. Dedicated "Your plugins" sub-page (matches Screenshots 6 & 7)
    if (sectionView === 'yours') {
        const needsAttention = installedList.filter(p => p.kind === 'Connector' && (connectorStates[p.id]?.status !== 'connected'));
        const activeList = installedList.filter(p => p.kind !== 'Connector' || connectorStates[p.id]?.status === 'connected');
        const renderYourRow = (plugin) => {
            const isConn = plugin.kind === 'Connector';
            const st = connectorStates[plugin.id] || {};
            const isConnected = !isConn || st.status === 'connected';
            return (
                <div key={plugin.id} className="your-plugin-row" onClick={() => { setSelectedPlugin(plugin); setDetailTab('overview'); }}>
                    <div className="plugin-icon-badge"><PluginLogo plugin={plugin} /></div>
                    <div className="plugin-card-body">
                        <div className="plugin-card-title">
                            <strong>{plugin.name}</strong>
                            {plugin.tier === 'Verified' && <BadgeCheck size={15} className="plugin-verified" />}
                            {isConn && !isConnected && <span className="connector-status-pill is-disconnected">Not connected</span>}
                        </div>
                        <span className="plugin-card-meta">{plugin.kind} · {plugin.author}</span>
                    </div>
                    <div className="your-plugin-actions" onClick={e => e.stopPropagation()}>
                        {isConn && !isConnected && (
                            <button type="button" className="secondary-button" disabled={authBusyId === plugin.id} onClick={(e) => handleConnectClick(plugin, e)}>
                                {authBusyId === plugin.id ? 'Connecting…' : 'Connect'}
                            </button>
                        )}
                        <Menu label={`Options for ${plugin.name}`} align="right" trigger={<MoreHorizontal size={17} />}>
                            {isConn && isConnected && <button role="menuitem" onClick={() => refreshTools(plugin)}><RefreshCw size={15} />Refresh tools list</button>}
                            {isConn && isConnected && <button role="menuitem" onClick={() => setConfirmDisconnect(plugin)}><Unplug size={15} />Disconnect</button>}
                            <button role="menuitem" className="danger-text" onClick={() => setConfirmRemove(plugin)}><Trash2 size={15} />Remove</button>
                        </Menu>
                    </div>
                </div>
            );
        };

        return (
            <div className={compact ? 'plugins-scroller is-compact' : 'library-scroller'}>
                <section className="plugins-page">
                    <button type="button" className="text-button plugins-back-link" onClick={() => setSectionView('directory')}>
                        <ArrowLeft size={15} />Plugins
                    </button>
                    <header className="plugins-header">
                        <h1>Your plugins</h1>
                    </header>
                    {needsAttention.length > 0 && (
                        <div className="plugins-section">
                            <div className="plugins-section-head"><h2>Needs attention</h2></div>
                            <div className="your-plugins-list">{needsAttention.map(renderYourRow)}</div>
                        </div>
                    )}
                    <div className="plugins-section">
                        <div className="plugins-section-head"><h2>Active</h2></div>
                        {activeList.length > 0 ? (
                            <div className="your-plugins-list">{activeList.map(renderYourRow)}</div>
                        ) : (
                            <p className="plugins-subtext">No active plugins yet.</p>
                        )}
                    </div>
                    {includedList.length > 0 && (
                        <div className="plugins-section">
                            <button type="button" className="included-accordion-toggle" aria-expanded={includedExpanded} onClick={() => setIncludedExpanded(e => !e)}>
                                {includedExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                                <span>{includedExpanded ? 'Included' : `Included: ${includedList.slice(0, 3).map(p => p.name).join(', ')}${includedList.length > 3 ? ` and ${includedList.length - 3} more` : ''}`}</span>
                            </button>
                            {includedExpanded && (
                                <div className="your-plugins-list">{includedList.map(renderYourRow)}</div>
                            )}
                        </div>
                    )}
                </section>
            </div>
        );
    }

    // 4. Main Plugins Directory
    const renderPluginCard = (plugin) => {
        const isInstalled = installedIds.includes(plugin.id);
        return (
            <div key={plugin.id} className="plugin-card is-clickable" onClick={() => { setSelectedPlugin(plugin); setDetailTab('overview'); }}>
                <div className="plugin-icon-badge"><PluginLogo plugin={plugin} /></div>
                <div className="plugin-card-body">
                    <div className="plugin-card-title">
                        <strong>{plugin.name}</strong>
                        {plugin.tier === 'Verified' && <BadgeCheck size={15} className="plugin-verified" title="Verified" />}
                    </div>
                    <p className="plugin-card-desc">{plugin.description}</p>
                    <span className="plugin-card-meta">{plugin.kind} · {plugin.author}</span>
                </div>
                <button
                    type="button"
                    className={`icon-button plugin-install-btn ${isInstalled ? 'is-installed' : ''}`}
                    aria-label={isInstalled ? `Remove ${plugin.name}` : `Install ${plugin.name}`}
                    title={isInstalled ? 'Added (click to remove)' : 'Add'}
                    onClick={(e) => addOrInstallPlugin(plugin, e)}
                >
                    {isInstalled ? <Check size={16} /> : <Plus size={16} />}
                </button>
            </div>
        );
    };

    return (
        <div className={compact ? 'plugins-scroller is-compact' : 'library-scroller'}>
            <section className="plugins-page">
                <header className="plugins-header">
                    <h1>Plugins</h1>
                    <Menu label="Plugin directory options" align="right" trigger={<MoreHorizontal size={18} />}>
                        <button role="menuitem" onClick={() => { setMarketplaceStep('sources'); setMarketplaceModal(true); }}>
                            <Globe size={15} />Public directory
                        </button>
                    </Menu>
                </header>

                {notice && <div className="workspace-notice" role="status">{notice}<button className="icon-button" onClick={() => setNotice('')} aria-label="Dismiss">×</button></div>}

                <div className="plugins-controls">
                    <div className="plugins-search-wrap">
                        <label className="plugins-search">
                            <Search size={16} />
                            <input
                                value={query}
                                onFocus={() => setSearchDropdownOpen(true)}
                                onBlur={() => setTimeout(() => setSearchDropdownOpen(false), 160)}
                                onChange={e => { setQuery(e.target.value); setSearchDropdownOpen(true); }}
                                placeholder="Search"
                                aria-label="Search plugins"
                            />
                        </label>
                        {searchDropdownOpen && query.trim() && (searchMatches.length > 0 || matchingCategories.length > 0) && (
                            <div className="plugins-search-dropdown" role="listbox" aria-label="Plugin search suggestions">
                                {searchMatches.map(p => (
                                    <button key={p.id} type="button" role="option" className="plugins-search-opt" onMouseDown={() => { setSelectedPlugin(p); setDetailTab('overview'); setSearchDropdownOpen(false); }}>
                                        <PluginLogo plugin={p} size={18} />
                                        <span><strong>{p.name}</strong><small>{p.kind} · {p.author}</small></span>
                                    </button>
                                ))}
                                {matchingCategories.map(cat => (
                                    <button key={cat} type="button" role="option" className="plugins-search-opt" onMouseDown={() => { setCategoryFilter(cat); setQuery(''); setSearchDropdownOpen(false); }}>
                                        <Layers size={16} /><span>{cat}</span>
                                    </button>
                                ))}
                                <button type="button" role="option" className="plugins-search-opt is-footer" onMouseDown={() => setSearchDropdownOpen(false)}>
                                    <Search size={15} /><span>See all results</span>
                                </button>
                            </div>
                        )}
                    </div>
                    <div className="plugins-filter-pills" role="tablist" aria-label="Filter plugins by type">
                        {['All', 'Connectors', 'Skills'].map(tab => (
                            <button key={tab} role="tab" aria-selected={kindFilter === tab} className={kindFilter === tab ? 'is-active' : ''} onClick={() => setKindFilter(tab)}>{tab}</button>
                        ))}
                    </div>
                    <Menu label="Filter by source" align="right" trigger={<SlidersHorizontal size={15} />}>
                        <button role="menuitemradio" aria-checked={tierFilter === 'All'} onClick={() => setTierFilter('All')}>All sources{tierFilter === 'All' && <Check size={14} className="menu-check" />}</button>
                        <button role="menuitemradio" aria-checked={tierFilter === 'Verified'} onClick={() => setTierFilter('Verified')}>Verified{tierFilter === 'Verified' && <Check size={14} className="menu-check" />}</button>
                        <button role="menuitemradio" aria-checked={tierFilter === 'Community'} onClick={() => setTierFilter('Community')}>Community{tierFilter === 'Community' && <Check size={14} className="menu-check" />}</button>
                    </Menu>
                    <Menu label="Add plugin" align="right" className="plugins-add-menu" trigger={<span className="plugins-add-btn">Add <ChevronDown size={14} /></span>}>
                        <button role="menuitem" onClick={() => setUploadPage(true)}><Upload size={15} />Upload plugin</button>
                        <button role="menuitem" onClick={() => { setConnectorUrl(''); setConnectorModal({ isNew: true }); }}><Link2 size={15} />Add custom connector</button>
                        <button role="menuitem" onClick={openCreateModal}><PenLine size={15} />Create a plugin</button>
                        <button role="menuitem" onClick={() => { setMarketplaceStep('choose'); setMarketplaceModal(true); }}><Globe size={15} />Add marketplace</button>
                        <button role="menuitem" onClick={() => setManageMarketplacesModal(true)}><Layers size={15} />Manage marketplaces</button>
                    </Menu>
                </div>

                {activeMarketplaceRepo && (
                    <div className="plugins-section">
                        <div className="plugins-section-head">
                            <h2>From {activeMarketplaceRepo}</h2>
                            <button type="button" className="text-button" onClick={() => setActiveMarketplaceRepo(null)}>← Discover</button>
                        </div>
                        <div className={compact ? 'plugins-grid is-single' : 'plugins-grid'}>
                            {filtered.filter(p => p.repo === activeMarketplaceRepo).map(renderPluginCard)}
                        </div>
                    </div>
                )}

                {/* Your plugins (compact summary + Show all ->) */}
                <div className="plugins-section">
                    <div className="plugins-section-head">
                        <h2>Your plugins</h2>
                        {installedList.length > 0 && (
                            <button type="button" className="text-button" onClick={() => setSectionView('yours')}>Show all →</button>
                        )}
                    </div>
                    {installedList.length > 0 ? (
                        <div className="your-plugins-list">
                            {installedList.slice(0, 3).map(plugin => {
                                const isConn = plugin.kind === 'Connector';
                                const st = connectorStates[plugin.id] || {};
                                const isConnected = !isConn || st.status === 'connected';
                                return (
                                    <div key={plugin.id} className="your-plugin-row" onClick={() => { setSelectedPlugin(plugin); setDetailTab('overview'); }}>
                                        <div className="plugin-icon-badge"><PluginLogo plugin={plugin} /></div>
                                        <div className="plugin-card-body">
                                            <div className="plugin-card-title">
                                                <strong>{plugin.name}</strong>
                                                {plugin.tier === 'Verified' && <BadgeCheck size={15} className="plugin-verified" />}
                                                {isConn && !isConnected && (
                                                    <span className="connector-status-pill is-disconnected">Not connected</span>
                                                )}
                                            </div>
                                            <span className="plugin-card-meta">{plugin.kind} · {plugin.author}</span>
                                        </div>
                                        <div className="your-plugin-actions" onClick={e => e.stopPropagation()}>
                                            {isConn && !isConnected && (
                                                <button
                                                    type="button"
                                                    className="secondary-button"
                                                    disabled={authBusyId === plugin.id}
                                                    onClick={(e) => handleConnectClick(plugin, e)}
                                                >
                                                    {authBusyId === plugin.id ? 'Connecting…' : 'Connect'}
                                                </button>
                                            )}
                                            <Menu label={`Options for ${plugin.name}`} align="right" trigger={<MoreHorizontal size={17} />}>
                                                {isConn && isConnected && <button role="menuitem" onClick={() => refreshTools(plugin)}><RefreshCw size={15} />Refresh tools list</button>}
                                                {isConn && isConnected && <button role="menuitem" onClick={() => setConfirmDisconnect(plugin)}><Unplug size={15} />Disconnect</button>}
                                                <button role="menuitem" className="danger-text" onClick={() => setConfirmRemove(plugin)}><Trash2 size={15} />Remove</button>
                                            </Menu>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    ) : (
                        <p className="plugins-subtext">No plugins enabled yet. Click + on any plugin below or Add custom connector.</p>
                    )}
                </div>

                {/* Popular plugins */}
                {(sectionView === 'directory' || sectionView === 'popular') && popularList.length > 0 && (
                    <div className="plugins-section">
                        <div className="plugins-section-head">
                            <h2>{sectionView === 'popular' ? 'All popular plugins' : 'Popular plugins'}</h2>
                            {!isSearchingOrFiltered && popularList.length > 10 && (
                                <button type="button" className="text-button" onClick={() => setSectionView(sectionView === 'popular' ? 'directory' : 'popular')}>
                                    {sectionView === 'popular' ? '← Back' : 'Show all →'}
                                </button>
                            )}
                        </div>
                        <div className={compact ? 'plugins-grid is-single' : 'plugins-grid'}>
                            {(sectionView === 'popular' || isSearchingOrFiltered ? popularList : popularList.slice(0, 10)).map(renderPluginCard)}
                        </div>
                    </div>
                )}

                {/* Popular workflows */}
                {(sectionView === 'directory' || sectionView === 'workflows') && filtered.filter(p => p.kind === 'Skill').length > 0 && (
                    <div className="plugins-section">
                        <div className="plugins-section-head">
                            <h2>{sectionView === 'workflows' ? 'All workflows' : 'Popular workflows'}</h2>
                            {!isSearchingOrFiltered && (
                                <button type="button" className="text-button" onClick={() => setSectionView(sectionView === 'workflows' ? 'directory' : 'workflows')}>
                                    {sectionView === 'workflows' ? '← Back' : 'Show all →'}
                                </button>
                            )}
                        </div>
                        <div className={compact ? 'plugins-grid is-single' : 'plugins-grid'}>
                            {(sectionView === 'workflows' ? filtered.filter(p => p.kind === 'Skill') : filtered.filter(p => p.kind === 'Skill').slice(0, 6)).map(renderPluginCard)}
                        </div>
                    </div>
                )}

                {/* Trending / GitHub Marketplace Plugins */}
                {(sectionView === 'directory' || sectionView === 'trending') && trendingList.length > 0 && (
                    <div className="plugins-section">
                        <div className="plugins-section-head">
                            <h2>{sectionView === 'trending' ? 'All marketplace plugins' : 'Trending'}</h2>
                            {!isSearchingOrFiltered && trendingList.length > 6 && (
                                <button type="button" className="text-button" onClick={() => setSectionView(sectionView === 'trending' ? 'directory' : 'trending')}>
                                    {sectionView === 'trending' ? '← Back' : `Show all (${trendingList.length}) →`}
                                </button>
                            )}
                        </div>
                        <div className={compact ? 'plugins-grid is-single' : 'plugins-grid'}>
                            {(sectionView === 'trending' || isSearchingOrFiltered ? trendingList : trendingList.slice(0, 6)).map(renderPluginCard)}
                        </div>
                    </div>
                )}

                {/* Categories */}
                {(sectionView === 'directory' || sectionView === 'categories') && (
                    <div className="plugins-section">
                        <div className="plugins-section-head">
                            <h2>Categories{categoryFilter ? ` · ${categoryFilter}` : ''}</h2>
                            <div style={{ display: 'flex', gap: 8 }}>
                                {categoryFilter && (
                                    <button type="button" className="text-button" onClick={() => setCategoryFilter(null)}>Clear filter</button>
                                )}
                                <button type="button" className="text-button" onClick={() => setSectionView(sectionView === 'categories' ? 'directory' : 'categories')}>
                                    {sectionView === 'categories' ? '← Back' : 'Show all →'}
                                </button>
                            </div>
                        </div>
                        <div className="plugins-categories-grid">
                            {PLUGIN_CATEGORIES.map(cat => (
                                <button
                                    key={cat}
                                    type="button"
                                    className={`plugin-category-pill ${categoryFilter === cat ? 'is-active' : ''}`}
                                    onClick={() => setCategoryFilter(prev => prev === cat ? null : cat)}
                                >
                                    {cat}
                                </button>
                            ))}
                        </div>
                    </div>
                )}
            </section>

            {/* Connect / Authorization fallback modal */}
            <Dialog open={!!authModalPlugin} onClose={() => setAuthModalPlugin(null)} title={`Connect ${authModalPlugin?.name || ''}`} className="small-dialog">
                <form className="dialog-content" onSubmit={submitBearerAuth}>
                    <p className="plugins-subtext">
                        <strong>{authModalPlugin?.name}</strong> requires authentication before it can access your account ({authModalPlugin?.mcpUrl}). Paste an OAuth access token or API key to authorize this connector:
                    </p>
                    <label className="field-label" htmlFor="auth-token">Access token / API key</label>
                    <input id="auth-token" type="password" autoFocus value={authTokenInput} onChange={e => setAuthTokenInput(e.target.value)} placeholder="Bearer token or personal access token" required />
                    <div className="dialog-actions">
                        <button type="button" className="secondary-button" onClick={() => setAuthModalPlugin(null)}>Cancel</button>
                        <button type="submit" className="primary-button">Authorize &amp; Connect</button>
                    </div>
                </form>
            </Dialog>

            {/* Disconnect confirmation modal (Screenshot 7) */}
            <Dialog open={!!confirmDisconnect} onClose={() => setConfirmDisconnect(null)} title={`Disconnect ${confirmDisconnect?.name || ''}?`} className="small-dialog">
                <div className="dialog-content">
                    <p className="plugins-subtext">You can still continue previous chats that reference {confirmDisconnect?.name} content. However, ieCodez won’t be able to access new content or perform new tasks.</p>
                    <div className="dialog-actions">
                        <button type="button" className="secondary-button" onClick={() => setConfirmDisconnect(null)}>Cancel</button>
                        <button type="button" className="primary-button" onClick={() => executeDisconnect(confirmDisconnect)}>Disconnect</button>
                    </div>
                </div>
            </Dialog>

            {/* Remove confirmation modal (Screenshot 6) */}
            <Dialog open={!!confirmRemove} onClose={() => setConfirmRemove(null)} title={`Remove ${confirmRemove?.name || ''}?`} className="small-dialog">
                <div className="dialog-content">
                    <p className="plugins-subtext">ieCodez will stop using it. You can add it back later.</p>
                    <div className="dialog-actions">
                        <button type="button" className="secondary-button" onClick={() => setConfirmRemove(null)}>Cancel</button>
                        <button type="button" className="primary-button" onClick={() => executeRemove(confirmRemove)}>Remove</button>
                    </div>
                </div>
            </Dialog>

            {/* Add custom connector modal */}
            <Dialog open={!!connectorModal} onClose={() => setConnectorModal(null)} title="Add custom connector" className="small-dialog">
                <form className="dialog-content" onSubmit={submitConnector}>
                    <p className="plugins-subtext">Connect to a tool that isn’t in the directory, like your company’s own software or a server you’re building.</p>
                    <div className="connector-url-row">
                        <label className="field-label" htmlFor="conn-url">Server URL</label>
                        <input id="conn-url" type="url" autoFocus value={connectorUrl} onChange={e => setConnectorUrl(e.target.value)} placeholder="https://mcp.example.com/mcp" required />
                    </div>
                    <div className="plugins-warning-box">
                        <AlertTriangle size={16} />
                        <span>Custom connectors are unverified and their security cannot be guaranteed. Only use connectors from developers you trust.</span>
                    </div>
                    <div className="dialog-actions">
                        <button type="button" className="secondary-button" onClick={() => setConnectorModal(null)}>Cancel</button>
                        <button type="submit" className="primary-button">Continue</button>
                    </div>
                </form>
            </Dialog>

            {/* Create a plugin IDE modal */}
            <Dialog open={createModal} onClose={() => setCreateModal(false)} title="Create a plugin" className="create-plugin-dialog">
                <form className="create-plugin-body" onSubmit={submitCreatePlugin}>
                    <div className="create-plugin-top">
                        <div className="create-plugin-field">
                            <label className="field-label" htmlFor="plug-name">Plugin name</label>
                            <input id="plug-name" autoFocus value={newName} onChange={e => setNewName(e.target.value)} placeholder="deal-desk-helper" />
                        </div>
                        <div className="create-plugin-field">
                            <label className="field-label" htmlFor="plug-desc">Description</label>
                            <input id="plug-desc" value={newDesc} onChange={e => setNewDesc(e.target.value)} placeholder="What this plugin helps with" />
                        </div>
                    </div>

                    <div className="create-plugin-ide">
                        <div className="create-plugin-tree">
                            <div className="tree-item"><Folder size={14} /><span>skills</span></div>
                            <div className="tree-item is-indent-1"><Folder size={14} /><span>skill</span></div>
                            {pluginFiles.map(f => (
                                <button key={f.path} type="button" className={`tree-file ${f.path === activeFilePath ? 'is-active' : ''}`} onClick={() => setActiveFilePath(f.path)}>
                                    <FileText size={13} /><span>{f.name}</span>
                                </button>
                            ))}
                            <button type="button" className="tree-add-file" onClick={addPluginFile}>
                                <Plus size={14} /><span>Add file</span>
                            </button>
                        </div>

                        <div className="create-plugin-editor">
                            <div className="create-plugin-editor-bar">
                                <span>{activePluginFile?.path}</span>
                                <div className="create-plugin-editor-actions">
                                    <button type="button" className="icon-button" title={previewSkill ? 'Edit code' : 'Preview'} onClick={() => setPreviewSkill(p => !p)}>
                                        {previewSkill ? <Code2 size={15} /> : <Eye size={15} />}
                                    </button>
                                </div>
                            </div>
                            {previewSkill ? (
                                <pre className="create-plugin-preview">{activePluginFile?.content}</pre>
                            ) : (
                                <textarea
                                    className="create-plugin-textarea"
                                    value={activePluginFile?.content || ''}
                                    onChange={e => {
                                        const val = e.target.value;
                                        setPluginFiles(prev => prev.map(f => f.path === activeFilePath ? { ...f, content: val } : f));
                                    }}
                                    spellCheck="false"
                                />
                            )}
                        </div>
                    </div>

                    <div className="dialog-actions">
                        <button type="button" className="secondary-button" onClick={() => setCreateModal(false)}>Cancel</button>
                        <button type="submit" className="primary-button">Save version</button>
                    </div>
                </form>
            </Dialog>

            {/* Add marketplace modal */}
            <Dialog open={marketplaceModal} onClose={() => setMarketplaceModal(false)} title="Add marketplace" className="small-dialog">
                {marketplaceStep === 'choose' && (
                    <div className="dialog-content">
                        <button type="button" className="marketplace-option-card" onClick={() => setMarketplaceStep('sources')}>
                            <Layers size={18} />
                            <span>
                                <strong>Browse public &amp; Anthropic sources</strong>
                                <small>Curated marketplaces of plugins from Anthropic, MCP Registry, and partners</small>
                            </span>
                        </button>
                        <button type="button" className="marketplace-option-card" onClick={() => setMarketplaceStep('repo')}>
                            <GitBranch size={18} />
                            <span>
                                <strong>Add from a repository</strong>
                                <small>Sync a plugin marketplace from a GitHub repository or Git URL</small>
                            </span>
                        </button>
                        <div className="dialog-actions">
                            <button type="button" className="secondary-button" onClick={() => setMarketplaceModal(false)}>Cancel</button>
                        </div>
                    </div>
                )}

                {marketplaceStep === 'sources' && (
                    <div className="dialog-content">
                        <div className="marketplace-links">
                            {PUBLIC_MARKETPLACES.map(m => (
                                <a key={m.name} href={m.url} target="_blank" rel="noopener noreferrer" className="marketplace-link-row">
                                    <span><strong>{m.name}</strong><small>{m.description}</small></span>
                                    <ExternalLink size={15} />
                                </a>
                            ))}
                        </div>
                        <div className="dialog-actions">
                            <button type="button" className="secondary-button" onClick={() => setMarketplaceStep('choose')}>Back</button>
                            <button type="button" className="primary-button" onClick={() => setMarketplaceModal(false)}>Done</button>
                        </div>
                    </div>
                )}

                {marketplaceStep === 'repo' && (() => {
                    const previewNorm = normalizeGitRepoInput(repoInput);
                    return (
                        <form className="dialog-content" onSubmit={handleSyncRepo}>
                            <div className="plugins-info-box">
                                <Info size={16} />
                                <span>Only add marketplaces you trust, because third-party owners can change their plugins later.</span>
                            </div>
                            <label className="field-label" htmlFor="mkt-select">URL</label>
                            <select id="mkt-select" value="" onChange={e => { if (e.target.value) setRepoInput(e.target.value); }}>
                                <option value="">Select a repository</option>
                                <option value="anthropics/claude-plugins-official">anthropics/claude-plugins-official</option>
                                <option value="anthropics/knowledge-work-plugins">anthropics/knowledge-work-plugins</option>
                                <option value="obra/superpowers">obra/superpowers</option>
                            </select>
                            <input id="mkt-repo" autoFocus value={repoInput} onChange={e => setRepoInput(e.target.value)} placeholder="Search GitHub or paste a repository URL (HTTPS or git@github.com:...)" required />
                            <p className="plugins-subtext">A GitHub <code>owner/repo</code>, HTTPS URL, or SSH Git URL.</p>
                            {previewNorm && (
                                <div className="marketplace-preview-box">
                                    <span>Will add <code>{previewNorm.httpsUrl}</code></span>
                                    <label className="marketplace-autosync-row">
                                        <input type="checkbox" checked={autoSyncInput} onChange={e => setAutoSyncInput(e.target.checked)} />
                                        <span><strong>Sync automatically</strong> — Keep plugins up to date when the repository changes on GitHub.</span>
                                    </label>
                                </div>
                            )}
                            <div className="dialog-actions">
                                <button type="button" className="secondary-button" onClick={() => setMarketplaceStep('choose')}>Cancel</button>
                                <button type="submit" className="primary-button" disabled={syncingRepo || !previewNorm}>{syncingRepo ? 'Syncing…' : 'Sync'}</button>
                            </div>
                        </form>
                    );
                })()}
            </Dialog>

            {/* Manage marketplaces modal */}
            <Dialog open={manageMarketplacesModal} onClose={() => setManageMarketplacesModal(false)} title="Manage marketplaces" className="small-dialog">
                <div className="dialog-content">
                    <p className="plugins-subtext">Marketplaces you’ve added. Removing one also uninstalls its plugins.</p>
                    {marketplaces.length === 0 ? (
                        <p className="settings-hint">No custom marketplaces added yet. Use Add → Add marketplace → Add from a repository.</p>
                    ) : (
                        <div className="your-plugins-list">
                            {marketplaces.map(mkt => (
                                <div key={mkt.ownerRepo} className="your-plugin-row" onClick={() => { setActiveMarketplaceRepo(mkt.ownerRepo); setManageMarketplacesModal(false); }}>
                                    <div className="plugin-card-body">
                                        <div className="plugin-card-title">
                                            <strong>{mkt.name}</strong>
                                            <span className="connector-status-pill is-connected">Synced</span>
                                        </div>
                                        <span className="plugin-card-meta">{mkt.sourceUrl}{mkt.lastSyncedSha ? ` · Synced commit: ${mkt.lastSyncedSha}` : ''}</span>
                                    </div>
                                    <div className="your-plugin-actions" onClick={e => e.stopPropagation()}>
                                        <Menu label={`More actions for ${mkt.name}`} align="right" trigger={<MoreHorizontal size={17} />}>
                                            <button role="menuitem" onClick={() => refreshMarketplace(mkt)}><RefreshCw size={15} />Check for updates</button>
                                            <button role="menuitemcheckbox" aria-checked={Boolean(mkt.autoSync)} onClick={() => {
                                                const next = marketplaces.map(m => m.ownerRepo === mkt.ownerRepo ? { ...m, autoSync: !m.autoSync } : m);
                                                setMarketplaces(next);
                                                saveMarketplaces(next);
                                            }}><Check size={15} style={{ opacity: mkt.autoSync ? 1 : 0.2 }} />Sync automatically</button>
                                            <button role="menuitem" className="danger-text" onClick={() => removeMarketplace(mkt)}><Trash2 size={15} />Remove</button>
                                        </Menu>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                    <div className="dialog-actions">
                        <button type="button" className="primary-button" onClick={() => setManageMarketplacesModal(false)}>Done</button>
                    </div>
                </div>
            </Dialog>

            {/* Tools for <Connector> modal */}
            <Dialog open={!!toolsModalPlugin} onClose={() => setToolsModalPlugin(null)} title={toolsModalPlugin ? `Tools for ${toolsModalPlugin.name}` : 'Tools'} className="small-dialog">
                {toolsModalPlugin && (() => {
                    const st = connectorStates[toolsModalPlugin.id] || {};
                    const allTools = Array.isArray(st.tools) ? st.tools : [];
                    const q = toolsModalSearch.trim().toLowerCase();
                    const filtered = q ? allTools.filter(t => `${t.name} ${t.description || ''}`.toLowerCase().includes(q)) : allTools;
                    const isConn = st.status === 'connected';
                    const groups = isConn
                        ? [
                            { label: 'Interactive tools', items: filtered.filter(t => classifyConnectorTool(t.name) === 'interactive') },
                            { label: 'Read-only tools', items: filtered.filter(t => classifyConnectorTool(t.name) === 'read') },
                            { label: 'Write/delete tools', items: filtered.filter(t => classifyConnectorTool(t.name) === 'write') },
                        ].filter(g => g.items.length > 0)
                        : [{ label: `Tools (${filtered.length})`, items: filtered }];
                    return (
                        <div className="dialog-content">
                            <input
                                type="search"
                                value={toolsModalSearch}
                                onChange={e => setToolsModalSearch(e.target.value)}
                                placeholder="Search tools"
                                autoFocus
                            />
                            <div className="tools-modal-groups">
                                {groups.length === 0 ? (
                                    <p className="plugins-subtext">No tools match “{toolsModalSearch}”.</p>
                                ) : groups.map(g => (
                                    <div key={g.label} className="tools-modal-group">
                                        <h4>{g.label} ({g.items.length})</h4>
                                        <div className="tools-modal-items">
                                            {g.items.map(t => (
                                                <div key={t.name} className="tools-modal-item">
                                                    <code>{t.name}</code>
                                                    {t.description && <p>{t.description}</p>}
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                ))}
                            </div>
                            <div className="dialog-actions" style={{ justifyContent: 'space-between' }}>
                                {installedIds.includes(toolsModalPlugin.id) ? (
                                    <button type="button" className="text-button" onClick={() => { setSelectedPlugin(toolsModalPlugin); setDetailTab('permissions'); setToolsModalPlugin(null); }}>
                                        Manage permissions
                                    </button>
                                ) : <span />}
                                <button type="button" className="primary-button" onClick={() => setToolsModalPlugin(null)}>Done</button>
                            </div>
                        </div>
                    );
                })()}
            </Dialog>
        </div>
    );
}
