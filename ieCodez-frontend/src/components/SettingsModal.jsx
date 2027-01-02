import { useEffect, useRef, useState } from 'react';
import { User, Palette, SlidersHorizontal, Cable, Database, Info, RefreshCw, Download, Upload, Trash2, Eye, EyeOff, Check, Plug, Plus, Cpu } from 'lucide-react';
import { useChat } from '../context/ChatContext';
import { useTheme } from '../context/ThemeContext';
import { Dialog } from './Dialog';
import { downloadText } from '../lib/chat-ui';
import { PROVIDERS, providerInfo, providerName, keyProviders } from '../lib/llm/providers';
import { loadMcpServers, saveMcpServers, McpClient } from '../lib/mcp';
import { BRIDGE_HTTP } from '../lib/plugins';

const tabs = [
    { id: 'general', label: 'General', icon: User },
    { id: 'appearance', label: 'Appearance', icon: Palette },
    { id: 'personalization', label: 'Personalization', icon: SlidersHorizontal },
    { id: 'connections', label: 'Connections', icon: Cable },
    { id: 'mcp', label: 'Plugins', icon: Plug },
    { id: 'engines', label: 'Engines', icon: Cpu },
    { id: 'data', label: 'Data controls', icon: Database },
    { id: 'about', label: 'About', icon: Info }
];

const ENGINE_CATEGORIES = ['All', 'Video & Audio', '3D & Games', 'Reverse Engineering', 'Runtime & Web'];
const keyUrl = provider => provider === 'tavily' ? 'https://app.tavily.com' : providerInfo(provider)?.keyUrl;

export function SettingsModal({ isOpen, onClose, onExample, onDataChange, onNavigate }) {
    const { apiKeys, updateApiKey, serverIecloudbaseConfigured, customBaseUrl, setCustomBaseUrl, selectedProvider, selectedModel, updateProvider, updateModel, availableModels, isLoadingModels, refreshModels, userName, setUserName, customSystemPrompt, setCustomSystemPrompt, chats, importChats, deleteAllChats } = useChat();
    const { theme, setTheme } = useTheme();
    const [tab, setTab] = useState('general');
    const [name, setName] = useState('');
    const [prompt, setPrompt] = useState('');
    const [keys, setKeys] = useState({});
    const [baseUrl, setBaseUrl] = useState('');
    const [visibleKey, setVisibleKey] = useState(null);
    const [notice, setNotice] = useState('');
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [servers, setServers] = useState([]);
    const [mcpName, setMcpName] = useState('');
    const [mcpUrl, setMcpUrl] = useState('');
    const [mcpStatus, setMcpStatus] = useState({});
    const [enginesState, setEnginesState] = useState({ loading: false, engines: [], readyCount: 0, totalCount: 12, enginesDir: '/data/engines' });
    const [engineCat, setEngineCat] = useState('All');
    const [installingEngineId, setInstallingEngineId] = useState(null);
    const [customEngineName, setCustomEngineName] = useState('');
    const [customEngineCmd, setCustomEngineCmd] = useState('');
    const [customEngineMethod, setCustomEngineMethod] = useState('auto');
    const [customEngineCat, setCustomEngineCat] = useState('Video & Audio');
    const [customEnginePkg, setCustomEnginePkg] = useState('');
    const importRef = useRef(null);

    const scanEngines = async () => {
        setEnginesState(prev => ({ ...prev, loading: true }));
        try {
            const res = await fetch(`${BRIDGE_HTTP}/api/engines`);
            const data = await res.json();
            if (data?.ok) {
                setEnginesState({
                    loading: false,
                    engines: data.engines || [],
                    readyCount: data.readyCount || 0,
                    totalCount: data.totalCount || 12,
                    enginesDir: data.enginesDir || '/data/engines',
                });
            } else {
                setEnginesState(prev => ({ ...prev, loading: false }));
            }
        } catch {
            setEnginesState(prev => ({ ...prev, loading: false }));
        }
    };

    const installEngine = async (payload) => {
        const key = payload.id || payload.name || 'custom';
        setInstallingEngineId(key);
        setNotice('');
        try {
            const res = await fetch(`${BRIDGE_HTTP}/api/engines/install`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            const data = await res.json();
            if (data?.ok) {
                setNotice(`Installed ${payload.name || payload.command}.`);
                await scanEngines();
            } else {
                setNotice(data?.error || `Failed to install ${payload.name || payload.command}.`);
            }
        } catch (err) {
            setNotice(err?.message || 'Failed to reach bridge for engine install.');
        } finally {
            setInstallingEngineId(null);
        }
    };

    useEffect(() => {
        if (isOpen) { setName(userName); setPrompt(customSystemPrompt); setKeys(apiKeys); setBaseUrl(customBaseUrl); setNotice(''); setVisibleKey(null); setServers(loadMcpServers()); setMcpStatus({}); setMcpName(''); setMcpUrl(''); scanEngines(); }
    }, [isOpen]);
    const persistServers = next => {
        setServers(next);
        try { saveMcpServers(next); } catch { setNotice('Browser storage is unavailable or full. Plugins could not be saved.'); }
    };
    const addServer = () => {
        const name = mcpName.trim();
        const url = mcpUrl.trim();
        if (!name) { setNotice('Give the plugin a name.'); return; }
        if (!/^https?:\/\//i.test(url)) { setNotice('The plugin URL must start with http:// or https://.'); return; }
        persistServers([...servers, { id: `mcp-${Date.now()}`, name: name.slice(0, 40), url, enabled: true }]);
        setMcpName(''); setMcpUrl(''); setNotice('');
    };
    const testServer = async server => {
        setMcpStatus(previous => ({ ...previous, [server.id]: { state: 'testing', message: 'Testing…' } }));
        try {
            const client = new McpClient(server.url, { headers: server.headers || {} });
            const signal = AbortSignal.timeout(15000);
            await client.connect(signal);
            const tools = await client.listTools(signal);
            setMcpStatus(previous => ({ ...previous, [server.id]: { state: 'ok', message: `Connected · ${tools.length} tool${tools.length === 1 ? '' : 's'}${tools.length ? `: ${tools.map(tool => tool.name).join(', ')}` : ''}` } }));
        } catch (error) {
            setMcpStatus(previous => ({ ...previous, [server.id]: { state: 'error', message: error.name === 'TimeoutError' ? 'Timed out after 15 s. Is the server running and reachable from this browser?' : error.message } }));
        }
    };
    const handleRefreshModels = () => {
        const draftKey = (keys[selectedProvider] || '').trim();
        if (draftKey && draftKey !== apiKeys[selectedProvider]) {
            updateApiKey(selectedProvider, draftKey);
            return;
        }
        if (selectedProvider === 'custom') {
            const url = baseUrl.trim();
            if (url && url !== customBaseUrl) {
                setCustomBaseUrl(url);
                return;
            }
        }
        refreshModels();
    };
    const save = () => {
        try {
            const url = baseUrl.trim();
            if (url && !/^https?:\/\//i.test(url)) { setNotice('The custom base URL must start with http:// or https://.'); return; }
            setUserName(name.trim().slice(0, 80));
            setCustomSystemPrompt(prompt);
            if (url !== customBaseUrl) setCustomBaseUrl(url);
            Object.entries(keys).forEach(([provider, key]) => { if (key !== apiKeys[provider]) updateApiKey(provider, key.trim()); });
            setNotice('Changes saved in this browser.');
        } catch { setNotice('Browser storage is unavailable or full. These changes could not be saved.'); }
    };
    const importFile = async event => {
        const file = event.target.files?.[0];
        if (!file) return;
        try {
            if (file.size > 10 * 1024 * 1024) throw new Error('Choose a chat export under 10 MB.');
            const imported = JSON.parse(await file.text());
            onDataChange?.();
            importChats(imported);
            setNotice('Conversations imported. Existing chats were kept.');
        } catch (error) { setNotice(error instanceof SyntaxError ? 'This file is not valid JSON.' : error.message); }
        event.target.value = '';
    };
    return <>
        <Dialog open={isOpen} onClose={onClose} title="Settings" className="settings-dialog">
            <div className="settings-layout"><nav className="settings-nav" aria-label="Settings sections">{tabs.map(item => <button key={item.id} className={tab === item.id ? 'is-active' : ''} aria-current={tab === item.id ? 'page' : undefined} onClick={() => { if (item.id === 'mcp' && onNavigate) { onClose(); onNavigate('plugins'); return; } setTab(item.id); setNotice(''); }}><item.icon size={17} />{item.label}</button>)}</nav>
                <div className="settings-content"><h3>{tabs.find(item => item.id === tab).label}</h3>
                    {tab === 'general' && <>
                        <div className="settings-field"><label htmlFor="profile-name">What should ieCodez call you?</label><input id="profile-name" value={name} onChange={event => setName(event.target.value)} maxLength={80} placeholder="Your name" /><p>This name is used in your greeting and custom conversations.</p></div>
                        <div className="settings-row"><div><strong>Workspace</strong><p>Frontend-only. Your conversations are saved locally in this browser.</p></div><span className="neutral-badge">Local</span></div>
                        <div className="settings-row"><div><strong>Try the interface</strong><p>A labelled example with markdown, code, and realistic message layouts. No generated response.</p></div><button className="secondary-button" onClick={() => { onExample?.(); onClose(); }}>View example</button></div>
                    </>}
                    {tab === 'appearance' && <>
                        <div className="settings-field"><label>Color theme</label><p>Choose how ieCodez looks on your device.</p><div className="theme-options">{['light', 'dark', 'system'].map(mode => <button className={`theme-option ${theme === mode ? 'is-selected' : ''}`} key={mode} aria-pressed={theme === mode} onClick={() => setTheme(mode)}><span className={`theme-preview preview-${mode}`}><i /><i /><i /></span><span>{mode.charAt(0).toUpperCase() + mode.slice(1)}{theme === mode && <Check size={14} />}</span></button>)}</div></div>
                        <p className="settings-hint">Animations respect your device’s reduced-motion preference.</p>
                    </>}
                    {tab === 'personalization' && <div className="settings-field"><label htmlFor="custom-instructions">Custom instructions</label><p>Tell your chosen model about the tone, format, or context you prefer.</p><textarea id="custom-instructions" rows={8} value={prompt} onChange={event => setPrompt(event.target.value)} placeholder="For example: keep explanations concise and include practical examples." /><button className="text-button" onClick={() => setPrompt('')}>Reset instructions</button></div>}
                    {tab === 'connections' && <>
                        <div className="settings-field"><label htmlFor="provider">Model provider</label><select id="provider" value={selectedProvider} onChange={event => updateProvider(event.target.value)}>{PROVIDERS.map(provider => <option key={provider.id} value={provider.id}>{provider.name}</option>)}</select></div>
                        {selectedProvider === 'custom' && <div className="settings-field"><label htmlFor="custom-base-url">Base URL</label><input id="custom-base-url" type="url" value={baseUrl} onChange={event => setBaseUrl(event.target.value)} placeholder="https://your-server.example/v1" spellCheck="false" /><p>Any server that implements the OpenAI <code>/chat/completions</code> and <code>/models</code> endpoints and allows browser (CORS) requests.</p></div>}
                        <div className="settings-field"><div className="field-heading"><label htmlFor="settings-model">Model</label><button className="text-button" onClick={handleRefreshModels} disabled={isLoadingModels}><RefreshCw size={14} className={isLoadingModels ? 'animate-spin' : ''} />{isLoadingModels ? 'Refreshing…' : 'Refresh models'}</button></div>
                            {availableModels[selectedProvider]?.length ? <select id="settings-model" value={selectedModel} onChange={event => updateModel(event.target.value)}><option value="" disabled>Select a model</option>{availableModels[selectedProvider].map(model => <option value={model.id} key={model.id}>{model.name}</option>)}</select> : <input id="settings-model" value={selectedModel} onChange={event => updateModel(event.target.value)} placeholder="Enter a model ID" />}
                            <p>Choose an available model, or enter an ID supported by your provider.</p></div>
                        <div className="settings-warning">API keys are stored in this browser. Requests go directly to your selected provider; use credentials appropriate for client-side access. Local providers need to be running with browser access enabled.</div>
                        {[...(keyProviders.includes(selectedProvider) ? [selectedProvider] : []), 'tavily'].map(provider => {
                            if (provider === 'iecloudbase' && serverIecloudbaseConfigured) {
                                return (
                                    <div className="settings-row" key={provider}>
                                        <div>
                                            <strong>ieCloudbase API key</strong>
                                            <p>Adopted from server deployment environment (.env).</p>
                                        </div>
                                        <span className="connector-status-pill is-connected">Configured on server</span>
                                    </div>
                                );
                            }
                            return (
                                <div className="settings-field" key={provider}><div className="field-heading"><label htmlFor={`key-${provider}`}>{provider === 'tavily' ? 'Tavily (web search)' : providerName(provider)} API key{provider === 'custom' && ' (optional)'}</label>{keyUrl(provider) && <a className="text-button" href={keyUrl(provider)} target="_blank" rel="noopener noreferrer">Get a key</a>}</div><div className="key-field"><input id={`key-${provider}`} type={visibleKey === provider ? 'text' : 'password'} value={keys[provider] || ''} onChange={event => setKeys(previous => ({ ...previous, [provider]: event.target.value }))} autoComplete="off" spellCheck="false" placeholder="Not configured" /><button className="icon-button" aria-label={`${visibleKey === provider ? 'Hide' : 'Show'} ${provider} key`} onClick={() => setVisibleKey(visibleKey === provider ? null : provider)}>{visibleKey === provider ? <EyeOff size={16} /> : <Eye size={16} />}</button></div></div>
                            );
                        })}
                        <p className="settings-hint">Configured: {keyProviders.filter(provider => apiKeys[provider] || (provider === 'iecloudbase' && serverIecloudbaseConfigured)).map(providerName).join(', ') || 'none yet'}. Switch providers above to add more keys; each key is saved separately.</p>
                    </>}
                    {tab === 'mcp' && <>
                        <div className="settings-field"><label>Connected plugins</label><p>Tools from these plugins are offered to your model during chat and Cowork. A browser can only reach plugin endpoints that speak Streamable HTTP (or SSE) and allow cross-origin requests; local stdio plugins need an HTTP bridge or a hosted endpoint.</p>
                            {servers.length ? servers.map(server => <div className="settings-row" key={server.id}>
                                <div><strong>{server.name}{server.enabled === false && <span className="neutral-badge">Disabled</span>}</strong><p className="mcp-url">{server.url}</p>{mcpStatus[server.id] && <p className={mcpStatus[server.id].state === 'error' ? 'danger-text' : 'settings-hint'} role="status">{mcpStatus[server.id].message}</p>}</div>
                                <div className="mcp-server-actions">
                                    <button className="text-button" onClick={() => testServer(server)} disabled={mcpStatus[server.id]?.state === 'testing'}>{mcpStatus[server.id]?.state === 'testing' ? 'Testing…' : 'Test'}</button>
                                    <button className="text-button" aria-pressed={server.enabled !== false} onClick={() => persistServers(servers.map(item => item.id === server.id ? { ...item, enabled: item.enabled === false } : item))}>{server.enabled !== false ? 'Disable' : 'Enable'}</button>
                                    <button className="icon-button" aria-label={`Remove ${server.name}`} onClick={() => persistServers(servers.filter(item => item.id !== server.id))}><Trash2 size={16} /></button>
                                </div>
                            </div>) : <p className="settings-hint">No plugins connected yet. Add one below or browse the Plugins marketplace.</p>}
                        </div>
                        <div className="settings-field"><label htmlFor="mcp-name">Add a plugin</label><input id="mcp-name" value={mcpName} onChange={event => setMcpName(event.target.value)} maxLength={40} placeholder="Plugin name, e.g. Filesystem" /><input id="mcp-url" type="url" value={mcpUrl} onChange={event => setMcpUrl(event.target.value)} placeholder="https://your-plugin.example/mcp" spellCheck="false" aria-label="Plugin URL" /><button className="secondary-button" onClick={addServer}><Plus size={16} />Add plugin</button><p>Saved immediately in this browser. Tool calling is supported with OpenAI-compatible providers and Anthropic; other providers ignore plugin tools.</p></div>
                    </>}
                    {tab === 'engines' && (() => {
                        const visibleEngines = engineCat === 'All' ? enginesState.engines : enginesState.engines.filter(e => e.category === engineCat);
                        return (
                            <div className="engines-panel">
                                <p className="plugins-subtext">
                                    Execution engines on this host ({enginesState.readyCount}/{enginesState.totalCount} ready). 1-click installs are stored persistently in <code>{enginesState.enginesDir}</code> so they survive cloud redeploys. For MCP servers, use Settings → Plugins.
                                </p>
                                <div className="engines-toolbar">
                                    <button type="button" className="secondary-button" onClick={scanEngines} disabled={enginesState.loading}>
                                        <RefreshCw size={14} className={enginesState.loading ? 'animate-spin' : ''} />
                                        {enginesState.loading ? 'Scanning…' : 'Re-scan Engines'}
                                    </button>
                                    <div className="engines-cats">
                                        {ENGINE_CATEGORIES.map(cat => (
                                            <button key={cat} type="button" className={`engines-cat-pill ${engineCat === cat ? 'is-active' : ''}`} onClick={() => setEngineCat(cat)}>{cat}</button>
                                        ))}
                                    </div>
                                </div>
                                <div className="engines-list">
                                    {visibleEngines.map(eng => (
                                        <div key={eng.id} className="engine-card">
                                            <div className="engine-card-head">
                                                <div className="engine-card-title">
                                                    <strong>{eng.name}</strong>
                                                    <span className={`connector-status-pill ${eng.status === 'ready' ? 'is-connected' : 'is-disconnected'}`}>
                                                        {eng.status === 'ready' ? 'Ready' : 'Not installed'}
                                                    </span>
                                                </div>
                                                {eng.status !== 'ready' && (
                                                    <button
                                                        type="button"
                                                        className="secondary-button"
                                                        disabled={installingEngineId === eng.id}
                                                        onClick={() => installEngine({ id: eng.id, name: eng.name, command: eng.command, method: eng.installMethod, category: eng.category, packageOrUrl: eng.packageOrUrl })}
                                                    >
                                                        {installingEngineId === eng.id ? 'Installing…' : 'Install'}
                                                    </button>
                                                )}
                                            </div>
                                            <p className="engine-card-desc">{eng.description}</p>
                                            <code className="engine-version-line">{eng.versionText}</code>
                                        </div>
                                    ))}
                                </div>
                                <form className="engine-custom-form" onSubmit={(e) => {
                                    e.preventDefault();
                                    if (!customEngineName.trim() || !customEnginePkg.trim()) return;
                                    installEngine({
                                        name: customEngineName.trim(),
                                        command: (customEngineCmd || customEngineName).trim(),
                                        method: customEngineMethod,
                                        category: customEngineCat,
                                        packageOrUrl: customEnginePkg.trim(),
                                    });
                                }}>
                                    <div className="engine-form-grid">
                                        <div className="settings-field">
                                            <label htmlFor="eng-name">Engine Name</label>
                                            <input id="eng-name" value={customEngineName} onChange={e => setCustomEngineName(e.target.value)} placeholder="e.g. yt-dlp or Remotion CLI" required />
                                        </div>
                                        <div className="settings-field">
                                            <label htmlFor="eng-cmd">Executable Command</label>
                                            <input id="eng-cmd" value={customEngineCmd} onChange={e => setCustomEngineCmd(e.target.value)} placeholder="e.g. yt-dlp or remotion" />
                                        </div>
                                        <div className="settings-field">
                                            <label htmlFor="eng-method">Install Method</label>
                                            <select id="eng-method" value={customEngineMethod} onChange={e => setCustomEngineMethod(e.target.value)}>
                                                <option value="auto">Auto-detect (Git / URL / PyPI / npm / apt)</option>
                                                <option value="git">Git Repository (clone &amp; setup)</option>
                                                <option value="url">Direct URL (.zip / .tar / .deb / binary)</option>
                                                <option value="shell">Custom Shell Command</option>
                                                <option value="pip">pip (Python)</option>
                                                <option value="uv">uv (Python tool)</option>
                                                <option value="npm">npm</option>
                                                <option value="pnpm">pnpm</option>
                                                <option value="apt">apt (Debian/Ubuntu)</option>
                                                <option value="winget">winget (Windows)</option>
                                            </select>
                                        </div>
                                        <div className="settings-field">
                                            <label htmlFor="eng-cat">Category</label>
                                            <select id="eng-cat" value={customEngineCat} onChange={e => setCustomEngineCat(e.target.value)}>
                                                {ENGINE_CATEGORIES.filter(c => c !== 'All').map(c => <option key={c} value={c}>{c}</option>)}
                                            </select>
                                        </div>
                                    </div>
                                    <div className="settings-field">
                                        <label htmlFor="eng-pkg">Package Name, Git URL, Archive URL, or Command</label>
                                        <input id="eng-pkg" value={customEnginePkg} onChange={e => setCustomEnginePkg(e.target.value)} placeholder="e.g. git@github.com:ersinkoc/AI-Video-Factory.git, yt-dlp, or https://..." required />
                                    </div>
                                    <button type="submit" className="primary-button" disabled={!!installingEngineId}>
                                        {installingEngineId ? 'Installing…' : 'Install Engine'}
                                    </button>
                                </form>
                            </div>
                        );
                    })()}
                    {tab === 'data' && <>
                        <div className="settings-row"><div><strong>Export your conversations</strong><p>Download a local backup. API keys are not included.</p></div><button className="secondary-button" onClick={() => downloadText('open-claude-chats.json', JSON.stringify(chats, null, 2), 'application/json')}><Download size={16} />Export</button></div>
                        <div className="settings-row"><div><strong>Import conversations</strong><p>Add chats from an ieCodez JSON export without replacing existing conversations.</p></div><button className="secondary-button" onClick={() => importRef.current?.click()}><Upload size={16} />Import</button><input ref={importRef} type="file" accept=".json,application/json" className="sr-only" tabIndex={-1} aria-label="Import conversations file" onChange={importFile} /></div>
                        <div className="settings-row"><div><strong>Delete all conversations</strong><p>Permanently remove saved chats from this browser.</p></div><button className="secondary-button danger-text" onClick={() => setConfirmDelete(true)}><Trash2 size={16} />Delete all</button></div>
                    </>}
                    {tab === 'about' && <div className="about-settings"><img src="/iecodez-logo.png" alt="" style={{ borderRadius: '50%' }} /><h4>ieCodez</h4><p>AI coding &amp; chat workspace by Innovative Euforia Enterprises.</p><p>No artificial usage restrictions. Real responses require a configured provider; provider policies and charges still apply.</p></div>}
                    {notice && <p className="settings-notice" role="status">{notice}</p>}
                </div>
            </div>
            <footer className="settings-footer"><span>Saved on this device</span><button className="primary-button" onClick={save}>Save changes</button></footer>
        </Dialog>
        <Dialog open={confirmDelete} onClose={() => setConfirmDelete(false)} title="Delete all conversations?" className="small-dialog"><div className="dialog-content"><p>This cannot be undone. Export a backup first if you want to keep your conversations.</p><div className="dialog-actions"><button className="secondary-button" onClick={() => setConfirmDelete(false)}>Cancel</button><button className="danger-button" onClick={() => { onDataChange?.(); deleteAllChats(); setConfirmDelete(false); setNotice('Saved conversations deleted.'); }}>Delete all</button></div></div></Dialog>
    </>;
}
