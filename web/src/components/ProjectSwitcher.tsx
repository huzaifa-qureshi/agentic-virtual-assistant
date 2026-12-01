import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronsUpDown, LayoutGrid, Search } from 'lucide-react';
import type { Project } from '../api';
import { useStore } from '../store';
import { navigate, useLocation } from '../router';
import { setFocusProject } from '../focus';
import { projectVars } from '../theme';
import { cx } from '../util';

/**
 * Breadcrumb project picker, next to the space picker. Switching keeps you on the same
 * view: a project's page, its task board, or the timer for it.
 */
export function ProjectSwitcher({ current }: { current: Project }) {
  const s = useStore();
  const { parts } = useLocation();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const section = parts[0];

  useEffect(() => {
    if (!open) return setQ('');
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const openCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of s.tasks) if (t.status !== 'done') m.set(t.projectId, (m.get(t.projectId) ?? 0) + 1);
    return m;
  }, [s.tasks]);

  // Active first, then paused; archived only if it's the one you're in.
  const rank = (p: Project) => (p.status === 'active' ? 0 : p.status === 'paused' ? 1 : 2);
  const list = s.projects
    .filter((p) => p.status !== 'archived' || p.id === current.id)
    .filter((p) => !q.trim() || `${p.name} ${p.key}`.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => rank(a) - rank(b));

  const pick = (id: string) => {
    setOpen(false);
    const enc = encodeURIComponent(id);
    if (section === 'tasks') navigate(`/tasks/${enc}`);
    else if (section === 'timer') navigate(`/timer?project=${enc}`);
    else if (section === 'projects') navigate(`/projects/${enc}`);
    else setFocusProject(id); // Today, Settings: stay here, just switch project
  };
  const leave = () => {
    setOpen(false);
    setFocusProject(null);
    if (section === 'projects' || section === 'tasks' || section === 'timer') navigate(`/${section}`);
  };

  return (
    <div className="space-switch" ref={ref}>
      <button className={cx('crumb', open && 'open')} style={projectVars(current.color, s.dark)} onClick={() => setOpen((o) => !o)} title="Switch project">
        <span className="crumb-dot project" />
        {current.name}
        <ChevronsUpDown size={13} className="crumb-chev" />
      </button>
      {open && (
        <div className="menu space-menu project-menu" role="menu">
          <button className="menu-item" onClick={leave}>
            <LayoutGrid size={14} />
            <span className="grow">All projects</span>
          </button>
          <div className="menu-sep" />
          {s.projects.length > 7 && (
            <label className="menu-item menu-search">
              <Search size={13} />
              <input className="menu-input" autoFocus placeholder="Find a project" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && list[0] && pick(list[0].id)} />
            </label>
          )}
          <div className="project-menu-list">
            {list.map((p) => (
              <button key={p.id} className={cx('menu-item', p.id === current.id && 'on', p.status !== 'active' && 'dim')} style={projectVars(p.color, s.dark)} onClick={() => pick(p.id)}>
                <span className="space-dot project-dot" />
                <span className="grow ellipsis">{p.name}</span>
                {p.status === 'paused' && <span className="menu-count">paused</span>}
                {p.status === 'active' && <span className="menu-count" title="Open tasks">{openCount.get(p.id) || ''}</span>}
                {p.id === current.id && <Check size={14} />}
              </button>
            ))}
            {!list.length && <div className="menu-empty">No matching project</div>}
          </div>
        </div>
      )}
    </div>
  );
}
