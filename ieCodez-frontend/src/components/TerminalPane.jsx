import { useEffect, useRef, useState } from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';

const TERM_WS_URL = 'ws://127.0.0.1:3001/terminal';

export function TerminalPane() {
    const [entries, setEntries] = useState([
        { id: 'banner', kind: 'meta', text: 'Windows PowerShell\nConnecting to local shell...\n\n' }
    ]);
    const [cwd, setCwd] = useState('C:\\Users\\hp\\Downloads\\Claude code');
    const [shellName, setShellName] = useState('powershell.exe');
    const [connected, setConnected] = useState(false);
    const [line, setLine] = useState('');
    const [cursor, setCursor] = useState(0);
    const [history, setHistory] = useState([]);
    const [histIdx, setHistIdx] = useState(-1);

    const wsRef = useRef(null);
    const scrollerRef = useRef(null);

    useEffect(() => {
        const ws = new WebSocket(TERM_WS_URL);
        wsRef.current = ws;

        ws.addEventListener('open', () => setConnected(true));

        ws.addEventListener('message', (event) => {
            let msg;
            try {
                msg = JSON.parse(event.data);
            } catch {
                return;
            }
            if (msg.type === 'ready') {
                if (msg.cwd) setCwd(msg.cwd);
                if (msg.shell) setShellName(msg.shell);
                setEntries([
                    { id: `ready-${Date.now()}`, kind: 'meta', text: `Windows PowerShell\n${msg.shell || 'powershell.exe'} — ready\n\n` }
                ]);
            } else if (msg.type === 'stdout' && msg.text) {
                setEntries(prev => [...prev, { id: `out-${Date.now()}-${Math.random()}`, kind: 'stdout', text: msg.text }]);
            } else if (msg.type === 'stderr' && msg.text) {
                setEntries(prev => [...prev, { id: `err-${Date.now()}-${Math.random()}`, kind: 'stderr', text: msg.text }]);
            } else if (msg.type === 'exit') {
                setEntries(prev => [...prev, { id: `exit-${Date.now()}`, kind: 'meta', text: `\n[Process exited with code ${msg.code}]\n` }]);
            }
        });

        ws.addEventListener('error', () => {
            setConnected(false);
            setEntries(prev => [...prev, { id: `ws-err-${Date.now()}`, kind: 'stderr', text: '\nCould not connect to terminal bridge at ws://127.0.0.1:3001/terminal.\n' }]);
        });

        ws.addEventListener('close', () => setConnected(false));

        return () => {
            try { ws.close(); } catch { /* ignore */ }
        };
    }, []);

    useEffect(() => {
        const el = scrollerRef.current;
        if (el) el.scrollTop = el.scrollHeight;
    }, [entries, line]);

    useEffect(() => {
        scrollerRef.current?.focus();
    }, []);

    const submitCommand = () => {
        const cmd = line;
        setLine('');
        setCursor(0);
        setHistIdx(-1);

        if (cmd.trim() === 'cls' || cmd.trim() === 'clear') {
            setEntries([]);
            return;
        }

        if (cmd.trim()) {
            setHistory(prev => [cmd, ...prev.slice(0, 49)]);
        }

        setEntries(prev => [
            ...prev,
            { id: `cmd-${Date.now()}-${Math.random()}`, kind: 'prompt', text: `PS ${cwd}> ${cmd}\n` }
        ]);

        if (wsRef.current?.readyState === WebSocket.OPEN) {
            wsRef.current.send(JSON.stringify({ type: 'input', text: `${cmd}\n` }));
        }
    };

    const handleKeyDown = (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
            e.preventDefault();
            setEntries([]);
            return;
        }
        if (e.ctrlKey || e.metaKey || e.altKey) return;

        if (e.key === 'Enter') {
            e.preventDefault();
            submitCommand();
        } else if (e.key === 'Backspace') {
            e.preventDefault();
            if (cursor > 0) {
                setLine(prev => prev.slice(0, cursor - 1) + prev.slice(cursor));
                setCursor(c => c - 1);
            }
        } else if (e.key === 'Delete') {
            e.preventDefault();
            if (cursor < line.length) {
                setLine(prev => prev.slice(0, cursor) + prev.slice(cursor + 1));
            }
        } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            setCursor(c => Math.max(0, c - 1));
        } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            setCursor(c => Math.min(line.length, c + 1));
        } else if (e.key === 'Home') {
            e.preventDefault();
            setCursor(0);
        } else if (e.key === 'End') {
            e.preventDefault();
            setCursor(line.length);
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (!history.length) return;
            const next = Math.min(history.length - 1, histIdx + 1);
            const val = history[next] || '';
            setHistIdx(next);
            setLine(val);
            setCursor(val.length);
        } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (histIdx <= 0) {
                setHistIdx(-1);
                setLine('');
                setCursor(0);
                return;
            }
            const next = histIdx - 1;
            const val = history[next] || '';
            setHistIdx(next);
            setLine(val);
            setCursor(val.length);
        } else if (e.key.length === 1) {
            e.preventDefault();
            setLine(prev => prev.slice(0, cursor) + e.key + prev.slice(cursor));
            setCursor(c => c + 1);
        }
    };

    const handlePaste = (e) => {
        const text = e.clipboardData?.getData('text');
        if (!text) return;
        e.preventDefault();
        const singleLine = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean).join('; ');
        setLine(prev => prev.slice(0, cursor) + singleLine + prev.slice(cursor));
        setCursor(c => c + singleLine.length);
    };

    const restartShell = () => {
        if (wsRef.current?.readyState === WebSocket.OPEN) {
            wsRef.current.send(JSON.stringify({ type: 'restart' }));
        }
    };

    const beforeCursor = line.slice(0, cursor);
    const atCursor = line[cursor] || ' ';
    const afterCursor = line.slice(cursor + 1);

    return (
        <div className="ag-terminal-pane">
            <div className="ag-terminal-header">
                <span className="ag-terminal-title">{shellName}</span>
                <div className="ag-terminal-actions">
                    <span className={`ag-terminal-dot ${connected ? 'is-online' : ''}`} title={connected ? 'Connected' : 'Disconnected'} />
                    <button type="button" className="icon-button" aria-label="Clear terminal" title="Clear" onClick={() => { setEntries([]); scrollerRef.current?.focus(); }}>
                        <Trash2 size={14} />
                    </button>
                    <button type="button" className="icon-button" aria-label="Restart shell" title="Restart shell" onClick={() => { restartShell(); scrollerRef.current?.focus(); }}>
                        <RotateCcw size={14} />
                    </button>
                </div>
            </div>

            <div
                ref={scrollerRef}
                className="ag-terminal-output"
                tabIndex={0}
                role="textbox"
                aria-label="Interactive terminal"
                onKeyDown={handleKeyDown}
                onPaste={handlePaste}
                onClick={() => scrollerRef.current?.focus()}
            >
                {entries.map(entry => (
                    <span key={entry.id} className={`ag-term-line is-${entry.kind}`}>{entry.text}</span>
                ))}
                <span className="ag-term-inline-prompt">
                    <span className="ag-term-cwd">PS {cwd}&gt; </span>
                    <span>{beforeCursor}</span>
                    <span className="ag-term-cursor">{atCursor}</span>
                    <span>{afterCursor}</span>
                </span>
            </div>
        </div>
    );
}
