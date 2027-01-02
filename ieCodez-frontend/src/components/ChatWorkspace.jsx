import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ChevronDown, Download, EyeOff, Search, MessageSquare, PanelLeft, PanelRight, Shapes, SquarePen, Copy, Pencil, Trash2, X, PenLine, GraduationCap, Code, Coffee, Sparkles, ShieldAlert, Check, FileSpreadsheet, BarChart3, LayoutTemplate, Sun, FolderTree, Send, Folder } from 'lucide-react';
import { useChat } from '../context/ChatContext';
import { Sidebar } from './Sidebar';
import { ChatComposer } from './ChatComposer';
import { ChatMessage } from './ChatMessage';
import { SettingsModal } from './SettingsModal';
import { ArtifactPanel } from './ArtifactPanel';
import { SidePanel } from './SidePanel';
import { PluginsView } from './PluginsView';
import { ProjectsView } from './ProjectsView';
import { SearchProgress } from './SearchProgress';
import { Dialog } from './Dialog';
import { Menu } from './Menu';
import { exampleConversation } from '../lib/example-conversation';
import { conversationMarkdown, downloadText } from '../lib/chat-ui';
import { getAvailableSkillData } from '../lib/plugins';

const starters = [
    { name: 'Write', icon: PenLine, prompts: ['Help me find the right words for an important email', 'Turn my rough notes into a clear outline', 'Help me tell a story that draws people in'] },
    { name: 'Learn', icon: GraduationCap, prompts: ['Explain a complex idea in simple terms', 'Make a study plan for something new', 'Help me understand both sides of an argument'] },
    { name: 'Code', icon: Code, prompts: ['Help me debug a piece of code', 'Build a small interactive web page', 'Explain how this code works'] },
    { name: 'Life stuff', icon: Coffee, prompts: ['Help me plan a week that feels manageable', 'Brainstorm ideas for a thoughtful gift', 'Break a big goal into small steps'] },
    { name: 'Explore', icon: Sparkles, prompts: ['Ask me a question that sparks a new idea', 'Help me see a familiar problem differently', 'Tell me about something interesting'] }
];

const coworkTasks = [
    { name: 'Create a file', icon: FileSpreadsheet, prompt: 'Create a structured document or report in my working folder.' },
    { name: 'Crunch data', icon: BarChart3, prompt: 'Analyze the data files in my folder and summarize the key metrics and trends.' },
    { name: 'Make a prototype', icon: LayoutTemplate, prompt: 'Make an interactive web prototype for my idea and provide a preview link.' },
    { name: 'Prep for the day', icon: Sun, prompt: 'Summarize my meetings from this week and find action items. Where do you think I can be more efficient?' },
    { name: 'Organize files', icon: FolderTree, prompt: 'Inspect my working folder and organize files into clean, logical subfolders.' },
    { name: 'Send a message', icon: Send, prompt: 'Draft a clear status update message based on my latest notes and tasks.' }
];

export function ChatWorkspace(props) {
    const { messages, chats, currentChat, currentChatId, userName, setCustomSystemPrompt, createNewChat, switchToChat, deleteChat, preservedWorkspaces, deletePreservedWorkspace, createChatFromWorkspace, renameChat, artifacts, isArtifactOpen, setIsArtifactOpen, currentArtifactId, setCurrentArtifactId, getArtifact, sidePanelOpen, setSidePanelOpen, previewRequest, skillFileRequest, isIncognitoMode, toggleIncognitoMode, persistenceError, coworkMode, coworkFolder } = useChat();
    const [view, setView] = useState('chat');
    const [sidebarOpen, setSidebarOpen] = useState(() => !window.matchMedia('(max-width: 767px)').matches && localStorage.getItem('sidebar_open') !== 'false');
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [searchOpen, setSearchOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [category, setCategory] = useState(null);
    const [showJump, setShowJump] = useState(false);
    const [renaming, setRenaming] = useState(false);
    const [newTitle, setNewTitle] = useState('');
    const [deleting, setDeleting] = useState(false);
    const [notice, setNotice] = useState('');
    const [actionInput, setActionInput] = useState('');
    const [requestedPluginId, setRequestedPluginId] = useState(null);
    const scroller = useRef(null);
    const inputRef = useRef(null);
    const follow = useRef(true);
    const empty = messages.length === 0;
    const clearDraft = () => { props.setInput(''); props.setSelectedImage(null); props.setSelectedFiles([]); props.setComposerError(''); };
    const closeMobileSidebar = () => { if (window.matchMedia('(max-width: 767px)').matches) setSidebarOpen(false); };
    const navigate = next => {
        if (next === 'chats') { setQuery(''); setSearchOpen(true); }
        else setView(next);
        closeMobileSidebar();
    };
    const newChat = () => { props.onNewChat(); clearDraft(); setView('chat'); setCategory(null); follow.current = true; closeMobileSidebar(); };
    const selectChat = id => { props.onStop(); switchToChat(id); clearDraft(); setView('chat'); setSearchOpen(false); follow.current = true; closeMobileSidebar(); };
    const example = () => { props.onStop(); createNewChat(exampleConversation); clearDraft(); setView('chat'); follow.current = true; closeMobileSidebar(); };
    const privateChat = () => { props.onStop(); toggleIncognitoMode(); setIsArtifactOpen(false); clearDraft(); setView('chat'); closeMobileSidebar(); };
    useEffect(() => {
        const onKey = event => {
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !document.querySelector('dialog[open]')) { event.preventDefault(); newChat(); }
            if (event.key === 'Escape' && window.matchMedia('(max-width: 767px)').matches) setSidebarOpen(false);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    });
    useEffect(() => {
        if (view !== 'chat') return;
        const element = scroller.current;
        if (element && follow.current) element.scrollTop = element.scrollHeight;
    }, [messages, props.streamingMessage, props.streamingThinking, props.pendingAction, view, currentChatId]);
    useEffect(() => {
        setActionInput('');
    }, [props.pendingAction?.promptId]);
    useEffect(() => {
        const media = window.matchMedia('(max-width: 767px)');
        const resize = () => setSidebarOpen(media.matches ? false : localStorage.getItem('sidebar_open') !== 'false');
        media.addEventListener('change', resize);
        return () => media.removeEventListener('change', resize);
    }, []);
    const toggleSidebar = () => setSidebarOpen(previous => {
        const next = !previous;
        if (!window.matchMedia('(max-width: 767px)').matches) localStorage.setItem('sidebar_open', String(next));
        return next;
    });
    const filteredChats = chats.filter(chat => chat.messages.length > 0 && `${chat.title} ${chat.messages.map(message => message.content).join(' ')}`.toLowerCase().includes(query.toLowerCase()));
    const allArtifacts = isIncognitoMode ? artifacts.map(artifact => ({ ...artifact, chatId: currentChatId })) : chats.flatMap(chat => chat.artifacts.map(artifact => ({ ...artifact, chatId: chat.id })));
    const renderedStream = props.isArtifactsEnabled ? props.cleanStreamingMessage(props.streamingMessage) : { text: props.streamingMessage, artifactInFlight: false };
    const composer = <ChatComposer input={props.input} setInput={props.setInput} inputRef={inputRef} selectedSkills={props.selectedSkills} setSelectedSkills={props.setSelectedSkills} onSend={() => { follow.current = true; props.onSend(); }} onStop={props.onStop} onPaste={props.onPaste} selectedImage={props.selectedImage} onImageSelect={props.setSelectedImage} selectedFiles={props.selectedFiles} setSelectedFiles={props.setSelectedFiles} busy={props.busy} empty={empty} searchEnabled={props.isSearchEnabled} onToggleSearch={() => props.setIsSearchEnabled(!props.isSearchEnabled)} artifactsEnabled={props.isArtifactsEnabled} onToggleArtifacts={props.toggleArtifacts} onSettings={() => setSettingsOpen(true)} onNavigate={navigate} error={props.composerError} setError={props.setComposerError} />;
    const copyConversation = async () => {
        try { await navigator.clipboard.writeText(conversationMarkdown(currentChat)); setNotice('Conversation copied.'); }
        catch { setNotice('Clipboard is unavailable. Use Export conversation instead.'); }
    };
    return <div className="oc-workspace">
        <Sidebar open={sidebarOpen} onToggle={toggleSidebar} view={view} onNavigate={navigate} onNewChat={newChat} onCancelGeneration={props.onStop} onSelectChat={selectChat} onSettings={() => { closeMobileSidebar(); setSettingsOpen(true); }} onExample={example} onPrivateChat={privateChat} />
        <main inert={sidebarOpen && window.matchMedia('(max-width: 767px)').matches ? '' : undefined} className={`oc-main ${!empty && view === 'chat' ? 'has-conversation' : ''}`}>
            <header className="workspace-header"><div className="header-left"><button className={`mobile-menu icon-button ${!sidebarOpen ? 'is-collapsed-toggle' : ''}`} aria-label="Open navigation" title="Expand sidebar" onClick={toggleSidebar}><PanelLeft size={19} /></button>
                {!empty && view === 'chat' && <Menu label="Conversation options" trigger={<><span className="conversation-title">{currentChat.title}</span><ChevronDown size={15} /></>}>
                    <button role="menuitem" onClick={() => { setNewTitle(currentChat.title); setRenaming(true); }}><Pencil size={16} />Rename</button>
                    <button role="menuitem" onClick={copyConversation}><Copy size={16} />Copy conversation</button>
                    <button role="menuitem" onClick={() => downloadText('conversation.md', conversationMarkdown(currentChat))}><Download size={16} />Export conversation</button>
                    <div className="menu-separator" /><button role="menuitem" className="danger-text" onClick={() => setDeleting(true)}><Trash2 size={16} />Delete chat</button>
                </Menu>}
            </div>{view === 'chat' && empty && <div className="header-center"><span className="plan-pill"><strong>ieCodez</strong> · Local Workspace</span></div>}<div className="header-right">{isIncognitoMode && <span className="incognito-label"><EyeOff size={14} />Incognito</span>}<button className={`icon-button ${isIncognitoMode ? 'is-selected' : ''}`} aria-label={isIncognitoMode ? 'Leave incognito chat' : 'Start incognito chat'} title={isIncognitoMode ? 'Leave incognito chat' : 'Start incognito chat'} onClick={privateChat}><EyeOff size={19} /></button><button className={`icon-button ${sidePanelOpen ? 'is-selected' : ''}`} aria-label="Toggle side panel" title="Toggle Side Panel (Browser)" onClick={() => setSidePanelOpen(prev => !prev)}><PanelRight size={19} /></button></div></header>
            {persistenceError && <div className="workspace-notice" role="alert">{persistenceError}</div>}
            {notice && <div className="workspace-notice" role="status">{notice}<button className="icon-button" aria-label="Dismiss notice" onClick={() => setNotice('')}><X size={14} /></button></div>}
            {view === 'chat' && <>
                {empty ? <div className="welcome-scroller"><section className={`welcome-screen ${coworkMode ? 'is-cowork' : ''}`}><h1 className="welcome-greeting"><img src="/iecodez-logo.png" alt="" style={{ borderRadius: '50%' }} />{coworkMode ? "Let's knock something off your list" : (userName ? `Good ${new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 18 ? 'afternoon' : 'evening'}, ${userName}` : 'What can I help you with?')}</h1>
                    {coworkMode ? <>
                        <div className="cowork-task-grid">{coworkTasks.map(task => <button key={task.name} type="button" className="cowork-task-card" onClick={() => { props.setInput(task.prompt); inputRef.current?.focus(); }}><task.icon size={16} /><span>{task.name}</span></button>)}</div>
                        {composer}
                        <div className="cowork-info-strip">
                            <span><Folder size={13} />Point ieCodez at a folder</span>
                            <span>·</span>
                            <span>Works with Search, Artifacts &amp; Agent</span>
                            <span>·</span>
                            <span>Checks in when input is needed</span>
                        </div>
                    </> : <>
                        {composer}
                        <div className={`starter-chips ${props.input.trim() ? 'is-dimmed' : ''}`}>{starters.map(item => <button key={item.name} className={category?.name === item.name ? 'is-selected' : ''} onClick={() => setCategory(category?.name === item.name ? null : item)}><item.icon size={16} />{item.name}</button>)}</div>
                        {category && <div className="starter-prompts"><div><span>{category.name}</span><button className="icon-button" aria-label="Close suggestions" onClick={() => setCategory(null)}><X size={14} /></button></div>{category.prompts.map(prompt => <button key={prompt} onClick={() => { props.setInput(prompt); inputRef.current?.focus(); }}><span>{prompt}</span><SquarePen size={15} /></button>)}</div>}
                    </>}
                    {isIncognitoMode && <p className="welcome-note">This conversation won’t be saved in your browser.</p>}
                </section></div> : <>
                    <div ref={scroller} className="conversation-scroller" onScroll={event => { const element = event.currentTarget; follow.current = element.scrollHeight - element.scrollTop - element.clientHeight < 100; setShowJump(!follow.current); }}>
                        <div className="conversation-content">{messages.some(message => message.metadata?.example) && <div className="example-label">Example conversation · not an AI response</div>}
                            {messages.map((message, index) => <ChatMessage key={message.id} message={message} onOpenPlugin={skill => { setRequestedPluginId(skill.pluginId || skill.id || skill.slug); setView('plugins'); }} onEdit={content => { props.setInput(content); inputRef.current?.focus(); }} onRetry={!props.isStreaming && message.role === 'assistant' && index === messages.length - 1 ? props.onRetry : undefined} />)}
                            {props.isStreaming && (props.streamingMessage || props.streamingThinking) && <ChatMessage streaming message={{ id: 'streaming', role: 'assistant', content: renderedStream.text || '', metadata: { thinking: props.streamingThinking } }} />}
                            {props.pendingAction && (
                                <div className="approval-card" role="alertdialog" aria-label="Agent permission request">
                                    <div className="approval-card-header">
                                        <ShieldAlert size={18} />
                                        <strong>{props.pendingAction.actionType === 'input' ? 'Agent Input Required' : 'Permission Required'}</strong>
                                    </div>
                                    <p className="approval-card-question">{props.pendingAction.question}</p>
                                    {props.pendingAction.actionType === 'input' ? (
                                        <form className="approval-card-input-row" onSubmit={e => { e.preventDefault(); props.onResolveAction(actionInput); }}>
                                            <input autoFocus value={actionInput} onChange={e => setActionInput(e.target.value)} placeholder="Type your response…" aria-label="Agent prompt response" />
                                            <button type="submit" className="primary-button"><Check size={15} />Submit</button>
                                            <button type="button" className="secondary-button" onClick={() => props.onResolveAction('')}>Cancel</button>
                                        </form>
                                    ) : (
                                        <div className="approval-card-actions">
                                            <button type="button" className="primary-button" onClick={() => props.onResolveAction('yes')}><Check size={15} />Approve</button>
                                            <button type="button" className="secondary-button" onClick={() => props.onResolveAction('yes', { autoApprove: true })}>Auto-approve session</button>
                                            <button type="button" className="danger-button" onClick={() => props.onResolveAction('no')}>Deny</button>
                                        </div>
                                    )}
                                </div>
                            )}
                            {coworkMode && props.busy && (
                                <div className="cowork-progress-card" role="status" aria-label="Cowork progress">
                                    <div className="cowork-progress-header">
                                        <span>Progress</span>
                                        {coworkFolder && <small><Folder size={12} />{coworkFolder.split(/[\\/]/).filter(Boolean).pop() || coworkFolder}</small>}
                                    </div>
                                    <ol className="cowork-progress-steps">
                                        <li className="is-done">Understand task &amp; workspace</li>
                                        <li className={props.isSearching || props.toolActivity ? 'is-active' : (props.streamingMessage ? 'is-done' : 'is-active')}>Gather context &amp; run tools</li>
                                        <li className={props.streamingMessage ? 'is-active' : ''}>Draft output &amp; artifacts</li>
                                        <li>Summarize results</li>
                                    </ol>
                                </div>
                            )}
                            {props.busy && <div className="generation-status" role="status"><img src="/iecodez-logo.png" alt="" className="thinking-mark" style={{ borderRadius: '50%' }} /><span>{props.toolActivity || (renderedStream.artifactInFlight ? 'Creating artifact…' : props.isSearching ? 'Searching the web…' : props.streamingMessage ? 'Responding…' : 'Thinking…')}</span><span className="loading-dots"><i /><i /><i /></span></div>}
                            {props.isSearching && <SearchProgress isSearching searchSteps={props.searchSteps} totalSources={props.searchSources.length} currentQuery={props.currentSearchQuery} />}
                        </div>
                    </div>
                    <footer className="conversation-footer">{showJump && <button className="jump-button" aria-label="Scroll to latest message" onClick={() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' }); follow.current = true; setShowJump(false); }}><ArrowDown size={17} /></button>}{composer}<p className="composer-footnote">ieCodez can make mistakes. Please double-check responses.</p></footer>
                </>}
            </>}
            {view === 'history' && <div className="library-scroller"><section className="chat-library"><header><h1>Your chats</h1><button className="secondary-button" onClick={newChat}><SquarePen size={16} />New chat</button></header><label className="library-search"><Search size={17} /><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search your chats" aria-label="Search your chats" /></label><div className="chat-library-list">{filteredChats.map(chat => <button key={chat.id} onClick={() => selectChat(chat.id)}><MessageSquare size={19} /><span><strong>{chat.title}</strong><small>{chat.messages.length} messages · {new Date(chat.updatedAt || chat.createdAt || Date.now()).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</small></span></button>)}{!filteredChats.length && <div className="library-empty"><MessageSquare size={28} /><h2>{query ? 'No matching conversations' : 'A fresh start'}</h2><p>{query ? 'Try another word or phrase.' : 'Your conversations will appear here after you send a message.'}</p></div>}</div></section></div>}
            {view === 'artifacts' && <div className="library-scroller"><section className="chat-library"><header><h1>Artifacts</h1></header><p className="library-description">Things you’ve created in your conversations — including preserved project folders from deleted chats.</p>
                {preservedWorkspaces.length > 0 && (
                    <div style={{ marginBottom: 24 }}>
                        <h2 style={{ fontSize: 14, fontWeight: 600, marginBottom: 10 }}>Saved Project Folders</h2>
                        <div className="artifact-grid">
                            {preservedWorkspaces.map(ws => (
                                <div className="artifact-card" key={ws.workspaceId} style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 10, cursor: 'default' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                                        <span className="artifact-icon"><Folder size={22} /></span>
                                        <span style={{ flex: 1, minWidth: 0 }}>
                                            <strong style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ws.title || 'Saved Project'}</strong>
                                            <small>Folder: projects/{ws.workspaceId.slice(0, 8)}…</small>
                                        </span>
                                    </div>
                                    <div style={{ display: 'flex', gap: 8 }}>
                                        <button type="button" className="primary-button" style={{ flex: 1, minHeight: 30, padding: '5px 10px', fontSize: 12 }} onClick={() => { props.onStop(); createChatFromWorkspace(ws); clearDraft(); setView('chat'); }}>
                                            Continue in new chat
                                        </button>
                                        <button type="button" className="secondary-button" style={{ minHeight: 30, padding: '5px 10px', fontSize: 12 }} onClick={() => deletePreservedWorkspace(ws.workspaceId)} aria-label={`Delete ${ws.title}`}>
                                            <Trash2 size={14} />
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}
                <div className="artifact-grid">{allArtifacts.map(artifact => <button className="artifact-card" key={`${artifact.chatId}-${artifact.id}`} onClick={() => { props.onStop(); if (!isIncognitoMode) switchToChat(artifact.chatId); setCurrentArtifactId(artifact.id); setIsArtifactOpen(true); }}><span className="artifact-icon"><Shapes size={24} /></span><span><strong>{artifact.title}</strong><small>{artifact.type}</small></span></button>)}</div>{!allArtifacts.length && !preservedWorkspaces.length && <div className="library-empty"><Shapes size={32} /><h2>A space for your ideas</h2><p>Generated documents, code, and interactive previews will appear here.</p><button className="secondary-button" onClick={newChat}>Start a conversation</button></div>}</section></div>}
            {view === 'plugins' && (
                <PluginsView
                    initialPluginId={requestedPluginId}
                    onConsumeInitialPlugin={() => setRequestedPluginId(null)}
                    onTryInChat={(plugin, customPrompt) => {
                        newChat();
                        const { flatSkills } = getAvailableSkillData();
                        const matchedSkill = flatSkills.find(s => s.pluginId === plugin.id || s.id === plugin.id);
                        if (matchedSkill && props.setSelectedSkills) {
                            props.setSelectedSkills([matchedSkill]);
                        }
                        props.setInput(customPrompt || `I have the ${plugin.name} plugin. Please walk me through what it can do.`);
                        requestAnimationFrame(() => inputRef.current?.focus());
                    }}
                />
            )}
            {view === 'projects' && <ProjectsView onStartProjectChat={(proj) => { if (proj.instructions) setCustomSystemPrompt(proj.instructions); newChat(); }} />}
        </main>
        <ArtifactPanel isOpen={isArtifactOpen} onClose={() => setIsArtifactOpen(false)} artifact={getArtifact(currentArtifactId)} />
        <SidePanel
            isOpen={sidePanelOpen}
            onClose={() => setSidePanelOpen(false)}
            previewRequest={previewRequest}
            skillFileRequest={skillFileRequest}
            onAddToChat={text => {
                props.setInput(prev => prev.trim() ? `${prev}\n${text}` : text);
                requestAnimationFrame(() => inputRef.current?.focus());
            }}
            onAttachImageToChat={dataUrl => {
                props.setSelectedImage(dataUrl);
                requestAnimationFrame(() => inputRef.current?.focus());
            }}
        />
        <SettingsModal isOpen={settingsOpen} onClose={() => setSettingsOpen(false)} onExample={example} onNavigate={navigate} onDataChange={() => { props.onStop(); clearDraft(); setView('chat'); follow.current = true; }} />
        <Dialog open={searchOpen} onClose={() => setSearchOpen(false)} title="Search chats" className="search-dialog"><div className="search-dialog-content"><label className="library-search"><Search size={19} /><input autoFocus value={query} onChange={event => setQuery(event.target.value)} placeholder="Search by title or message" aria-label="Search conversations" /></label><div className="search-results">{filteredChats.map(chat => <button key={chat.id} onClick={() => selectChat(chat.id)}><MessageSquare size={18} /><span>{chat.title}<small>{chat.messages.find(message => message.content.toLowerCase().includes(query.toLowerCase()))?.content.slice(0, 100)}</small></span></button>)}{!filteredChats.length && <p className="menu-note">{query ? 'No conversations found.' : 'No saved conversations yet.'}</p>}</div></div></Dialog>
        <Dialog open={renaming} onClose={() => setRenaming(false)} title="Rename chat" className="small-dialog"><form className="dialog-content" onSubmit={event => { event.preventDefault(); renameChat(currentChatId, newTitle); setRenaming(false); }}><label className="field-label" htmlFor="conversation-name">Chat name</label><input autoFocus id="conversation-name" value={newTitle} onChange={event => setNewTitle(event.target.value)} maxLength={120} /><div className="dialog-actions"><button type="button" className="secondary-button" onClick={() => setRenaming(false)}>Cancel</button><button className="primary-button" disabled={!newTitle.trim()}>Save</button></div></form></Dialog>
        <Dialog open={deleting} onClose={() => setDeleting(false)} title="Delete chat?" className="small-dialog"><div className="dialog-content"><p>This removes “{currentChat.title}” from your chat list. {props.isArtifactsEnabled ? 'Create artifacts is ON, so its project folder and generated files will remain saved in Artifacts.' : 'Create artifacts is OFF, so its project folder and files will also be removed.'}</p><div className="dialog-actions"><button className="secondary-button" onClick={() => setDeleting(false)}>Cancel</button><button className="danger-button" onClick={() => { props.onStop(); deleteChat(currentChatId, { keepArtifacts: props.isArtifactsEnabled }); setDeleting(false); }}>Delete chat</button></div></div></Dialog>
    </div>;
}
