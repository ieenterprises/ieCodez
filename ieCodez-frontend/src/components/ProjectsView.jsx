import { useState } from 'react';
import { FolderKanban, Plus, Search, ArrowUpDown, Trash2, MessageSquarePlus } from 'lucide-react';
import { Dialog } from './Dialog';
import { loadProjects, saveProjects } from '../lib/plugins';

export function ProjectsView({ onStartProjectChat }) {
    const [projects, setProjects] = useState(() => loadProjects());
    const [query, setQuery] = useState('');
    const [showSearch, setShowSearch] = useState(false);
    const [sortNewest, setSortNewest] = useState(true);
    const [creating, setCreating] = useState(false);
    const [name, setName] = useState('');
    const [description, setDescription] = useState('');
    const [instructions, setInstructions] = useState('');

    const visible = projects
        .filter(p => !query.trim() || `${p.name} ${p.description}`.toLowerCase().includes(query.toLowerCase()))
        .sort((a, b) => sortNewest ? b.createdAt - a.createdAt : a.name.localeCompare(b.name));

    const createProject = (e) => {
        e.preventDefault();
        if (!name.trim()) return;
        const next = [{
            id: `proj-${Date.now()}`,
            name: name.trim(),
            description: description.trim(),
            instructions: instructions.trim(),
            createdAt: Date.now(),
        }, ...projects];
        setProjects(next);
        saveProjects(next);
        setCreating(false);
        setName('');
        setDescription('');
        setInstructions('');
    };

    const removeProject = (id) => {
        const next = projects.filter(p => p.id !== id);
        setProjects(next);
        saveProjects(next);
    };

    return (
        <div className="library-scroller">
            <section className="chat-library projects-page">
                <header>
                    <h1>Projects</h1>
                    <div className="projects-header-actions">
                        <button type="button" className="icon-button" aria-label="Search projects" onClick={() => setShowSearch(s => !s)}><Search size={17} /></button>
                        <button type="button" className="icon-button" aria-label="Sort projects" title={sortNewest ? 'Newest first' : 'A-Z'} onClick={() => setSortNewest(s => !s)}><ArrowUpDown size={17} /></button>
                        <button type="button" className="plugins-add-btn" onClick={() => setCreating(true)}><Plus size={15} />New project</button>
                    </div>
                </header>

                {showSearch && (
                    <label className="library-search">
                        <Search size={16} />
                        <input autoFocus value={query} onChange={e => setQuery(e.target.value)} placeholder="Filter projects..." aria-label="Filter projects" />
                    </label>
                )}

                {visible.length > 0 ? (
                    <div className="projects-grid">
                        {visible.map(proj => (
                            <div key={proj.id} className="project-card">
                                <div className="project-card-top">
                                    <strong>{proj.name}</strong>
                                    <button type="button" className="icon-button" aria-label={`Delete ${proj.name}`} onClick={() => removeProject(proj.id)}><Trash2 size={14} /></button>
                                </div>
                                <p>{proj.description || 'No description'}</p>
                                <div className="project-card-footer">
                                    <small>{new Date(proj.createdAt).toLocaleDateString()}</small>
                                    <button type="button" className="secondary-button" onClick={() => onStartProjectChat?.(proj)}>
                                        <MessageSquarePlus size={14} />Open chat
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                ) : (
                    <div className="library-empty projects-empty">
                        <FolderKanban size={36} />
                        <h2>Looking to start a project?</h2>
                        <p>Upload materials, set custom instructions, and organize conversations in one space.</p>
                        <button type="button" className="secondary-button" onClick={() => setCreating(true)}>New project</button>
                    </div>
                )}
            </section>

            <Dialog open={creating} onClose={() => setCreating(false)} title="Create a project" className="small-dialog">
                <form className="dialog-content" onSubmit={createProject}>
                    <label className="field-label" htmlFor="proj-name">What are you working on?</label>
                    <input id="proj-name" autoFocus value={name} onChange={e => setName(e.target.value)} placeholder="Name your project" required />
                    <label className="field-label" htmlFor="proj-desc">What are you trying to achieve?</label>
                    <textarea id="proj-desc" rows={3} value={description} onChange={e => setDescription(e.target.value)} placeholder="Describe your project, goals, subject, etc..." />
                    <div className="dialog-actions">
                        <button type="button" className="secondary-button" onClick={() => setCreating(false)}>Cancel</button>
                        <button type="submit" className="primary-button">Create project</button>
                    </div>
                </form>
            </Dialog>
        </div>
    );
}
