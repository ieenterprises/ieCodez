import { useEffect, useRef, useState } from 'react';
import { Plus, SlidersHorizontal, ChevronDown, ChevronRight, ArrowUp, ArrowRight, ArrowUpRight, Square, FileText, X, Globe, Shapes, Check, Upload, Settings, Loader2, Terminal, Folder, AtSign, Camera, FolderKanban, Palette, Plug, Cpu } from 'lucide-react';
import { useChat } from '../context/ChatContext';
import { Menu } from './Menu';
import { Dialog } from './Dialog';
import { validateAttachment } from '../lib/chat-ui';
import { providerName } from '../lib/llm/providers';
import { CATALOG_PLUGINS, getAvailableSkillData, getAvailableConnectors, setConnectorEnabledInMcp, loadCustomPlugins, loadInstalledPluginIds, loadProjects } from '../lib/plugins';
import { loadDisabledEngines, setEngineEnabled, fetchEnginesStatus } from '../lib/engines';

const DESIGN_SYSTEMS = [
    { id: 'minimal-light', name: 'Minimal Light', spec: 'Design system: Minimal Light — #ffffff canvas, #fafafa surfaces, 1px rgba(0,0,0,0.1) hairlines, crisp sans-serif typography, generous whitespace.' },
    { id: 'editorial-serif', name: 'Editorial Serif', spec: 'Design system: Editorial Serif — warm ivory canvas, high-contrast serif headings, refined 1px rules, terracotta #c6613f accents.' },
    { id: 'saas-dashboard', name: 'SaaS Dashboard', spec: 'Design system: SaaS Dashboard — structured 12-col grid, compact cards, crisp data tables, subtle elevation, clear status badges.' },
    { id: 'dark-glass', name: 'Dark Glass', spec: 'Design system: Dark Glass — deep slate #0f172a canvas, translucent glass cards, subtle 1px light borders, glowing accent highlights.' },
    { id: 'brutalist-mono', name: 'Brutalist Mono', spec: 'Design system: Brutalist Mono — monospace headings, sharp 0-2px corners, high-contrast black/white borders, bold grid alignment.' }
];

export function ChatComposer({ input, setInput, selectedSkills = [], setSelectedSkills, onSend, onStop, onPaste, selectedImage, onImageSelect, selectedFiles, setSelectedFiles, busy, empty, searchEnabled, onToggleSearch, artifactsEnabled, onToggleArtifacts, onSettings, onNavigate, error, setError, inputRef }) {
    const { chats, artifacts, selectedProvider, selectedModel, agentMode, setAgentMode, coworkMode, setCoworkMode, coworkFolder, setCoworkFolder, updateProvider, updateModel, availableModels, isLoadingModels } = useChat();
    const fileRef = useRef(null);
    const [modelQuery, setModelQuery] = useState('');
    const [dragging, setDragging] = useState(false);
    const [folderOpen, setFolderOpen] = useState(false);
    const [folderDraft, setFolderDraft] = useState('');
    const [addSubmenu, setAddSubmenu] = useState(null);
    const [activePluginGroup, setActivePluginGroup] = useState(null);
    const [pluginQuery, setPluginQuery] = useState('');
    const [connectorTick, setConnectorTick] = useState(0);
    const [enginesList, setEnginesList] = useState([]);
    const [disabledEngineIds, setDisabledEngineIds] = useState(() => loadDisabledEngines());
    const [toolAccessMode, setToolAccessMode] = useState(() => localStorage.getItem('openclaude_tool_access_v1') || 'on_demand');
    const [selectedDesignId, setSelectedDesignId] = useState('');
    const [selectedProjectId, setSelectedProjectId] = useState('');
    const [armedSkillId, setArmedSkillId] = useState(null);
    const [openChipId, setOpenChipId] = useState(null);
    const [slashIndex, setSlashIndex] = useState(0);
    const [slashDismissed, setSlashDismissed] = useState(false);
    const folderLabel = coworkFolder ? coworkFolder.split(/[\\/]/).filter(Boolean).pop() || coworkFolder : 'Work in a folder';

    const { groupedPlugins, flatSkills } = getAvailableSkillData(coworkMode ? 'cowork' : 'chat');
    const availableConnectors = getAvailableConnectors();
    const enabledConnectors = availableConnectors.filter(c => c.enabled);
    const connectorPromptShortcuts = enabledConnectors.flatMap(c =>
        (c.tryPrompts || []).slice(0, 2).map(prompt => ({
            id: `${c.id}:${prompt}`,
            connector: c,
            prompt,
        }))
    );
    const addSkillChip = (skill) => {
        if (!skill || !setSelectedSkills) return;
        setSelectedSkills(prev => prev.some(s => s.id === skill.id) ? prev : [...prev, skill]);
        setArmedSkillId(null);
        setOpenChipId(null);
        requestAnimationFrame(() => inputRef.current?.focus());
    };

    const slashQuery = (!busy && input.startsWith('/') && !/\s/.test(input)) ? input.slice(1).toLowerCase() : null;
    const slashMatches = slashQuery !== null && !slashDismissed
        ? flatSkills.filter(s => `${s.slug} ${s.name} ${s.pluginName} ${s.description}`.toLowerCase().includes(slashQuery)).slice(0, 10)
        : [];
    const showSlashMenu = slashQuery !== null && !slashDismissed && slashMatches.length > 0;
    const activeSlashSkill = showSlashMenu ? (slashMatches[Math.min(slashIndex, slashMatches.length - 1)] || slashMatches[0]) : null;

    useEffect(() => {
        let cancelled = false;
        fetchEnginesStatus()
            .then(res => { if (!cancelled && res.engines?.length) setEnginesList(res.engines); })
            .catch(() => {});
        return () => { cancelled = true; };
    }, []);

    const readyEngines = enginesList.filter(e => e.status === 'ready');
    const enabledReadyEngines = readyEngines.filter(e => !disabledEngineIds.includes(e.id));

    useEffect(() => {
        const onKey = e => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'u' && !busy) {
                e.preventDefault();
                fileRef.current?.click();
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [busy]);

    const takeScreenshot = async () => {
        if (!navigator.mediaDevices?.getDisplayMedia) {
            setError('Screen capture is not supported in this browser.');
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
            onImageSelect(canvas.toDataURL('image/png'));
        } catch (err) {
            if (err?.name !== 'AbortError' && err?.name !== 'NotAllowedError') {
                setError(err?.message || 'Unable to capture screenshot.');
            }
        }
    };

    const allArtifactsList = [...artifacts, ...chats.flatMap(c => c.artifacts || [])]
        .filter((a, i, arr) => a?.id && arr.findIndex(x => x.id === a.id) === i)
        .slice(0, 12);
    const allProjectsList = loadProjects();
    const filteredPluginGroups = groupedPlugins.filter(g => `${g.plugin.name} ${g.slug} ${g.plugin.description || ''} ${g.skills.map(s => s.slug).join(' ')}`.toLowerCase().includes(pluginQuery.toLowerCase()));
    const current = availableModels[selectedProvider]?.find(model => model.id === selectedModel);
    const modelName = current?.name || selectedModel || 'Select model';
    useEffect(() => {
        let cancelled = false;
        fetchEnginesStatus()
            .then(res => { if (!cancelled && res.engines?.length) setEnginesList(res.engines); })
            .catch(() => {});
        return () => { cancelled = true; };
    }, []);

    const readyEngines = enginesList.filter(e => e.status === 'ready');
    const enabledReadyEngines = readyEngines.filter(e => !disabledEngineIds.includes(e.id));

    useEffect(() => {
        const field = inputRef.current;
        if (!field) return;
        field.style.height = 'auto';
        field.style.height = `${Math.min(field.scrollHeight, 220)}px`;
    }, [input, inputRef, empty]);
    const addFiles = async files => {
        setError('');
        for (const file of Array.from(files)) {
            const issue = validateAttachment(file);
            if (issue) { setError(issue); continue; }
            try {
                if (file.type.startsWith('image/')) {
                    const dataUrl = await new Promise((resolve, reject) => {
                        const reader = new FileReader();
                        reader.onload = () => resolve(reader.result);
                        reader.onerror = () => reject(new Error('Unable to read this image.'));
                        reader.readAsDataURL(file);
                    });
                    onImageSelect(dataUrl);
                } else {
                    const text = await file.text();
                    setSelectedFiles(previous => [...previous, { id: crypto.randomUUID(), name: file.name, size: file.size, text }]);
                }
            } catch (issue) { setError(issue.message); }
        }
        if (fileRef.current) fileRef.current.value = '';
    };
    return <div className={`composer-wrap ${empty ? 'composer-empty' : ''}`}>
        {showSlashMenu && (
            <div className="slash-autocomplete-wrap" role="menu" aria-label="Slash commands">
                <div className="slash-autocomplete-list">
                    <button type="button" role="menuitem" className="slash-item" onClick={() => { setInput(''); fileRef.current?.click(); }}>
                        <Upload size={14} /><span>Upload</span>
                    </button>
                    {slashMatches.map((skill, idx) => {
                        const isActive = idx === Math.min(slashIndex, slashMatches.length - 1);
                        return (
                            <button
                                key={skill.id}
                                type="button"
                                role="menuitem"
                                className={`slash-item ${isActive ? 'is-active' : ''}`}
                                onMouseEnter={() => setSlashIndex(idx)}
                                onClick={() => { setInput(''); addSkillChip(skill); }}
                            >
                                <Plug size={14} />
                                <span className="slash-name">/{skill.slug}</span>
                                {skill.pluginName !== skill.name && <small className="slash-group">{skill.pluginName}</small>}
                            </button>
                        );
                    })}
                </div>
                {activeSlashSkill && (
                    <div className="slash-tooltip" role="tooltip">
                        <p>{activeSlashSkill.description || activeSlashSkill.name}</p>
                        <small>· {activeSlashSkill.pluginName} plugin</small>
                    </div>
                )}
            </div>
        )}
        <div className={`oc-composer ${dragging ? 'is-dragging' : ''}`} onDragOver={event => { event.preventDefault(); if (!busy) setDragging(true); }} onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false); }}
            onDrop={event => { event.preventDefault(); setDragging(false); if (!busy) addFiles(event.dataTransfer.files); }}>
            {(selectedImage || selectedFiles.length > 0) && <div className="attachment-previews">
                {selectedImage && <div className="image-attachment"><img src={selectedImage} alt="Attached image preview" /><button aria-label="Remove image" onClick={() => onImageSelect(null)}><X size={13} /></button></div>}
                {selectedFiles.map(file => <div className="file-attachment" key={file.id}><FileText size={21} /><span><strong>{file.name}</strong><small>{Math.max(1, Math.round(file.size / 1024))} KB · text</small></span><button aria-label={`Remove ${file.name}`} onClick={() => setSelectedFiles(previous => previous.filter(item => item.id !== file.id))}><X size={14} /></button></div>)}
            </div>}
            {selectedSkills.length > 0 && (
                <div className="composer-skill-chips">
                    {selectedSkills.map(skill => (
                        <span key={skill.id} className="composer-skill-chip-wrap">
                            <button
                                type="button"
                                className={`composer-skill-chip ${armedSkillId === skill.id ? 'is-armed' : ''}`}
                                aria-haspopup="dialog"
                                aria-expanded={openChipId === skill.id}
                                onClick={() => setOpenChipId(prev => prev === skill.id ? null : skill.id)}
                            >
                                <span className="skill-slash">/</span><span>{skill.slug}</span>
                            </button>
                            {openChipId === skill.id && (
                                <div className="skill-chip-popover" role="dialog" aria-label={skill.name}>
                                    <p>{skill.description || skill.name}</p>
                                    <div className="skill-chip-popover-foot">
                                        <span>Skill</span>
                                        <button type="button" onClick={() => { setSelectedSkills(prev => prev.filter(s => s.id !== skill.id)); setOpenChipId(null); }}>Remove</button>
                                    </div>
                                </div>
                            )}
                        </span>
                    ))}
                </div>
            )}
            <textarea ref={inputRef} value={input} onChange={event => { setInput(event.target.value); setArmedSkillId(null); setSlashDismissed(false); setSlashIndex(0); if (error) setError(''); }} onPaste={onPaste} rows={empty ? 2 : 1} placeholder={empty ? (coworkMode ? 'What do you want to knock off your list?' : 'How can I help you today?') : 'Reply…'} aria-label="Message ieCodez"
                onKeyDown={event => {
                    if (showSlashMenu) {
                        if (event.key === 'ArrowDown') { event.preventDefault(); setSlashIndex(i => (i + 1) % slashMatches.length); return; }
                        if (event.key === 'ArrowUp') { event.preventDefault(); setSlashIndex(i => (i - 1 + slashMatches.length) % slashMatches.length); return; }
                        if (event.key === 'Escape') { event.preventDefault(); setSlashDismissed(true); return; }
                        if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey && !event.nativeEvent.isComposing) {
                            event.preventDefault();
                            if (activeSlashSkill) { setInput(''); addSkillChip(activeSlashSkill); }
                            return;
                        }
                    }
                    if (event.key === 'Backspace' && input === '' && selectedSkills.length > 0) {
                        event.preventDefault();
                        const last = selectedSkills[selectedSkills.length - 1];
                        if (armedSkillId === last.id) {
                            setSelectedSkills(prev => prev.slice(0, -1));
                            setArmedSkillId(null);
                        } else {
                            setArmedSkillId(last.id);
                        }
                        return;
                    }
                    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); onSend(); }
                }} />
            <div className="composer-toolbar"><div className="composer-tools">
                <input ref={fileRef} className="sr-only" tabIndex={-1} type="file" aria-label="Attach files" multiple accept="image/*,.txt,.md,.csv,.json,.js,.jsx,.ts,.tsx,.py,.html,.css,.xml,.yaml,.yml,.log,.sql,.sh" onChange={event => addFiles(event.target.files)} disabled={busy} />
                {coworkMode && (
                    <button
                        type="button"
                        className={`cowork-folder-btn ${coworkFolder ? 'is-set' : ''}`}
                        onClick={() => { setFolderDraft(coworkFolder || 'c:\\Users\\hp\\Downloads\\Claude code'); setFolderOpen(true); }}
                        title={coworkFolder || 'Select a working folder for Cowork'}
                    >
                        <Folder size={14} /><span>{folderLabel}</span>
                    </button>
                )}
                <Menu label="Add" className="add-menu" placement="auto" disabled={busy} onOpenChange={isOpen => { if (isOpen) { fetchEnginesStatus().then(res => { if (res.engines?.length) setEnginesList(res.engines); }).catch(() => {}); } else { setAddSubmenu(null); setActivePluginGroup(null); } }} trigger={<Plus size={20} />}>
                    <div className="add-menu-shell" onMouseLeave={() => setAddSubmenu(null)}>
                        <div className="add-menu-main">
                            <button role="menuitem" onClick={() => fileRef.current?.click()} onMouseEnter={() => setAddSubmenu(null)}>
                                <Upload size={16} /><span>Upload</span><kbd className="menu-kbd">Ctrl+U</kbd>
                            </button>
                            <button role="menuitem" data-keep-open="true" className={addSubmenu === 'artifacts' ? 'is-sub-open' : ''} onMouseEnter={() => setAddSubmenu('artifacts')} onClick={() => setAddSubmenu(s => s === 'artifacts' ? null : 'artifacts')}>
                                <AtSign size={16} /><span>Your artifacts</span><ChevronRight size={14} className="menu-arrow" />
                            </button>
                            <button role="menuitem" onClick={takeScreenshot} onMouseEnter={() => setAddSubmenu(null)}>
                                <Camera size={16} /><span>Take a screenshot</span>
                            </button>
                            <button role="menuitem" data-keep-open="true" className={addSubmenu === 'projects' ? 'is-sub-open' : ''} onMouseEnter={() => setAddSubmenu('projects')} onClick={() => setAddSubmenu(s => s === 'projects' ? null : 'projects')}>
                                <FolderKanban size={16} /><span>Add to project</span><ChevronRight size={14} className="menu-arrow" />
                            </button>
                            <button role="menuitem" data-keep-open="true" className={addSubmenu === 'design' ? 'is-sub-open' : ''} onMouseEnter={() => setAddSubmenu('design')} onClick={() => setAddSubmenu(s => s === 'design' ? null : 'design')}>
                                <Palette size={16} /><span>Design system</span><ChevronRight size={14} className="menu-arrow" />
                            </button>
                            <button role="menuitem" data-keep-open="true" className={addSubmenu === 'plugins' ? 'is-sub-open' : ''} onMouseEnter={() => setAddSubmenu('plugins')} onClick={() => setAddSubmenu(s => s === 'plugins' ? null : 'plugins')}>
                                <Plug size={16} /><span>Plugins</span><ChevronRight size={14} className="menu-arrow" />
                            </button>
                        </div>

                        {addSubmenu === 'artifacts' && (
                            <div className="add-submenu" role="group" aria-label="Your artifacts">
                                {allArtifactsList.length === 0 ? (
                                    <p className="menu-note">No artifacts yet. Create an HTML, JSX, or SVG artifact first.</p>
                                ) : allArtifactsList.map(art => (
                                    <button key={art.id} role="menuitem" onClick={() => {
                                        setSelectedFiles(prev => [...prev, { id: crypto.randomUUID(), name: `${art.title || 'artifact'}.${art.type || 'txt'}`, size: (art.content || '').length, text: art.content || '' }]);
                                        setAddSubmenu(null);
                                        inputRef.current?.focus();
                                    }}>
                                        <Shapes size={15} /><span>{art.title || 'Untitled artifact'}</span>
                                    </button>
                                ))}
                            </div>
                        )}

                        {addSubmenu === 'projects' && (
                            <div className="add-submenu" role="group" aria-label="Add to project">
                                {allProjectsList.length === 0 ? (
                                    <p className="menu-note">No projects created yet.</p>
                                ) : allProjectsList.map(proj => (
                                    <button key={proj.id} role="menuitem" onClick={() => {
                                        setSelectedProjectId(proj.id);
                                        if (proj.instructions) {
                                            setSelectedFiles(prev => [...prev, { id: crypto.randomUUID(), name: `${proj.name}.project.md`, size: proj.instructions.length, text: proj.instructions }]);
                                        }
                                        setAddSubmenu(null);
                                        inputRef.current?.focus();
                                    }}>
                                        <FolderKanban size={15} /><span>{proj.name}</span>{selectedProjectId === proj.id && <Check size={14} className="menu-check" />}
                                    </button>
                                ))}
                                <div className="menu-separator" />
                                <button role="menuitem" onClick={() => { setAddSubmenu(null); onNavigate?.('projects'); }}>
                                    <FolderKanban size={15} /><span>Add or manage projects</span><ArrowUpRight size={14} className="menu-arrow" />
                                </button>
                            </div>
                        )}

                        {addSubmenu === 'design' && (
                            <div className="add-submenu" role="group" aria-label="Design system">
                                {DESIGN_SYSTEMS.map(ds => (
                                    <button key={ds.id} role="menuitem" onClick={() => {
                                        setSelectedDesignId(ds.id);
                                        setInput(prev => prev ? `${prev}\n${ds.spec}` : ds.spec);
                                        setAddSubmenu(null);
                                        inputRef.current?.focus();
                                    }}>
                                        <Palette size={15} /><span>{ds.name}</span>{selectedDesignId === ds.id && <Check size={14} className="menu-check" />}
                                    </button>
                                ))}
                            </div>
                        )}

                        {addSubmenu === 'plugins' && (
                            <div className="add-submenu add-submenu-plugins" role="group" aria-label="Plugins">
                                <div className="model-search">
                                    <input autoFocus placeholder="Search plugins" aria-label="Search plugins" value={pluginQuery} onChange={e => setPluginQuery(e.target.value)} onClick={e => e.stopPropagation()} />
                                </div>
                                <div className="add-submenu-scroll">
                                    {!pluginQuery.trim() && (
                                        <>
                                            <button
                                                type="button"
                                                role="menuitem"
                                                data-keep-open="true"
                                                className={activePluginGroup === 'connectors' ? 'is-sub-open' : ''}
                                                onMouseEnter={() => setActivePluginGroup('connectors')}
                                                onClick={() => setActivePluginGroup(prev => prev === 'connectors' ? null : 'connectors')}
                                            >
                                                <Shapes size={15} />
                                                <span>Connectors</span>
                                                {enabledConnectors.length > 0 && (
                                                    <span className="connector-badges-row" data-tick={connectorTick}>
                                                        {enabledConnectors.slice(0, 4).map(c => (
                                                            <span key={c.id} className="connector-letter-badge" title={c.name}>{c.badge}</span>
                                                        ))}
                                                    </span>
                                                )}
                                                <ChevronRight size={14} className="menu-arrow" />
                                            </button>
                                            <button
                                                type="button"
                                                role="menuitem"
                                                data-keep-open="true"
                                                className={activePluginGroup === 'engines' ? 'is-sub-open' : ''}
                                                onMouseEnter={() => setActivePluginGroup('engines')}
                                                onClick={() => setActivePluginGroup(prev => prev === 'engines' ? null : 'engines')}
                                            >
                                                <Cpu size={15} />
                                                <span>Engines</span>
                                                {readyEngines.length > 0 && (
                                                    <span className="connector-badges-row">
                                                        <span className="connector-letter-badge" title={`${enabledReadyEngines.length}/${readyEngines.length} engines enabled`}>
                                                            {enabledReadyEngines.length}
                                                        </span>
                                                    </span>
                                                )}
                                                <ChevronRight size={14} className="menu-arrow" />
                                            </button>
                                            <div className="menu-separator" />
                                        </>
                                    )}
                                    {filteredPluginGroups.slice(0, 12).map(group => {
                                        const multi = group.skills.length > 1;
                                        return (
                                            <button
                                                key={group.plugin.id}
                                                role="menuitem"
                                                data-keep-open={multi ? 'true' : undefined}
                                                className={multi && activePluginGroup?.plugin?.id === group.plugin.id ? 'is-sub-open' : ''}
                                                onMouseEnter={() => setActivePluginGroup(multi ? group : null)}
                                                onClick={() => {
                                                    if (multi) {
                                                        setActivePluginGroup(prev => prev?.plugin?.id === group.plugin.id ? null : group);
                                                    } else {
                                                        addSkillChip(group.skills[0]);
                                                        setPluginQuery('');
                                                        setAddSubmenu(null);
                                                    }
                                                }}
                                            >
                                                <FileText size={15} /><span>{group.plugin.name}</span>{multi && <ChevronRight size={14} className="menu-arrow" />}
                                            </button>
                                        );
                                    })}
                                    {connectorPromptShortcuts.filter(item => !pluginQuery.trim() || `${item.prompt} ${item.connector.name}`.toLowerCase().includes(pluginQuery.toLowerCase())).map(item => (
                                        <button
                                            key={item.id}
                                            role="menuitem"
                                            onMouseEnter={() => setActivePluginGroup(null)}
                                            onClick={() => {
                                                setInput(prev => prev ? `${prev}\n${item.prompt}` : item.prompt);
                                                setPluginQuery('');
                                                setAddSubmenu(null);
                                                setActivePluginGroup(null);
                                                inputRef.current?.focus();
                                            }}
                                        >
                                            <span className="connector-letter-badge">{item.connector.badge}</span>
                                            <span>{item.prompt}</span>
                                        </button>
                                    ))}
                                    {filteredPluginGroups.length === 0 && connectorPromptShortcuts.length === 0 && <p className="menu-note">No matching plugins.</p>}
                                </div>
                                <div className="menu-separator" />
                                <button role="menuitem" onClick={() => { setPluginQuery(''); setAddSubmenu(null); setActivePluginGroup(null); onNavigate?.('plugins'); }}>
                                    <Plug size={15} /><span>Add or manage plugins</span><ArrowUpRight size={14} className="menu-arrow" />
                                </button>
                            </div>
                        )}
                        {addSubmenu === 'plugins' && activePluginGroup === 'connectors' && (
                            <div className="add-submenu add-sub-submenu" role="menu" aria-label="Connectors">
                                {availableConnectors.length === 0 ? (
                                    <p className="menu-note">No connectors added yet. Use Add or manage plugins.</p>
                                ) : availableConnectors.map(conn => (
                                    <button
                                        key={conn.id}
                                        type="button"
                                        role="menuitemcheckbox"
                                        aria-checked={conn.enabled}
                                        data-keep-open="true"
                                        onClick={() => {
                                            setConnectorEnabledInMcp(conn.mcpUrl, !conn.enabled);
                                            setConnectorTick(t => t + 1);
                                        }}
                                    >
                                        <span className="connector-letter-badge">{conn.badge}</span>
                                        <span>{conn.name}</span>
                                        <span className={`connector-switch ${conn.enabled ? 'is-on' : ''}`} aria-hidden="true" />
                                    </button>
                                ))}
                                <div className="menu-separator" />
                                <button
                                    type="button"
                                    role="menuitemcheckbox"
                                    aria-checked={toolAccessMode === 'on_demand'}
                                    data-keep-open="true"
                                    onClick={() => {
                                        const next = toolAccessMode === 'on_demand' ? 'preloaded' : 'on_demand';
                                        setToolAccessMode(next);
                                        localStorage.setItem('openclaude_tool_access_v1', next);
                                    }}
                                >
                                    <Settings size={14} />
                                    <span>{toolAccessMode === 'on_demand' ? 'Load tools when needed' : 'Tools already loaded'}</span>
                                    <Check size={14} className="menu-check" />
                                </button>
                            </div>
                        )}
                        {addSubmenu === 'plugins' && activePluginGroup === 'engines' && (
                            <div className="add-submenu add-sub-submenu" role="menu" aria-label="Engines">
                                {readyEngines.length === 0 ? (
                                    <p className="menu-note">No installed engines detected yet. Install engines in Settings → Engines.</p>
                                ) : (
                                    <div className="add-submenu-scroll">
                                        {readyEngines.map(eng => {
                                            const isOn = !disabledEngineIds.includes(eng.id);
                                            return (
                                                <button
                                                    key={eng.id}
                                                    type="button"
                                                    role="menuitemcheckbox"
                                                    aria-checked={isOn}
                                                    data-keep-open="true"
                                                    onClick={() => setDisabledEngineIds(setEngineEnabled(eng.id, !isOn))}
                                                >
                                                    <span className="connector-letter-badge">{(eng.name || eng.id).charAt(0).toUpperCase()}</span>
                                                    <span>{eng.name}</span>
                                                    <span className={`connector-switch ${isOn ? 'is-on' : ''}`} aria-hidden="true" />
                                                </button>
                                            );
                                        })}
                                    </div>
                                )}
                                <div className="menu-separator" />
                                <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => { setAddSubmenu(null); setActivePluginGroup(null); onSettings?.(); }}
                                >
                                    <Cpu size={14} />
                                    <span>Manage engines</span>
                                    <ArrowUpRight size={14} className="menu-arrow" />
                                </button>
                            </div>
                        )}
                        {addSubmenu === 'plugins' && activePluginGroup && activePluginGroup !== 'connectors' && activePluginGroup !== 'engines' && (
                            <div className="add-submenu add-sub-submenu" role="group" aria-label={`${activePluginGroup.plugin.name} skills`}>
                                {activePluginGroup.skills.map(skill => (
                                    <button key={skill.id} role="menuitem" onClick={() => {
                                        addSkillChip(skill);
                                        setPluginQuery('');
                                        setAddSubmenu(null);
                                        setActivePluginGroup(null);
                                    }}>
                                        <FileText size={14} /><span>{skill.name}</span>
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                </Menu>
                <Menu label="Composer tools" placement={empty ? 'bottom' : 'top'} disabled={busy} trigger={<SlidersHorizontal size={18} />}>
                    <button role="menuitemcheckbox" aria-checked={searchEnabled} onClick={onToggleSearch}><Globe size={17} />Web search{searchEnabled && <Check size={15} className="menu-check" />}</button>
                    <button role="menuitemcheckbox" aria-checked={artifactsEnabled} onClick={onToggleArtifacts}><Shapes size={17} />Create artifacts{artifactsEnabled && <Check size={15} className="menu-check" />}</button>
                    <button role="menuitemcheckbox" aria-checked={agentMode} onClick={() => setAgentMode(!agentMode)}><Terminal size={17} />Agent{agentMode && <Check size={15} className="menu-check" />}</button>
                    <div className="menu-separator" /><button role="menuitem" onClick={onSettings}><Settings size={17} />Configure providers</button>
                </Menu>
                <div className="surface-switch" role="radiogroup" aria-label="Workspace mode">
                    <button type="button" role="radio" aria-checked={!coworkMode} className={!coworkMode ? 'is-active' : ''} onClick={() => setCoworkMode(false)}>Chat</button>
                    <button type="button" role="radio" aria-checked={coworkMode} className={coworkMode ? 'is-active' : ''} onClick={() => setCoworkMode(true)}>Cowork</button>
                </div>
                {searchEnabled && <button type="button" className="tool-indicator" onClick={onToggleSearch} title="Web search enabled — click to disable"><Globe size={13} />Search</button>}
                {artifactsEnabled && <button type="button" className="tool-indicator" onClick={onToggleArtifacts} title="Create artifacts enabled — click to disable"><Shapes size={13} />Artifacts</button>}
                {agentMode && <button type="button" className="tool-indicator" onClick={() => setAgentMode(false)} title="Agent enabled — click to disable"><Terminal size={13} />Agent</button>}
            </div><div className="composer-right">
                <Menu label="Choose model" className="model-menu" placement={empty ? 'bottom' : 'top'} align="right" disabled={busy} trigger={<><span className="model-label">{modelName}</span><ChevronDown size={14} /></>}>
                    <div className="model-search"><input autoFocus placeholder="Search models" aria-label="Search models" value={modelQuery} onChange={event => setModelQuery(event.target.value)} /></div>
                    <div className="model-options">
                        {Object.entries(availableModels).map(([provider, models]) => {
                            const filtered = models.filter(model => `${model.name} ${model.id} ${provider}`.toLowerCase().includes(modelQuery.toLowerCase()));
                            return filtered.length > 0 && <section key={provider}><div className="menu-heading">{providerName(provider)}</div>{filtered.map(model => <button role="menuitemradio" aria-checked={selectedProvider === provider && selectedModel === model.id} key={model.id} onClick={() => { updateProvider(provider); updateModel(model.id); setModelQuery(''); }}><span><strong>{model.name}</strong><small>{model.capabilities?.image ? 'Text and images' : 'Text'}{model.contextWindow ? ` · ${Math.round(model.contextWindow / 1000)}K context` : ''}</small></span>{selectedProvider === provider && selectedModel === model.id && <Check size={16} />}</button>)}</section>;
                        })}
                        {!Object.entries(availableModels).some(([provider, models]) => models.some(model => `${model.name} ${model.id} ${provider}`.toLowerCase().includes(modelQuery.toLowerCase()))) && <p className="menu-note">{isLoadingModels ? 'Loading available models…' : modelQuery ? 'No matching models.' : 'Connect a provider in Settings to see available models.'}</p>}
                    </div>
                    <div className="menu-separator" /><button role="menuitem" onClick={onSettings}><Settings size={16} />Model settings{isLoadingModels && <Loader2 size={14} className="animate-spin" />}</button>
                </Menu>
                <button className={`send-button ${busy ? 'stop-button' : ''}`} onClick={busy ? onStop : onSend} disabled={!busy && !input.trim() && !selectedImage && selectedFiles.length === 0 && selectedSkills.length === 0} aria-label={busy ? 'Stop generating' : 'Send message'} title={busy ? 'Stop generating' : 'Send message'}>{busy ? <Square size={16} fill="currentColor" /> : <ArrowUp size={20} />}</button>
            </div></div>
        </div>
        {error && <div className="composer-error" role="alert"><span>{error}</span><button onClick={onSettings}>Settings</button><button aria-label="Dismiss error" onClick={() => setError('')}><X size={14} /></button></div>}
        <Dialog open={folderOpen} onClose={() => setFolderOpen(false)} title="Work in a folder">
            <form className="dialog-form" onSubmit={e => { e.preventDefault(); setCoworkFolder(folderDraft); setFolderOpen(false); }}>
                <p className="menu-note" style={{ marginBottom: 8 }}>Point ieCodez Cowork at a local workspace folder so it can read, organize, and draft files there.</p>
                <input autoFocus value={folderDraft} onChange={e => setFolderDraft(e.target.value)} placeholder="c:\Users\hp\Downloads\Claude code" aria-label="Working folder path" />
                <div className="dialog-actions">
                    {coworkFolder && <button type="button" className="secondary-button" onClick={() => { setCoworkFolder(''); setFolderOpen(false); }}>Clear</button>}
                    <button type="button" className="secondary-button" onClick={() => setFolderOpen(false)}>Cancel</button>
                    <button type="submit" className="primary-button">Use folder</button>
                </div>
            </form>
        </Dialog>
    </div>;
}
