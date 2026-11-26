import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  CalendarDays, ChevronLeft, ChevronRight, FolderKanban, LayoutGrid, Moon, Newspaper, Plus, Search, Settings, Sparkles, Square, Sun, Timer, ListTodo, Play,
} from 'lucide-react';
import { navigate } from '../router';
import { useStore } from '../store';
import { projectVars } from '../theme';
import { cx, relDay } from '../util';
import { resolveDate } from '../../../src/core/dates';
import type { Priority, Project } from '../api';

interface Item {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  sub?: string; // opens a submenu
  keywords?: string;
  run?: () => void;
}

/** Parse quick-add syntax: "Fix login @microtech !high ^wed due:fri #auth". */
export function parseQuickAdd(text: string, projects: Project[]) {
  let title = text;
  let project: Project | undefined;
  let priority: Priority | undefined;
  let plannedDate: string | null = null;
  let deadline: string | null = null;
  const tags: string[] = [];
  const take = (re: RegExp, fn: (m: RegExpMatchArray) => boolean) => {
    title = title.replace(re, (...args) => {
      const m = args.slice(0, -2) as unknown as RegExpMatchArray;
      return fn(m) ? ' ' : m[0];
    });
  };
  take(/(?:^|\s)@([\w-]+)/g, (m) => {
    const q = m[1].toLowerCase();
    const p = projects.find((x) => x.id === q || x.key.toLowerCase() === q) ?? projects.find((x) => x.id.startsWith(q) || x.name.toLowerCase().startsWith(q));
    if (p) project = p;
    return !!p;
  });
  take(/(?:^|\s)!(urgent|high|medium|low|[0-3])\b/gi, (m) => {
    const v = m[1].toLowerCase();
    priority = (({ '0': 'urgent', '1': 'high', '2': 'medium', '3': 'low' }) as Record<string, Priority>)[v] ?? (v as Priority);
    return true;
  });
  const dateTok = (raw: string) => {
    try {
      return resolveDate(raw);
    } catch {
      return undefined;
    }
  };
  take(/(?:^|\s)due:(\S+)/gi, (m) => {
    const d = dateTok(m[1]);
    if (d !== undefined) deadline = d;
    return d !== undefined;
  });
  take(/(?:^|\s)(?:\^|on:)(\S+)/gi, (m) => {
    const d = dateTok(m[1]);
    if (d !== undefined) plannedDate = d;
    return d !== undefined;
  });
  take(/(?:^|\s)#([\w-]+)/g, (m) => {
    tags.push(m[1]);
    return true;
  });
  return { title: title.replace(/\s+/g, ' ').trim(), project, priority, plannedDate, deadline, tags };
}

interface Props {
  autoFocus?: boolean;
  onDone?: () => void;
  contextProjectId?: string;
  placeholder?: string;
}

export function CommandBox({ autoFocus, onDone, contextProjectId, placeholder }: Props) {
  const s = useStore();
  const [q, setQ] = useState('');
  const [sub, setSub] = useState<string | null>(null);
  const [sel, setSel] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  const go = (to: string) => () => {
    navigate(to);
    onDone?.();
  };
  const activeProjects = s.projects.filter((p) => p.status !== 'archived');
  const dot = (p: Project) => <span className="cmd-dot" style={projectVars(p.color, s.dark)} />;

  const items: Item[] = useMemo(() => {
    const query = q.trim().toLowerCase();
    if (sub === 'projects' || sub === 'boards') {
      const list: Item[] = activeProjects.map((p) => ({
        id: `${sub}-${p.id}`,
        label: p.name,
        hint: p.summary,
        icon: dot(p),
        keywords: `${p.name} ${p.key} ${p.summary}`,
        run: go(sub === 'projects' ? `/projects/${p.id}` : `/tasks/${p.id}`),
      }));
      list.push({ id: 'new-project', label: 'New project', icon: <Plus size={15} />, run: () => (s.setUi({ newProject: true }), onDone?.()) });
      return query ? list.filter((i) => (i.keywords ?? String(i.label)).toLowerCase().includes(query)) : list;
    }
    if (sub === 'timer') {
      return activeProjects
        .map((p) => ({
          id: `timer-${p.id}`,
          label: p.name,
          icon: dot(p),
          keywords: p.name,
          run: () => (s.startTimer(p.id), onDone?.()),
        }))
        .filter((i) => !query || i.keywords.toLowerCase().includes(query));
    }

    const base: Item[] = [
      { id: 'projects', label: 'Projects', icon: <LayoutGrid size={15} />, sub: 'projects', keywords: 'projects open' },
      { id: 'tasks', label: 'Tasks', icon: <FolderKanban size={15} />, sub: 'boards', keywords: 'tasks board kanban' },
      { id: 'today', label: 'Today', hint: 'Daily brief', icon: <Newspaper size={15} />, run: go('/today'), keywords: 'today daily brief plan' },
      { id: 'timer', label: 'Timer', hint: 'Timesheets', icon: <Timer size={15} />, run: go('/timer'), keywords: 'timer timesheet hours' },
      { id: 'new-task', label: 'New task', icon: <ListTodo size={15} />, run: () => (s.setUi({ newTask: { projectId: contextProjectId } }), onDone?.()), keywords: 'add create task todo' },
      { id: 'new-project', label: 'New project', icon: <Plus size={15} />, run: () => (s.setUi({ newProject: true }), onDone?.()), keywords: 'add create project' },
      s.timer
        ? { id: 'stop-timer', label: 'Stop timer', icon: <Square size={14} />, run: () => (s.stopTimer(), onDone?.()), keywords: 'stop timer' }
        : { id: 'start-timer', label: 'Start timer', icon: <Play size={15} />, sub: 'timer', keywords: 'start timer track' },
      {
        id: 'theme',
        label: s.dark ? 'Light theme' : 'Dark theme',
        icon: s.dark ? <Sun size={15} /> : <Moon size={15} />,
        run: () => s.saveSettings({ themeMode: s.dark ? 'light' : 'dark' }),
        keywords: 'theme dark light mode',
      },
      { id: 'settings', label: 'Settings', icon: <Settings size={15} />, run: go('/settings'), keywords: 'settings mcp claude codex accent workspace' },
    ];
    if (!query) return base;

    const out = base.filter((i) => `${i.label} ${i.keywords ?? ''}`.toLowerCase().includes(query));
    for (const p of activeProjects) {
      if (`${p.name} ${p.key} ${p.summary}`.toLowerCase().includes(query)) {
        out.push({ id: `p-${p.id}`, label: p.name, hint: 'Project', icon: dot(p), run: go(`/projects/${p.id}`) });
      }
    }
    const taskHits = s.tasks.filter((t) => `${t.id} ${t.title} ${t.tags.join(' ')}`.toLowerCase().includes(query)).slice(0, 6);
    for (const t of taskHits) {
      const p = s.project(t.projectId);
      out.push({
        id: `t-${t.id}`,
        label: <span className={cx(t.status === 'done' && 'strike')}>{t.title}</span>,
        hint: `${t.id}${p ? ` · ${p.name}` : ''}`,
        icon: p ? dot(p) : null,
        run: () => (s.setUi({ taskId: t.id }), onDone?.()),
      });
    }
    const parsed = parseQuickAdd(q, s.projects);
    const target = parsed.project ?? s.project(contextProjectId) ?? activeProjects[0];
    if (parsed.title && target) {
      out.push({
        id: 'quick-add',
        label: (
          <span>
            Add task <b>“{parsed.title}”</b>
          </span>
        ),
        hint: [target.name, parsed.plannedDate && `on ${relDay(parsed.plannedDate)}`, parsed.deadline && `due ${relDay(parsed.deadline)}`, parsed.priority]
          .filter(Boolean)
          .join(' · '),
        icon: <Sparkles size={15} />,
        run: async () => {
          const t = await s.createTask({
            title: parsed.title,
            projectId: target.id,
            priority: parsed.priority,
            plannedDate: parsed.plannedDate,
            deadline: parsed.deadline,
            tags: parsed.tags,
          });
          if (t) s.toast(`Added ${t.id} to ${target.name}`);
          setQ('');
          onDone?.();
        },
      });
    }
    return out;
  }, [q, sub, s.projects, s.tasks, s.timer, s.dark, contextProjectId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => setSel(0), [q, sub]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-idx="${sel}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [sel]);

  const activate = (i: Item | undefined) => {
    if (!i) return;
    if (i.sub) {
      setSub(i.sub);
      setQ('');
      inputRef.current?.focus();
    } else i.run?.();
  };

  const subTitle = sub === 'projects' ? 'Projects' : sub === 'boards' ? 'Task boards' : sub === 'timer' ? 'Start timer for…' : null;

  return (
    <div className="cmdbox" onMouseDown={(e) => e.stopPropagation()}>
      <div className="cmdbox-input">
        {sub ? (
          <button className="cmdbox-back" onClick={() => setSub(null)} title="Back">
            <ChevronLeft size={15} />
          </button>
        ) : (
          <Sparkles size={15} className="cmdbox-spark" />
        )}
        <input
          ref={inputRef}
          value={q}
          placeholder={subTitle ? `${subTitle}` : (placeholder ?? 'Search, jump, or add a task: "Ship invoices @microtech ^wed !high"')}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setSel((v) => Math.min(items.length - 1, v + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setSel((v) => Math.max(0, v - 1));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              activate(items[sel]);
            } else if (e.key === 'Backspace' && !q && sub) {
              setSub(null);
            } else if (e.key === 'Escape') {
              if (sub) setSub(null);
              else onDone?.();
            }
          }}
        />
        {!sub && !q && <Search size={14} className="cmdbox-search" />}
      </div>
      <div className="cmdbox-list" ref={listRef}>
        {items.map((i, idx) => (
          <button key={i.id} data-idx={idx} className={cx('cmd-item', idx === sel && 'sel')} onMouseEnter={() => setSel(idx)} onClick={() => activate(i)}>
            <span className="cmd-icon">{i.icon}</span>
            <span className="cmd-label">{i.label}</span>
            {i.hint && <span className="cmd-hint">{i.hint}</span>}
            {i.sub && <ChevronRight size={14} className="cmd-chev" />}
          </button>
        ))}
        {!items.length && <div className="cmd-empty">Nothing matches. Try a project name, a task, or a command.</div>}
      </div>
      {!sub && (
        <div className="cmdbox-foot">
          <span>
            <CalendarDays size={12} /> <code>^wed</code> plan · <code>due:fri</code> deadline · <code>@project</code> · <code>!high</code> · <code>#tag</code>
          </span>
        </div>
      )}
    </div>
  );
}

export function CommandPalette() {
  const { ui, setUi } = useStore();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setUi({ command: !ui.command });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ui.command, setUi]);
  if (!ui.command) return null;
  const parts = location.pathname.split('/').filter(Boolean);
  const ctx = (parts[0] === 'projects' || parts[0] === 'tasks') && parts[1] ? decodeURIComponent(parts[1]) : undefined;
  return (
    <div className="overlay palette-overlay" onMouseDown={() => setUi({ command: false })}>
      <div className="palette">
        <CommandBox autoFocus onDone={() => setUi({ command: false })} contextProjectId={ctx} />
      </div>
    </div>
  );
}
