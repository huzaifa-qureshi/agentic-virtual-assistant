import { useEffect, useState } from 'react';
import { FileText, FolderOpen, Plus, Trash2 } from 'lucide-react';
import { api, type DocInfo, type Project } from '../api';
import { useStore } from '../store';
import { cx } from '../util';
import { Dialog, Empty } from '../components/ui';

export function ProjectDocs({ project }: { project: Project }) {
  const s = useStore();
  const [docs, setDocs] = useState<DocInfo[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [content, setContent] = useState('');
  const [saved, setSaved] = useState('');
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const load = () => api.docs(project.id).then(setDocs, () => setDocs([]));
  useEffect(() => {
    load();
  }, [project.id, s.revision]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!current && docs[0]) setCurrent(docs[0].name);
  }, [docs, current]);

  useEffect(() => {
    if (!current) return;
    let cancelled = false;
    api.readDoc(project.id, current).then(
      (r) => {
        if (cancelled) return;
        // Don't clobber unsaved local edits when the file changes underneath.
        setContent((c) => (c === saved || !c ? r.content : c));
        setSaved(r.content);
      },
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [current, project.id, s.revision]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    if (!current || content === saved) return;
    try {
      await api.writeDoc(project.id, current, content);
      setSaved(content);
    } catch (e) {
      s.toast(e instanceof Error ? e.message : String(e), 'error');
    }
  };

  const create = async () => {
    const raw = newName.trim();
    if (!raw) return;
    const name = /\.(md|txt)$/i.test(raw) ? raw : `${raw.replace(/\s+/g, '-').toLowerCase()}.md`;
    try {
      await api.writeDoc(project.id, name, `# ${raw.replace(/\.(md|txt)$/i, '')}\n\n`);
      setCreating(false);
      setNewName('');
      await load();
      setSaved('');
      setContent('');
      setCurrent(name);
    } catch (e) {
      s.toast(e instanceof Error ? e.message : String(e), 'error');
    }
  };

  return (
    <div className="docs">
      <aside className="docs-list">
        <div className="docs-list-head">
          <span className="field-label">Documents</span>
          <button className="icon-btn xs" title="New document" onClick={() => setCreating(true)}>
            <Plus size={14} />
          </button>
        </div>
        {docs.map((d) => (
          <button
            key={d.name}
            className={cx('doc-item', d.name === current && 'on')}
            onClick={async () => {
              await save();
              setSaved('');
              setContent('');
              setCurrent(d.name);
            }}
          >
            <FileText size={14} />
            <span className="ellipsis">{d.title}</span>
          </button>
        ))}
        {!docs.length && <p className="muted small">No docs yet.</p>}
        {s.app?.mode !== 'browser' && (
          <button className="btn text small docs-open" onClick={() => api.open('folder', `${s.app?.workspace?.path}\\projects\\${project.id}\\docs`).catch((e) => s.toast(e.message, 'error'))}>
            <FolderOpen size={13} /> Open folder
          </button>
        )}
      </aside>
      <div className="docs-editor">
        {current ? (
          <>
            <div className="docs-editor-head">
              <span className="mono small muted">{current}</span>
              <span className="grow" />
              <span className="small muted">{content === saved ? 'Saved' : 'Unsaved'}</span>
              <button className="btn tonal small" disabled={content === saved} onClick={save}>
                Save
              </button>
              <button className="icon-btn xs" title="Delete document" onClick={() => setConfirmDelete(true)}>
                <Trash2 size={13} />
              </button>
            </div>
            <textarea
              className="doc-text"
              value={content}
              onChange={(e) => setContent(e.target.value)}
              onBlur={save}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                  e.preventDefault();
                  save();
                }
              }}
              spellCheck
            />
          </>
        ) : (
          <Empty icon={<FileText size={28} />} title="Project docs">
            Specs, decisions and context live here as Markdown files that Claude Code and Codex can read.
            <div style={{ marginTop: 12 }}>
              <button className="btn filled" onClick={() => setCreating(true)}>
                <Plus size={14} /> New document
              </button>
            </div>
          </Empty>
        )}
      </div>
      {creating && (
        <Dialog title="New document" onClose={() => setCreating(false)} width={400}>
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              create();
            }}
          >
            <input className="input" autoFocus placeholder="Architecture" value={newName} onChange={(e) => setNewName(e.target.value)} />
            <div className="dialog-actions">
              <button type="button" className="btn text" onClick={() => setCreating(false)}>
                Cancel
              </button>
              <button className="btn filled" disabled={!newName.trim()}>
                Create
              </button>
            </div>
          </form>
        </Dialog>
      )}
      {confirmDelete && current && (
        <Dialog title={`Delete ${current}?`} onClose={() => setConfirmDelete(false)} width={400}>
          <p className="muted">It moves to the workspace trash (.va/trash/docs).</p>
          <div className="dialog-actions">
            <button className="btn text" onClick={() => setConfirmDelete(false)}>
              Cancel
            </button>
            <button
              className="btn danger"
              onClick={async () => {
                await api.deleteDoc(project.id, current).catch((e) => s.toast(e.message, 'error'));
                setConfirmDelete(false);
                setCurrent(null);
                setContent('');
                setSaved('');
                load();
              }}
            >
              Delete
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
