import { useEffect, useRef, useState } from 'react';
import { Check, ChevronsUpDown, LayoutGrid, Pencil, Plus, Trash2 } from 'lucide-react';
import { useStore } from '../store';
import { navigate } from '../router';
import { setFocusProject } from '../focus';
import { projectVars } from '../theme';
import { cx } from '../util';

/** Breadcrumb space picker: All projects, or one space (Clients, Company, Personal...). */
export function SpaceSwitcher() {
  const s = useStore();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [newName, setNewName] = useState('');
  const [adding, setAdding] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const current = s.spaces.find((x) => x.id === s.spaceId);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !(e.target as HTMLElement)?.closest?.('.menu-input') && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      setEditing(null);
      setConfirm(null);
      setNewName('');
      setAdding(false);
    }
  }, [open]);

  const count = (id: string | null) => s.allProjects.filter((p) => p.status !== 'archived' && (id === null || p.spaceId === id)).length;
  const pick = (id: string | null) => {
    s.setSpace(id);
    setOpen(false);
    // Picking "All projects" or a space leaves any project and opens the projects overview for it.
    setFocusProject(null);
    navigate('/projects');
  };
  const create = async () => {
    const n = newName.trim();
    if (!n) return;
    const sp = await s.createSpace(n);
    if (sp) {
      setAdding(false);
      setNewName('');
      pick(sp.id);
    }
  };
  const rename = (id: string) => {
    if (draft.trim()) s.renameSpace(id, draft.trim());
    setEditing(null);
  };

  return (
    <div className="space-switch" ref={ref}>
      <button className={cx('crumb', open && 'open')} onClick={() => setOpen((o) => !o)}>
        {current ? <span className="crumb-dot project" style={projectVars(current.color, s.dark)} /> : <span className="crumb-dot" />}
        {current?.name ?? s.app?.workspace?.name ?? 'Workspace'}
        <ChevronsUpDown size={13} className="crumb-chev" />
      </button>
      {open && (
        <div className="menu space-menu" role="menu">
          <button className={cx('menu-item', !s.spaceId && 'on')} onClick={() => pick(null)}>
            <LayoutGrid size={14} />
            <span className="grow">All projects</span>
            <span className="menu-count">{count(null)}</span>
            {!s.spaceId && <Check size={14} />}
          </button>
          {s.spaces.length > 0 && <div className="menu-sep" />}
          {s.spaces.map((sp) =>
            editing === sp.id ? (
              <form
                key={sp.id}
                className="menu-item editing"
                onSubmit={(e) => {
                  e.preventDefault();
                  rename(sp.id);
                }}
              >
                <span className="space-dot" style={projectVars(sp.color, s.dark)} />
                <input className="menu-input" autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={() => rename(sp.id)} />
              </form>
            ) : (
              <div key={sp.id} className={cx('menu-item', s.spaceId === sp.id && 'on')} role="menuitem" onClick={() => pick(sp.id)}>
                <span className="space-dot" style={projectVars(sp.color, s.dark)} />
                <span className="grow ellipsis">{sp.name}</span>
                {confirm === sp.id ? (
                  <button
                    className="menu-confirm"
                    onClick={(e) => {
                      e.stopPropagation();
                      s.deleteSpace(sp.id);
                      setConfirm(null);
                    }}
                  >
                    Delete
                  </button>
                ) : (
                  <>
                    <span className="menu-count">{count(sp.id)}</span>
                    <span className="menu-acts">
                      <button
                        className="icon-btn xs"
                        title="Rename"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDraft(sp.name);
                          setEditing(sp.id);
                        }}
                      >
                        <Pencil size={12} />
                      </button>
                      <button
                        className="icon-btn xs"
                        title="Delete space (projects stay)"
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirm(sp.id);
                        }}
                      >
                        <Trash2 size={12} />
                      </button>
                    </span>
                    {s.spaceId === sp.id && <Check size={14} />}
                  </>
                )}
              </div>
            ),
          )}
          <div className="menu-sep" />
          {adding ? (
            <form
              className="menu-item new editing"
              onSubmit={(e) => {
                e.preventDefault();
                create();
              }}
            >
              <Plus size={14} />
              <input
                className="menu-input"
                autoFocus
                placeholder="Space name, e.g. Clients"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setAdding(false);
                    setNewName('');
                  }
                }}
              />
              <button type="submit" className="menu-add" disabled={!newName.trim()}>
                Add
              </button>
            </form>
          ) : (
            <button className="menu-item new" onClick={() => setAdding(true)}>
              <Plus size={14} />
              <span className="grow">New space</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
