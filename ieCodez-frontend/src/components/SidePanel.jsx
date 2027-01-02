import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
    ArrowLeft, ArrowRight, RotateCw, Plus, X, Globe, ExternalLink,
    FileText, Terminal, Plug, Search, Copy, Check, MessageSquarePlus,
    Eye, Code, Camera, Download, FolderOpen, Folder, ChevronRight, ChevronDown
} from 'lucide-react';
import { TerminalPane } from './TerminalPane';
import { PluginsView } from './PluginsView';
import { formatSkillMarkdown, BRIDGE_HTTP } from '../lib/plugins';

function normalizeTargetUrl(raw) {
    const trimmed = (raw || '').trim();
    if (!trimmed) return '';
    const localPreviewMatch = trimmed.match(/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::3001)?(\/preview\/.*)$/i);
    if (localPreviewMatch) {
        return `${BRIDGE_HTTP}${localPreviewMatch[1]}`;
    }
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    if (/^localhost(:\d+)?(\/.*)?$/i.test(trimmed) || /^127\.0\.0\.1(:\d+)?(\/.*)?$/.test(trimmed)) {
        return `http://${trimmed}`;
    }
    if (trimmed.startsWith('/preview/')) {
        return `${BRIDGE_HTTP}${trimmed}`;
    }
    if (trimmed.startsWith('preview/')) {
        return `${BRIDGE_HTTP}/${trimmed}`;
    }
    if (!trimmed.includes(' ') && (trimmed.includes('/') || /\.(html?|mp4|webm|svg)$/i.test(trimmed))) {
        return `${BRIDGE_HTTP}/preview/${trimmed.replace(/^\/+/, '')}`;
    }
    return `https://${trimmed}`;
}

function formatDisplayUrl(url) {
    if (!url) return '';
    if (url.startsWith(`${BRIDGE_HTTP}/preview/`)) {
        return `preview/${url.slice(`${BRIDGE_HTTP}/preview/`.length)}`;
    }
    return url;
}

function tabLabel(tab) {
    if (tab.kind === 'terminal') return 'powershell.exe';
    if (tab.kind === 'files') return 'Open File';
    if (tab.kind === 'plugins') return 'Plugins';
    if (tab.kind === 'skill') return 'SKILL.md';
    const url = tab.index >= 0 ? tab.history[tab.index] : '';
    if (!url) return 'Browser';
    try {
        const u = new URL(url);
        if (u.origin === BRIDGE_HTTP && u.pathname.startsWith('/preview/')) {
            const parts = u.pathname.slice('/preview/'.length).split('/').filter(Boolean);
            return parts[parts.length - 1] || 'Preview';
        }
        return u.host + (u.pathname !== '/' ? u.pathname : '');
    } catch {
        return url;
    }
}

function isVideoUrl(url) {
    return /\.(mp4|webm)(\?.*)?$/i.test(url || '');
}

function createTab(kind, url = '') {
    return {
        id: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind,
        history: url ? [url] : [],
        index: url ? 0 : -1,
        input: formatDisplayUrl(url),
        reloadKey: 0,
    };
}

export function SidePanel({ isOpen, onClose, previewRequest, skillFileRequest, onAddToChat, onAttachImageToChat }) {
    const [tabs, setTabs] = useState([]);
    const [activeTabId, setActiveTabId] = useState(null); // null = show launcher (no tab added)
    const [launcherInput, setLauncherInput] = useState('');
    const [workspaceFiles, setWorkspaceFiles] = useState([]);
    const [skillCopied, setSkillCopied] = useState(false);
    const [pickerActive, setPickerActive] = useState(false);
    const [browserView, setBrowserView] = useState('preview');
    const [codeContent, setCodeContent] = useState('');
    const [codeLoading, setCodeLoading] = useState(false);
    const [codeCopied, setCodeCopied] = useState(false);
    const [treeOpen, setTreeOpen] = useState(false);
    const [projectTree, setProjectTree] = useState(null);
    const [expandedDirs, setExpandedDirs] = useState({});
    const [browserNotice, setBrowserNotice] = useState('');
    const iframeRef = useRef(null);
    const [panelWidth, setPanelWidth] = useState(() => {
        const saved = Number(localStorage.getItem('side_panel_width'));
        return Number.isFinite(saved) && saved >= 360 && saved <= 1100 ? saved : 540;
    });
    const draggingRef = useRef(false);

    const activeTab = activeTabId ? tabs.find(t => t.id === activeTabId) || null : null;
    const currentUrl = activeTab && activeTab.index >= 0 ? activeTab.history[activeTab.index] : '';

    const fetchWorkspaceFiles = async () => {
        try {
            const res = await fetch(`${BRIDGE_HTTP}/api/preview-files`);
            if (res.ok) {
                const data = await res.json();
                setWorkspaceFiles(Array.isArray(data.files) ? data.files : []);
            }
        } catch {
            // bridge may be offline
        }
    };

    useEffect(() => {
        if (isOpen && !activeTab) {
            fetchWorkspaceFiles();
        }
    }, [isOpen, activeTab]);

    useEffect(() => {
        if (!previewRequest?.url) return;
        const resolved = normalizeTargetUrl(previewRequest.url);
        if (!resolved) return;
        const existing = tabs.find(t => t.kind === 'browser' && t.index >= 0 && t.history[t.index] === resolved);
        if (existing) {
            setActiveTabId(existing.id);
            updateTab(existing.id, t => ({ ...t, reloadKey: t.reloadKey + 1 }));
        } else {
            const next = createTab('browser', resolved);
            setTabs(prev => [...prev, next]);
            setActiveTabId(next.id);
        }
    }, [previewRequest]);

    useEffect(() => {
        if (!skillFileRequest?.skill) return;
        const skill = skillFileRequest.skill;
        const existing = tabs.find(t => t.kind === 'skill' && t.skill?.id === skill.id);
        if (existing) {
            setActiveTabId(existing.id);
        } else {
            const next = {
                ...createTab('skill'),
                skill,
                viewMode: 'preview',
            };
            setTabs(prev => [...prev, next]);
            setActiveTabId(next.id);
        }
    }, [skillFileRequest]);

    useEffect(() => {
        const onMove = (e) => {
            if (!draggingRef.current) return;
            const next = Math.min(1100, Math.max(360, window.innerWidth - e.clientX));
            setPanelWidth(next);
            localStorage.setItem('side_panel_width', String(next));
        };
        const onUp = () => {
            draggingRef.current = false;
            document.body.style.userSelect = '';
        };
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
        return () => {
            window.removeEventListener('mousemove', onMove);
            window.removeEventListener('mouseup', onUp);
        };
    }, []);

    const currentUrlForEffect = (() => {
        const t = tabs.find(x => x.id === activeTabId);
        return t?.kind === 'browser' && t.index >= 0 ? t.history[t.index] : '';
    })();
    const currentPreviewRelPath = currentUrlForEffect.startsWith(`${BRIDGE_HTTP}/preview/`)
        ? decodeURIComponent(currentUrlForEffect.slice(`${BRIDGE_HTTP}/preview/`.length))
        : '';

    useEffect(() => {
        const onMsg = (e) => {
            if (e.data?.type === 'iecodez:element-picked' && e.data.element) {
                const el = e.data.element;
                setPickerActive(false);
                const snippet = el.text ? ` ("${el.text.replace(/\s+/g, ' ').slice(0, 60)}")` : '';
                onAddToChat?.(`Update \`<${el.selector}>\`${snippet}: `);
            } else if (e.data?.type === 'iecodez:screenshot-captured' && e.data.dataUrl) {
                onAttachImageToChat?.(e.data.dataUrl);
            } else if (e.data?.type === 'iecodez:screenshot-error') {
                setBrowserNotice('Unable to capture this preview directly.');
                setTimeout(() => setBrowserNotice(''), 2500);
            }
        };
        window.addEventListener('message', onMsg);
        return () => window.removeEventListener('message', onMsg);
    }, [onAddToChat, onAttachImageToChat]);

    useEffect(() => {
        if (!isOpen || !currentPreviewRelPath || browserView !== 'code') return;
        let cancelled = false;
        setCodeLoading(true);
        fetch(`${BRIDGE_HTTP}/api/project-file?path=${encodeURIComponent(currentPreviewRelPath)}`)
            .then(r => r.json())
            .then(data => {
                if (!cancelled) setCodeContent(data.content ?? data.error ?? 'Unable to load source.');
            })
            .catch(() => { if (!cancelled) setCodeContent('Unable to connect to bridge server.'); })
            .finally(() => { if (!cancelled) setCodeLoading(false); });
        return () => { cancelled = true; };
    }, [isOpen, currentPreviewRelPath, browserView]);

    useEffect(() => {
        if (!isOpen || !currentPreviewRelPath || !treeOpen) return;
        let cancelled = false;
        fetch(`${BRIDGE_HTTP}/api/project-tree?path=${encodeURIComponent(currentPreviewRelPath)}`)
            .then(r => r.json())
            .then(data => { if (!cancelled && !data.error) setProjectTree(data); })
            .catch(() => { /* ignore */ });
        return () => { cancelled = true; };
    }, [isOpen, currentPreviewRelPath, treeOpen]);

    if (!isOpen) return null;

    const updateTab = (id, updater) => {
        setTabs(prev => prev.map(t => (t.id === id ? updater(t) : t)));
    };

    const openNewTab = (kind, rawUrl = '') => {
        const resolved = rawUrl ? normalizeTargetUrl(rawUrl) : '';
        const next = createTab(kind, resolved);
        setTabs(prev => [...prev, next]);
        setActiveTabId(next.id);
        setLauncherInput('');
    };

    const navigateTab = (rawUrl, tabId = activeTab?.id) => {
        const resolved = normalizeTargetUrl(rawUrl);
        if (!resolved || !tabId) return;
        updateTab(tabId, (t) => {
            const nextHistory = [...t.history.slice(0, t.index + 1), resolved];
            return {
                ...t,
                kind: 'browser',
                history: nextHistory,
                index: nextHistory.length - 1,
                input: formatDisplayUrl(resolved),
            };
        });
    };

    const goBack = () => {
        if (!activeTab || activeTab.index <= 0) return;
        updateTab(activeTab.id, (t) => {
            const nextIndex = t.index - 1;
            return { ...t, index: nextIndex, input: formatDisplayUrl(t.history[nextIndex]) };
        });
    };

    const goForward = () => {
        if (!activeTab || activeTab.index >= activeTab.history.length - 1) return;
        updateTab(activeTab.id, (t) => {
            const nextIndex = t.index + 1;
            return { ...t, index: nextIndex, input: formatDisplayUrl(t.history[nextIndex]) };
        });
    };

    const refresh = () => {
        if (!activeTab || !currentUrl) return;
        updateTab(activeTab.id, (t) => ({ ...t, reloadKey: t.reloadKey + 1 }));
    };

    const closeTab = (id, e) => {
        e.stopPropagation();
        setTabs(prev => {
            const idx = prev.findIndex(t => t.id === id);
            const next = prev.filter(t => t.id !== id);
            if (id === activeTabId) {
                if (next.length === 0) {
                    setActiveTabId(null);
                } else {
                    const fallback = next[Math.max(0, idx - 1)] || next[0];
                    setActiveTabId(fallback.id);
                }
            }
            return next;
        });
    };

    const tabIcon = (tab) => {
        if (tab.kind === 'terminal') return <Terminal size={13} />;
        if (tab.kind === 'files') return <FileText size={13} />;
        if (tab.kind === 'plugins') return <Plug size={13} />;
        return <Globe size={13} />;
    };

    return (
        <aside className="ag-side-panel" style={{ width: `${panelWidth}px` }} aria-label="Side Panel">
            <div
                className="side-panel-resizer"
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize side panel"
                onMouseDown={() => {
                    draggingRef.current = true;
                    document.body.style.userSelect = 'none';
                }}
            />

            {/* Top tab strip: only shows opened item tabs + "+" launcher button */}
            <div className="ag-tab-strip">
                <div className="ag-tabs" role="tablist" aria-label="Side panel tabs">
                    {tabs.map(tab => (
                        <div
                            key={tab.id}
                            role="tab"
                            aria-selected={tab.id === activeTabId}
                            tabIndex={0}
                            className={`ag-tab ${tab.id === activeTabId ? 'is-active' : ''}`}
                            onClick={() => setActiveTabId(tab.id)}
                            onKeyDown={e => { if (e.key === 'Enter') setActiveTabId(tab.id); }}
                        >
                            {tabIcon(tab)}
                            <span>{tabLabel(tab)}</span>
                            <button className="ag-tab-close" aria-label="Close tab" onClick={e => closeTab(tab.id, e)}>
                                <X size={12} />
                            </button>
                        </div>
                    ))}
                    <button
                        className={`icon-button ag-tab-add ${activeTabId === null ? 'is-selected' : ''}`}
                        aria-label="Open launcher"
                        title="New Tab"
                        onClick={() => setActiveTabId(null)}
                    >
                        <Plus size={15} />
                    </button>
                </div>
            </div>

            {/* Launcher view (shown when "+" clicked or no tab active; does NOT create a tab until an item is clicked) */}
            {!activeTab && (
                <div className="ag-launcher">
                    <div className="ag-launcher-inner">
                        <form className="ag-search-pill" onSubmit={e => { e.preventDefault(); if (launcherInput.trim()) openNewTab('browser', launcherInput); }}>
                            <Search size={16} />
                            <input
                                autoFocus
                                value={launcherInput}
                                onChange={e => setLauncherInput(e.target.value)}
                                placeholder="Search or enter a URL"
                                aria-label="Search or enter a URL"
                                spellCheck="false"
                            />
                        </form>

                        <nav className="ag-launcher-list" aria-label="Side panel actions">
                            <button type="button" onClick={() => openNewTab('files')}>
                                <FileText size={16} /><span>Open File</span>
                            </button>
                            <button type="button" onClick={() => openNewTab('terminal')}>
                                <Terminal size={16} /><span>Terminal</span>
                            </button>
                            <button type="button" onClick={() => openNewTab('browser')}>
                                <Globe size={16} /><span>Browser</span>
                            </button>
                            <button type="button" onClick={() => openNewTab('plugins')}>
                                <Plug size={16} /><span>Plugins</span>
                            </button>
                        </nav>
                    </div>
                </div>
            )}

            {/* Browser tab: blank page until user enters an address */}
            {activeTab?.kind === 'browser' && (
                <div className="ag-browser-pane">
                    <form className="ag-browser-bar" onSubmit={e => { e.preventDefault(); navigateTab(activeTab.input); }}>
                        <button type="button" className="icon-button" aria-label="Back" disabled={activeTab.index <= 0} onClick={goBack}><ArrowLeft size={15} /></button>
                        <button type="button" className="icon-button" aria-label="Forward" disabled={activeTab.index >= activeTab.history.length - 1} onClick={goForward}><ArrowRight size={15} /></button>
                        <button type="button" className="icon-button" aria-label="Refresh" disabled={!currentUrl} onClick={refresh}><RotateCw size={14} /></button>
                        <input
                            autoFocus={!currentUrl}
                            className="ag-url-bar"
                            value={activeTab.input}
                            onChange={e => updateTab(activeTab.id, t => ({ ...t, input: e.target.value }))}
                            placeholder="Enter address (e.g. localhost:3000 or landing-page/index.html)"
                            aria-label="Browser URL"
                            spellCheck="false"
                        />
                        {currentUrl && (
                            <>
                                <button
                                    type="button"
                                    className={`icon-button ${pickerActive ? 'is-selected' : ''}`}
                                    aria-label="Pick element to comment"
                                    title="Comment / Pick element (click element on preview)"
                                    onClick={() => {
                                        if (!currentPreviewRelPath) {
                                            setBrowserNotice('Element picker works on local preview pages.');
                                            setTimeout(() => setBrowserNotice(''), 2500);
                                            return;
                                        }
                                        const next = !pickerActive;
                                        setPickerActive(next);
                                        setBrowserView('preview');
                                        iframeRef.current?.contentWindow?.postMessage({ type: 'iecodez:picker', active: next }, '*');
                                    }}
                                >
                                    <MessageSquarePlus size={14} />
                                </button>
                                <div className="ag-browser-mode" role="radiogroup" aria-label="Preview or Code">
                                    <button type="button" role="radio" aria-checked={browserView === 'preview'} className={browserView === 'preview' ? 'is-active' : ''} title="Preview" aria-label="Preview" onClick={() => setBrowserView('preview')}><Eye size={13} /></button>
                                    <button type="button" role="radio" aria-checked={browserView === 'code'} className={browserView === 'code' ? 'is-active' : ''} title="Code" aria-label="Code" onClick={() => { setPickerActive(false); setBrowserView('code'); }}><Code size={13} /></button>
                                </div>
                                <button
                                    type="button"
                                    className="icon-button"
                                    aria-label="Screenshot preview to chat"
                                    title="Screenshot to chat"
                                    onClick={async () => {
                                        if (currentPreviewRelPath && browserView === 'preview' && iframeRef.current?.contentWindow) {
                                            iframeRef.current.contentWindow.postMessage({ type: 'iecodez:screenshot' }, '*');
                                            return;
                                        }
                                        if (!navigator.mediaDevices?.getDisplayMedia) {
                                            setBrowserNotice('Screen capture is not supported in this browser.');
                                            setTimeout(() => setBrowserNotice(''), 2500);
                                            return;
                                        }
                                        try {
                                            const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
                                            const video = document.createElement('video');
                                            video.srcObject = stream;
                                            await video.play();
                                            const canvas = document.createElement('canvas');
                                            canvas.width = video.videoWidth || 1280;
                                            canvas.height = video.videoHeight || 720;
                                            canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
                                            stream.getTracks().forEach(t => t.stop());
                                            onAttachImageToChat?.(canvas.toDataURL('image/png'));
                                        } catch (err) {
                                            if (err?.name !== 'AbortError' && err?.name !== 'NotAllowedError') {
                                                setBrowserNotice('Unable to capture screenshot.');
                                                setTimeout(() => setBrowserNotice(''), 2500);
                                            }
                                        }
                                    }}
                                >
                                    <Camera size={14} />
                                </button>
                                {currentPreviewRelPath && (
                                    <>
                                        <button
                                            type="button"
                                            className={`icon-button ${treeOpen ? 'is-selected' : ''}`}
                                            aria-label="Project folders and files"
                                            title="Open project folders & files"
                                            onClick={() => setTreeOpen(o => !o)}
                                        >
                                            <FolderOpen size={14} />
                                        </button>
                                        <a
                                            className="icon-button"
                                            href={`${BRIDGE_HTTP}/api/project-export?path=${encodeURIComponent(currentPreviewRelPath)}`}
                                            download
                                            aria-label="Export project zip"
                                            title="Export project (.zip)"
                                        >
                                            <Download size={14} />
                                        </a>
                                    </>
                                )}
                                <a className="icon-button" href={currentUrl} target="_blank" rel="noopener noreferrer" aria-label="Open in external tab" title="Open in external tab">
                                    <ExternalLink size={14} />
                                </a>
                            </>
                        )}
                    </form>
                    {browserNotice && <div className="ag-browser-notice">{browserNotice}</div>}

                    <div className="ag-browser-body">
                        {treeOpen && currentPreviewRelPath && (
                            <aside className="ag-project-tree" aria-label="Project files">
                                <div className="ag-project-tree-head">
                                    <Folder size={13} /><span>{projectTree?.rootName || 'Project'}</span>
                                    <button type="button" className="icon-button" aria-label="Close folder view" onClick={() => setTreeOpen(false)}><X size={12} /></button>
                                </div>
                                <div className="ag-project-tree-list">
                                    {(() => {
                                        const renderNodes = (nodes, depth = 0) => (nodes || []).map(node => {
                                            if (node.type === 'dir') {
                                                const isExp = expandedDirs[node.path] !== false;
                                                return (
                                                    <div key={node.path}>
                                                        <button type="button" className="ag-tree-row" style={{ paddingLeft: 8 + depth * 12 }} onClick={() => setExpandedDirs(d => ({ ...d, [node.path]: !isExp }))}>
                                                            {isExp ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                                                            <Folder size={13} /><span>{node.name}</span>
                                                        </button>
                                                        {isExp && renderNodes(node.children, depth + 1)}
                                                    </div>
                                                );
                                            }
                                            return (
                                                <button key={node.path} type="button" className={`ag-tree-row ${currentPreviewRelPath === node.path ? 'is-active' : ''}`} style={{ paddingLeft: 22 + depth * 12 }} onClick={() => navigateTab(node.path)}>
                                                    <FileText size={13} /><span>{node.name}</span>
                                                </button>
                                            );
                                        });
                                        return renderNodes(projectTree?.tree || []);
                                    })()}
                                </div>
                            </aside>
                        )}
                        <div className="browser-viewport">
                            {!currentUrl ? (
                                <div className="browser-blank" aria-label="Blank browser page" />
                            ) : browserView === 'code' ? (
                                <div className="ag-code-pane">
                                    <div className="ag-code-pane-bar">
                                        <span>{currentPreviewRelPath || currentUrl}</span>
                                        <button type="button" className="secondary-button ag-skill-copy" onClick={async () => {
                                            try { await navigator.clipboard.writeText(codeContent); setCodeCopied(true); setTimeout(() => setCodeCopied(false), 1800); } catch { /* ignore */ }
                                        }}>
                                            {codeCopied ? <Check size={13} /> : <Copy size={13} />}<span>{codeCopied ? 'Copied' : 'Copy'}</span>
                                        </button>
                                    </div>
                                    <pre className="ag-skill-code"><code>{codeLoading ? 'Loading…' : codeContent}</code></pre>
                                </div>
                            ) : isVideoUrl(currentUrl) ? (
                                <div className="browser-video-wrap">
                                    <video key={`${currentUrl}-${activeTab.reloadKey}`} src={currentUrl} controls autoPlay playsInline />
                                </div>
                            ) : (
                                <iframe
                                    ref={iframeRef}
                                    key={`${currentUrl}-${activeTab.reloadKey}`}
                                    src={currentUrl}
                                    title={tabLabel(activeTab)}
                                    className="browser-iframe"
                                    sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-downloads"
                                    allow="autoplay; fullscreen; gamepad; clipboard-read; clipboard-write"
                                />
                            )}
                        </div>
                    </div>
                </div>
            )}

            {activeTab?.kind === 'terminal' && <TerminalPane key={activeTab.id} />}
            {activeTab?.kind === 'plugins' && <PluginsView compact key={activeTab.id} />}

            {activeTab?.kind === 'skill' && activeTab.skill && (() => {
                const rawMd = activeTab.skill.skillMd || formatSkillMarkdown(activeTab.skill);
                const strippedBody = rawMd.replace(/^---[\s\S]*?---\s*/, '');
                const mode = activeTab.viewMode || 'preview';
                return (
                    <div className="ag-skill-viewer">
                        <div className="ag-skill-toolbar">
                            <div className="ag-skill-mode" role="radiogroup" aria-label="File view mode">
                                <button type="button" role="radio" aria-checked={mode === 'preview'} className={mode === 'preview' ? 'is-active' : ''} onClick={() => updateTab(activeTab.id, t => ({ ...t, viewMode: 'preview' }))}>Preview</button>
                                <button type="button" role="radio" aria-checked={mode === 'code'} className={mode === 'code' ? 'is-active' : ''} onClick={() => updateTab(activeTab.id, t => ({ ...t, viewMode: 'code' }))}>Code</button>
                            </div>
                            <span className="ag-skill-path">{activeTab.skill.filePath || `skills/${activeTab.skill.slug}/SKILL.md`}</span>
                            <button type="button" className="secondary-button ag-skill-copy" onClick={async () => {
                                try { await navigator.clipboard.writeText(rawMd); setSkillCopied(true); setTimeout(() => setSkillCopied(false), 1800); } catch { /* ignore */ }
                            }}>
                                {skillCopied ? <Check size={13} /> : <Copy size={13} />}<span>{skillCopied ? 'Copied' : 'Copy'}</span>
                            </button>
                        </div>
                        <div className="ag-skill-body">
                            {mode === 'code' ? (
                                <pre className="ag-skill-code"><code>{rawMd}</code></pre>
                            ) : (
                                <div className="oc-markdown">
                                    {activeTab.skill.description && <p className="ag-skill-desc"><strong>Description:</strong> {activeTab.skill.description}</p>}
                                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{strippedBody}</ReactMarkdown>
                                </div>
                            )}
                        </div>
                    </div>
                );
            })()}

            {activeTab?.kind === 'files' && (
                <div className="side-panel-coming-soon">
                    <p><strong>{tabLabel(activeTab)}</strong> is next on our list—Browser is ready now.</p>
                    <button type="button" className="secondary-button" onClick={() => setActiveTabId(null)}>Back to list</button>
                </div>
            )}
        </aside>
    );
}
