import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { vscDarkPlus, oneLight } from 'react-syntax-highlighter/dist/esm/styles/prism';
import { Copy, Check, Code, ArrowUpRight, Download, Pencil, ThumbsUp, ThumbsDown, FileText, RefreshCw, ChevronDown, ChevronRight, Plug } from 'lucide-react';
import { useChat } from '../context/ChatContext';
import { useTheme } from '../context/ThemeContext';
import { CitationDisplay } from './CitationDisplay';
import { ThinkingDisplay } from './ThinkingDisplay';
import { downloadText } from '../lib/chat-ui';
import { BRIDGE_HTTP } from '../lib/plugins';

function toPreviewRelPath(rawPath, workspaceId = '') {
    let p = String(rawPath || '').trim().replace(/^['"]|['"]$/g, '');
    if (!p) return '';
    p = p.replace(/^\/data\/projects\//i, 'projects/').replace(/^\/app\/ieCodez\//i, '').replace(/^\/app\//i, '').replace(/^\/data\/engines\//i, 'engines/').replace(/^\/tmp\//i, 'tmp/');
    p = p.replace(/^[a-zA-Z]:[\\/][^\\/]+[\\/][^\\/]+[\\/]/, '');
    p = p.replace(/^\/+/, '');
    if (workspaceId && p && !/^(projects|engines|tmp)\//i.test(p)) {
        return `projects/${workspaceId}/${p}`;
    }
    return p;
}

function extractCreatedFiles(toolEvents = [], workspaceId = '') {
    const seen = new Map();
    const addFile = (raw) => {
        const rel = toPreviewRelPath(raw, workspaceId);
        if (!rel || rel.startsWith('.claude/') || rel.includes('..') || rel.length > 220) return;
        const name = rel.split('/').pop() || rel;
        if (!name || !name.includes('.')) return;
        if (!seen.has(rel)) seen.set(rel, { relPath: rel, name });
    };
    for (const ev of toolEvents) {
        if (!ev || ev.status === 'error') continue;
        const toolName = String(ev.name || '').toLowerCase();
        let args = {};
        try { args = JSON.parse(ev.argumentsJson || '{}'); } catch { args = {}; }
        if (toolName === 'write' || toolName === 'edit' || toolName === 'notebookedit') {
            addFile(args.file_path || args.path || args.target_file);
        } else if (toolName === 'bash') {
            const cmd = String(args.command || '');
            for (const m of cmd.matchAll(/(?:--out|--write-media|-o)\s+([^\s;&|"'`]+|["'][^"']+["'])/g)) {
                addFile(m[1]);
            }
            const out = String(ev.output || '');
            for (const m of out.matchAll(/Generated\s+([^\s\r\n]+)\s+using\b/g)) {
                addFile(m[1]);
            }
        }
    }
    return [...seen.values()];
}

function CopyButton({ text, label = 'Copy', className = '' }) {
    const [state, setState] = useState('idle');
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(text);
            setState('copied');
        } catch {
            setState('unavailable');
        }
        setTimeout(() => setState('idle'), 2000);
    };
    return <button className={className} onClick={copy} aria-label={state === 'copied' ? 'Copied' : label} title={state === 'unavailable' ? 'Clipboard unavailable in this browser' : label}>
        {state === 'copied' ? <Check size={15} /> : <Copy size={15} />}<span>{state === 'copied' ? 'Copied' : state === 'unavailable' ? 'Copy unavailable' : label}</span>
    </button>;
}

function CodeBlock({ children }) {
    const { isDarkMode } = useTheme();
    const child = Array.isArray(children) ? children[0] : children;
    const language = /language-([\w+-]+)/.exec(child?.props?.className || '')?.[1] || 'text';
    const code = String(child?.props?.children || '').replace(/\n$/, '');
    return <div className="code-block"><div className="code-heading">{language !== 'text' ? <span>{language}</span> : <span />}<div><button aria-label="Download code" title="Download code" onClick={() => downloadText(`snippet.${language === 'text' ? 'txt' : language}`, code, 'text/plain')}><Download size={14} /></button><CopyButton text={code} label="Copy code" /></div></div>
        <SyntaxHighlighter language={language} style={isDarkMode ? vscDarkPlus : oneLight} PreTag="div" customStyle={{ margin: 0, background: 'transparent', padding: '18px 20px', fontSize: '13px', lineHeight: 1.65 }} codeTagProps={{ style: { fontFamily: 'var(--font-mono)' } }}>{code}</SyntaxHighlighter>
    </div>;
}

function isPreviewLink(href) {
    if (!href) return false;
    return /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(href)
        || /\/preview\//i.test(href)
        || /^(\.?\/)?[\w\-./]+\.(html?|mp4|webm|svg)(\?.*)?$/i.test(href);
}

export function MarkdownContent({ content }) {
    const { openInSidePanel } = useChat();
    const components = {
        pre: CodeBlock,
        code: ({ children }) => <code>{children}</code>,
        a: ({ href, children }) => {
            if (isPreviewLink(href)) {
                return (
                    <a
                        href={href}
                        onClick={(e) => {
                            e.preventDefault();
                            openInSidePanel(href);
                        }}
                    >
                        {children}
                    </a>
                );
            }
            return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
        },
        table: ({ children }) => <div className="markdown-table"><table>{children}</table></div>,
        img: ({ src, alt }) => <img src={src} alt={alt || 'Image in response'} loading="lazy" />
    };
    return <div className="oc-markdown"><ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>{content || ''}</ReactMarkdown></div>;
}

export function ChatMessage({ message, onEdit, onRetry, onOpenPlugin, streaming = false }) {
    const isUser = message.role === 'user';
    const [feedback, setFeedback] = useState(null);
    const [turnStatusOpen, setTurnStatusOpen] = useState(true);
    const [toolAccordionOpen, setToolAccordionOpen] = useState(false);
    const [expandedToolIds, setExpandedToolIds] = useState({});
    const [expandedRawToolIds, setExpandedRawToolIds] = useState({});
    const toolEvents = Array.isArray(message.metadata?.toolEvents) ? message.metadata.toolEvents : [];
    const { currentChat, setCurrentArtifactId, setIsArtifactOpen, openSkillInSidePanel, openInSidePanel } = useChat();
    const createdFiles = !isUser ? extractCreatedFiles(toolEvents, currentChat?.workspaceId || currentChat?.id || '') : [];
    const userSkills = message.metadata?.skills || [];
    const usedSkills = message.metadata?.usedSkills || [];
    const segments = [];
    const pattern = /:::artifact\{id="([^"]+)" title="([^"]+)" type="([^"]+)"\}/g;
    let previous = 0;
    for (const match of message.content.matchAll(pattern)) {
        if (match.index > previous) segments.push(<MarkdownContent key={`text-${previous}`} content={message.content.slice(previous, match.index)} />);
        segments.push(<button key={`artifact-${match.index}`} className="artifact-card" onClick={() => { setCurrentArtifactId(match[1]); setIsArtifactOpen(true); }}>
            <span className="artifact-icon"><Code size={21} /></span><span><strong>{match[2]}</strong><small>Click to open</small></span><ArrowUpRight size={17} />
        </button>);
        previous = match.index + match[0].length;
    }
    if (previous < message.content.length || !segments.length) segments.push(<MarkdownContent key={`text-${previous}`} content={message.content.slice(previous)} />);
    return <article className={`oc-message ${isUser ? 'message-user' : 'message-assistant'} ${streaming ? 'is-streaming' : ''}`} aria-label={isUser ? 'Your message' : 'ieCodez response'}>
        <div className="message-body">
            {!!message.images?.length && <div className="message-images">{message.images.map((image, index) => <img key={index} src={image.dataUrl} alt={image.name || 'Attached image'} />)}</div>}
            {!!message.metadata?.attachments?.length && <div className="message-files">{message.metadata.attachments.map((file, index) => <span key={index}><FileText size={16} />{file.name}</span>)}</div>}
            {!isUser && usedSkills.length > 0 && (
                <div className="turn-status" data-testid="TurnStatus">
                    <button type="button" className="turn-status-toggle" aria-expanded={turnStatusOpen} onClick={() => setTurnStatusOpen(o => !o)}>
                        <span>{usedSkills.length === 1 ? `Read the ${usedSkills[0].name || usedSkills[0].slug} skill` : `Read ${usedSkills.length} skills`}</span>
                        {turnStatusOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    </button>
                    {turnStatusOpen && (
                        <div className="turn-status-rows">
                            {usedSkills.map(skill => (
                                <div key={skill.id} className="turn-status-row">
                                    <Plug size={13} />
                                    <span>Read instructions for {skill.name || skill.slug}</span>
                                    <button type="button" className="turn-status-file-btn" onClick={() => openSkillInSidePanel(skill)}>
                                        <FileText size={13} /><span>SKILL.md</span>
                                    </button>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}
            {!isUser && toolEvents.length > 0 && (
                <div className="turn-status">
                    <button type="button" className="turn-status-toggle" aria-expanded={toolAccordionOpen} onClick={() => setToolAccordionOpen(o => !o)}>
                        <span>Used {toolEvents.length} {toolEvents.length === 1 ? 'tool' : 'tools'}</span>
                        {toolAccordionOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    </button>
                    {toolAccordionOpen && (
                        <div className="turn-status-rows">
                            {toolEvents.map((ev, idx) => {
                                const key = ev.id || `${ev.name}-${idx}`;
                                const isOpen = Boolean(expandedToolIds[key]);
                                const isRaw = Boolean(expandedRawToolIds[key]);
                                return (
                                    <div key={key} className="tool-event-item">
                                        <button type="button" className="turn-status-row tool-event-toggle" onClick={() => setExpandedToolIds(p => ({ ...p, [key]: !isOpen }))}>
                                            <Plug size={13} />
                                            <span>{ev.name}</span>
                                            <span className={`connector-status-pill ${ev.status === 'error' ? 'is-disconnected' : 'is-connected'}`}>{ev.status || 'done'}</span>
                                            {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                                        </button>
                                        {isOpen && (
                                            <div className="tool-event-detail">
                                                <div className="tool-event-box">
                                                    <small>Request</small>
                                                    <pre>{ev.argumentsJson || '{}'}</pre>
                                                </div>
                                                {ev.output && (
                                                    <div>
                                                        <button type="button" className="text-button" onClick={() => setExpandedRawToolIds(p => ({ ...p, [key]: !isRaw }))}>
                                                            {isRaw ? '▾ Raw data' : '▸ Raw data'}
                                                        </button>
                                                        {isRaw && (
                                                            <div className="tool-event-box"><pre>{ev.output.slice(0, 4000)}</pre></div>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            )}
            {!isUser && message.metadata?.thinking?.trim() && <ThinkingDisplay thinking={message.metadata.thinking} duration={message.metadata.duration} isStreaming={streaming && !message.content?.trim()} />}
            {!isUser && Array.isArray(message.metadata?.mcpApps) && message.metadata.mcpApps.map(app => (
                <div key={app.id} className="mcp-app-card">
                    <div className="mcp-app-card-head">
                        <div className="mcp-app-card-title">
                            <Plug size={15} />
                            <span>{app.serverName || 'Connector'}</span>
                        </div>
                        <span className="plugins-subtext" title={app.toolName || 'Interactive MCP App'}>ⓘ</span>
                    </div>
                    <iframe
                        className="mcp-app-iframe"
                        title={`${app.serverName || 'MCP'} embed`}
                        sandbox="allow-scripts allow-same-origin"
                        srcDoc={app.html}
                    />
                </div>
            ))}
            {isUser ? (
                <p className="user-text">
                    {userSkills.length > 0 && (
                        <span className="user-skill-chips">
                            {userSkills.map(skill => (
                                <button key={skill.id} type="button" className="message-skill-chip" onClick={() => onOpenPlugin?.(skill)}>
                                    <span className="skill-slash">/</span><span>{skill.slug}</span>
                                </button>
                            ))}
                        </span>
                    )}
                    {message.content}
                </p>
            ) : segments}
            {!isUser && createdFiles.length > 0 && (
                <div className="chat-created-files" aria-label="Created files">
                    <span className="chat-created-files-label">Files</span>
                    <div className="chat-created-files-list">
                        {createdFiles.map(f => {
                            const fileUrl = `${BRIDGE_HTTP}/preview/${encodeURI(f.relPath)}`;
                            return (
                                <span key={f.relPath} className="chat-created-file-pill">
                                    <button
                                        type="button"
                                        className="chat-created-file-open"
                                        title={`Open ${f.relPath} in Side Panel`}
                                        onClick={() => openInSidePanel(fileUrl)}
                                    >
                                        <FileText size={13} />
                                        <span>{f.name}</span>
                                    </button>
                                    <a
                                        className="chat-created-file-dl"
                                        href={fileUrl}
                                        download={f.name}
                                        title={`Download ${f.name}`}
                                        aria-label={`Download ${f.name}`}
                                    >
                                        <Download size={12} />
                                    </a>
                                </span>
                            );
                        })}
                    </div>
                </div>
            )}
            {!isUser && !!message.metadata?.searchSources?.length && <CitationDisplay sources={message.metadata.searchSources} searchQuery={message.metadata.searchQuery} />}
        </div>
        {!streaming && <div className="message-actions">
            {!isUser && <img className="response-mark" src="/iecodez-logo.png" alt="" style={{ borderRadius: '50%' }} />}
            <CopyButton text={message.content} label="Copy message" className="icon-button action-copy" />
            {isUser && onEdit && <button className="icon-button" aria-label="Edit and resend message" title="Edit and resend" onClick={() => onEdit(message.content)}><Pencil size={15} /></button>}
            {!isUser && <>
                <button className={`icon-button ${feedback === 'up' ? 'is-selected' : ''}`} aria-label="Mark helpful (local only)" aria-pressed={feedback === 'up'} title="Helpful — saved for this session only" onClick={() => setFeedback(feedback === 'up' ? null : 'up')}><ThumbsUp size={15} /></button>
                <button className={`icon-button ${feedback === 'down' ? 'is-selected' : ''}`} aria-label="Mark unhelpful (local only)" aria-pressed={feedback === 'down'} title="Not helpful — saved for this session only" onClick={() => setFeedback(feedback === 'down' ? null : 'down')}><ThumbsDown size={15} /></button>
                {onRetry && <button className="icon-button" aria-label="Retry response" title="Retry" onClick={onRetry}><RefreshCw size={15} /></button>}
            </>}
        </div>}
    </article>;
}
