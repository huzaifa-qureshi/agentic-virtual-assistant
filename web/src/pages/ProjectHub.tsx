import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Bot, Clock, Code2, ExternalLink, FileText, Folder, FolderKanban, LayoutGrid, Link2, Maximize, Minus, Plus, Settings2, SquareTerminal, Trash2, X, Play, Square,
} from 'lucide-react';
import { api, type ClaudeSession, type DocInfo, type Project, type ProjectLink } from '../api';
import { useStore } from '../store';
import { navigate, useLocation } from '../router';
import { projectVars } from '../theme';
import { basename, cx, entryMs, formatDuration, toDateKey } from '../util';
import { startOfWeek } from '../../../src/core/dates';
import { Kanban } from '../components/Kanban';
import { Empty, Field, Segmented, Sheet } from '../components/ui';
import { ColorPicker, PathInput } from '../components/Dialogs';
import { ProjectDocs } from './ProjectDocs';

type Tab = 'canvas' | 'board' | 'docs' | 'settings';

export function ProjectHub({ id }: { id: string }) {
  const s = useStore();
  const { query } = useLocation();
  const project = s.project(id);
  const tab = (query.get('tab') as Tab) || 'canvas';
  if (!project) {
    return (
      <div className="stage dotgrid">
        <Empty title="Project not found">
          <button className="btn tonal" onClick={() => navigate('/projects')}>
            Back to projects
          </button>
        </Empty>
      </div>
    );
  }
  const setTab = (t: Tab) => navigate(`/projects/${project.id}${t === 'canvas' ? '' : `?tab=${t}`}`, { replace: true });
  const rail: Array<{ t: Tab; icon: ReactNode; label: string }> = [
    { t: 'canvas', icon: <LayoutGrid size={16} />, label: 'Canvas' },
    { t: 'board', icon: <FolderKanban size={16} />, label: 'Board' },
    { t: 'docs', icon: <FileText size={16} />, label: 'Docs' },
    { t: 'settings', icon: <Settings2 size={16} />, label: 'Settings' },
  ];
  return (
    <div className="stage hub" style={projectVars(project.color, s.dark)}>
      <div className="rail">
        {rail.map((r) => (
          <button key={r.t} className={cx('rail-btn', tab === r.t && 'on')} onClick={() => setTab(r.t)} title={r.label}>
            {r.icon}
          </button>
        ))}
      </div>
      <div className="hub-body">
        {tab === 'canvas' && <ProjectCanvas project={project} onTab={setTab} />}
        {tab === 'board' && (
          <div className="hub-page">
            <div className="page-head compact">
              <h2 className="display">{project.name} board</h2>
              <button className="btn filled" onClick={() => s.setUi({ newTask: { projectId: project.id } })}>
                <Plus size={15} /> New task
              </button>
            </div>
            <Kanban projectId={project.id} />
          </div>
        )}
        {tab === 'docs' && <ProjectDocs project={project} />}
        {tab === 'settings' && <ProjectSettings project={project} />}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Canvas

interface NodeDef {
  id: string;
  title: string;
  subtitle?: string;
  icon: ReactNode;
  status?: { text: string; tone: 'ok' | 'idle' | 'warn' };
  footer?: ReactNode;
  onOpen: () => void;
  body?: ReactNode;
}

const NODE_W = 260;

function defaultPos(index: number) {
  const col = index % 3;
  const row = Math.floor(index / 3);
  return { x: (col - 1) * (NODE_W + 48) - NODE_W / 2, y: row * 190 - 140 };
}

function ProjectCanvas({ project, onTab }: { project: Project; onTab: (t: Tab) => void }) {
  const s = useStore();
  const [sessions, setSessions] = useState<ClaudeSession[]>([]);
  const [docs, setDocs] = useState<DocInfo[]>([]);
  const [panel, setPanel] = useState<string | null>(null);
  const tasks = s.tasks.filter((t) => t.projectId === project.id);

  useEffect(() => {
    api.claudeSessions(project.id).then(setSessions, () => setSessions([]));
    api.docs(project.id).then(setDocs, () => setDocs([]));
  }, [project.id, project.codebasePath, s.revision]);

  const open = async (kind: Parameters<typeof api.open>[0], target?: string, extra?: Parameters<typeof api.open>[2]) => {
    try {
      const r = await api.open(kind, target, extra);
      if (r?.message) s.toast(r.message, r.ok ? 'info' : 'error');
    } catch (e) {
      s.toast(e instanceof Error ? e.message : String(e), 'error');
    }
  };

  const counts = { todo: 0, in_progress: 0, backlog: 0, done: 0 } as Record<string, number>;
  for (const t of tasks) counts[t.status]++;
  const openCount = tasks.length - counts.done;
  const week = startOfWeek(s.today);
  const weekMs = s.recentEntries.filter((e) => e.projectId === project.id && toDateKey(new Date(e.start)) >= week).reduce((a, e) => a + entryMs(e), 0);
  const running = s.timer?.projectId === project.id;

  const nodes: NodeDef[] = [
    {
      id: 'codebase',
      title: project.codebasePath ? basename(project.codebasePath) : 'Codebase',
      subtitle: project.codebasePath ?? 'Link a code folder',
      icon: <Code2 size={16} />,
      status: project.codebasePath ? { text: 'Linked', tone: 'ok' } : { text: 'Not linked', tone: 'idle' },
      footer: project.codebasePath ? (
        <>
          <button className="node-act" onClick={(e) => (e.stopPropagation(), open('vscode', project.codebasePath!))}>
            <Code2 size={12} /> VS Code
          </button>
          <button className="node-act" onClick={(e) => (e.stopPropagation(), open('folder', project.codebasePath!))}>
            <Folder size={12} /> Folder
          </button>
          <button className="node-act" onClick={(e) => (e.stopPropagation(), open('terminal', project.codebasePath!))}>
            <SquareTerminal size={12} /> Terminal
          </button>
        </>
      ) : (
        <span className="node-foot-text">Set it in project settings</span>
      ),
      onOpen: () => (project.codebasePath ? setPanel('codebase') : onTab('settings')),
    },
    {
      id: 'claude',
      title: 'Claude Code',
      subtitle: sessions[0] ? sessions[0].title : project.codebasePath ? 'No sessions yet' : 'Needs a codebase folder',
      icon: <Bot size={16} />,
      status: sessions[0] ? { text: `Last active ${ago(sessions[0].updatedAt)}`, tone: 'ok' } : { text: 'Idle', tone: 'idle' },
      footer: project.codebasePath ? (
        <>
          <button className="node-act" onClick={(e) => (e.stopPropagation(), open('claude', project.codebasePath!, { mode: project.claudeSessionId ? 'resume' : 'continue', sessionId: project.claudeSessionId ?? undefined }))}>
            <Play size={11} /> {project.claudeSessionId ? 'Resume pinned' : 'Continue last'}
          </button>
          <button className="node-act" onClick={(e) => (e.stopPropagation(), open('claude', project.codebasePath!, { mode: 'new' }))}>
            <Plus size={12} /> New
          </button>
        </>
      ) : (
        <span className="node-foot-text">{sessions.length} sessions</span>
      ),
      onOpen: () => setPanel('claude'),
    },
    {
      id: 'board',
      title: 'Task board',
      subtitle: `${openCount} open · ${counts.done} done`,
      icon: <FolderKanban size={16} />,
      status: counts.in_progress ? { text: `${counts.in_progress} in progress`, tone: 'ok' } : { text: openCount ? 'Waiting' : 'Clear', tone: 'idle' },
      body: <Progress tasks={counts} />,
      footer: (
        <button className="node-act" onClick={(e) => (e.stopPropagation(), s.setUi({ newTask: { projectId: project.id } }))}>
          <Plus size={12} /> Add task
        </button>
      ),
      onOpen: () => onTab('board'),
    },
    {
      id: 'docs',
      title: 'Docs & notes',
      subtitle: docs[0] ? `Latest: ${docs[0].title}` : 'Specs, decisions, context',
      icon: <FileText size={16} />,
      status: { text: `${docs.length} document${docs.length === 1 ? '' : 's'}`, tone: docs.length ? 'ok' : 'idle' },
      footer: <span className="node-foot-text mono">projects/{project.id}/docs</span>,
      onOpen: () => onTab('docs'),
    },
    {
      id: 'time',
      title: 'Time',
      subtitle: `${formatDuration(weekMs)} this week`,
      icon: <Clock size={16} />,
      status: running ? { text: s.timer?.running ? 'Timer running' : 'Timer paused', tone: 'warn' } : { text: 'Not tracking', tone: 'idle' },
      footer: running ? (
        <button className="node-act" onClick={(e) => (e.stopPropagation(), s.stopTimer())}>
          <Square size={11} /> Stop
        </button>
      ) : (
        <button className="node-act" onClick={(e) => (e.stopPropagation(), s.startTimer(project.id))}>
          <Play size={11} /> Start timer
        </button>
      ),
      onOpen: () => navigate(`/timer?project=${project.id}`),
    },
    ...project.links.map<NodeDef>((l) => ({
      id: `link-${l.id}`,
      title: l.label,
      subtitle: l.target,
      icon: l.kind === 'url' ? <Link2 size={16} /> : <Folder size={16} />,
      status: { text: l.kind === 'url' ? 'Link' : 'Folder', tone: 'idle' },
      footer: (
        <button className="node-act" onClick={(e) => (e.stopPropagation(), open(l.kind === 'url' ? 'url' : l.kind === 'folder' ? 'folder' : 'folder', l.target))}>
          <ExternalLink size={12} /> Open
        </button>
      ),
      onOpen: () => open(l.kind === 'url' ? 'url' : 'folder', l.target),
    })),
  ];

  return (
    <>
      <Canvas project={project} nodes={nodes} onAdd={() => onTab('settings')} />
      {panel === 'claude' && <ClaudePanel project={project} sessions={sessions} onClose={() => setPanel(null)} open={open} />}
      {panel === 'codebase' && project.codebasePath && (
        <Sheet onClose={() => setPanel(null)} width={440}>
          <div className="sheet-head">
            <div className="sheet-head-row">
              <h3 className="display small">Codebase</h3>
              <div className="grow" />
              <button className="icon-btn" onClick={() => setPanel(null)}>
                <X size={16} />
              </button>
            </div>
            <div className="mono small muted">{project.codebasePath}</div>
          </div>
          <div className="sheet-body">
            <div className="action-list">
              <button className="action" onClick={() => open('vscode', project.codebasePath!)}>
                <Code2 size={16} /> Open in VS Code
              </button>
              <button className="action" onClick={() => open('folder', project.codebasePath!)}>
                <Folder size={16} /> Open folder
              </button>
              <button className="action" onClick={() => open('terminal', project.codebasePath!)}>
                <SquareTerminal size={16} /> Open terminal here
              </button>
              <button className="action" onClick={() => open('claude', project.codebasePath!, { mode: 'new' })}>
                <Bot size={16} /> Start Claude Code here
              </button>
            </div>
          </div>
        </Sheet>
      )}
    </>
  );
}

function Progress({ tasks }: { tasks: Record<string, number> }) {
  const total = Object.values(tasks).reduce((a, b) => a + b, 0) || 1;
  return (
    <div className="progress">
      {(['done', 'in_progress', 'todo', 'backlog'] as const).map((k) => (
        <span key={k} className={`seg ${k}`} style={{ width: `${(tasks[k] / total) * 100}%` }} />
      ))}
    </div>
  );
}

function ago(iso: string) {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

function Canvas({ project, nodes, onAdd }: { project: Project; nodes: NodeDef[]; onAdd: () => void }) {
  const { updateProject } = useStore();
  const wrap = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const [positions, setPositions] = useState<Record<string, { x: number; y: number }>>({});
  const drag = useRef<null | { kind: 'pan' | 'node'; id?: string; sx: number; sy: number; ox: number; oy: number; moved: boolean }>(null);

  const pos = useCallback(
    (id: string, i: number) => positions[id] ?? project.canvas[id] ?? defaultPos(i),
    [positions, project.canvas],
  );

  // Center the view on first render.
  useEffect(() => {
    const r = wrap.current?.getBoundingClientRect();
    if (r) setView({ x: r.width / 2, y: r.height / 2.4, k: 1 });
  }, [project.id]);

  const fit = () => {
    const r = wrap.current?.getBoundingClientRect();
    if (!r || !nodes.length) return;
    const ps = nodes.map((n, i) => pos(n.id, i));
    const minX = Math.min(...ps.map((p) => p.x));
    const maxX = Math.max(...ps.map((p) => p.x)) + NODE_W;
    const minY = Math.min(...ps.map((p) => p.y));
    const maxY = Math.max(...ps.map((p) => p.y)) + 130;
    const k = Math.min(1.25, Math.max(0.4, Math.min((r.width - 160) / (maxX - minX), (r.height - 160) / (maxY - minY))));
    setView({ k, x: r.width / 2 - ((minX + maxX) / 2) * k, y: r.height / 2 - ((minY + maxY) / 2) * k });
  };

  const zoomAt = (factor: number, cx?: number, cy?: number) => {
    const r = wrap.current!.getBoundingClientRect();
    const px = cx ?? r.width / 2;
    const py = cy ?? r.height / 2;
    setView((v) => {
      const k = Math.min(2, Math.max(0.35, v.k * factor));
      return { k, x: px - ((px - v.x) * k) / v.k, y: py - ((py - v.y) * k) / v.k };
    });
  };

  return (
    <div
      ref={wrap}
      className="canvas"
      style={{ backgroundPosition: `${view.x}px ${view.y}px`, backgroundSize: `${22 * view.k}px ${22 * view.k}px` }}
      onWheel={(e) => {
        const r = wrap.current!.getBoundingClientRect();
        if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) > 40) zoomAt(e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX - r.left, e.clientY - r.top);
        else setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
      }}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('.node, .canvas-tools, button')) return;
        drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, ox: view.x, oy: view.y, moved: false };
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const dx = e.clientX - d.sx;
        const dy = e.clientY - d.sy;
        if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
        if (d.kind === 'pan') setView((v) => ({ ...v, x: d.ox + dx, y: d.oy + dy }));
        else if (d.id) setPositions((p) => ({ ...p, [d.id!]: { x: Math.round(d.ox + dx / view.k), y: Math.round(d.oy + dy / view.k) } }));
      }}
      onPointerUp={() => {
        const d = drag.current;
        drag.current = null;
        if (d?.kind === 'node' && d.id) {
          if (!d.moved) {
            nodes.find((n) => n.id === d.id)?.onOpen();
          } else {
            const p = positions[d.id];
            if (p) updateProject(project.id, { canvas: { [d.id]: p } });
          }
        }
      }}
    >
      <div className="canvas-layer" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}>
        {nodes.map((n, i) => {
          const p = pos(n.id, i);
          return (
            <div
              key={n.id}
              className="node"
              style={{ left: p.x, top: p.y, width: NODE_W }}
              onPointerDown={(e) => {
                if ((e.target as HTMLElement).closest('button')) return;
                e.stopPropagation();
                drag.current = { kind: 'node', id: n.id, sx: e.clientX, sy: e.clientY, ox: p.x, oy: p.y, moved: false };
                wrap.current!.setPointerCapture(e.pointerId);
              }}
            >
              <div className="node-main">
                <div className="node-head">
                  <span className="node-icon">{n.icon}</span>
                  <div className="node-titles">
                    <div className="node-title">{n.title}</div>
                    {n.subtitle && <div className="node-sub">{n.subtitle}</div>}
                  </div>
                </div>
                {n.body}
                {n.status && (
                  <div className={cx('node-status', n.status.tone)}>
                    <span className="node-status-dot" />
                    {n.status.text}
                  </div>
                )}
              </div>
              {n.footer && <div className="node-foot">{n.footer}</div>}
            </div>
          );
        })}
      </div>

      <div className="canvas-head">
        <div>
          <h2 className="display">{project.name}</h2>
          {project.summary && <p className="muted">{project.summary}</p>}
        </div>
        <div className="canvas-head-actions">
          <button className="btn outline small" onClick={onAdd}>
            <Plus size={14} /> Add link
          </button>
        </div>
      </div>

      <div className="canvas-tools">
        <button className="icon-btn" onClick={() => zoomAt(1.15)} title="Zoom in">
          <Plus size={15} />
        </button>
        <button className="icon-btn" onClick={() => zoomAt(1 / 1.15)} title="Zoom out">
          <Minus size={15} />
        </button>
        <button className="icon-btn" onClick={fit} title="Fit to screen">
          <Maximize size={14} />
        </button>
        <button
          className="icon-btn"
          title="Reset layout"
          onClick={() => {
            setPositions({});
            const reset: Record<string, { x: number; y: number }> = {};
            nodes.forEach((n, i) => (reset[n.id] = defaultPos(i)));
            updateProject(project.id, { canvas: reset });
          }}
        >
          <LayoutGrid size={14} />
        </button>
      </div>
    </div>
  );
}

function ClaudePanel({
  project,
  sessions,
  onClose,
  open,
}: {
  project: Project;
  sessions: ClaudeSession[];
  onClose: () => void;
  open: (kind: 'claude', target: string, extra: { mode: 'new' | 'continue' | 'resume'; sessionId?: string }) => void;
}) {
  const s = useStore();
  return (
    <Sheet onClose={onClose} width={480}>
      <div className="sheet-head">
        <div className="sheet-head-row">
          <Bot size={18} />
          <h3 className="display small">Claude Code</h3>
          <div className="grow" />
          <button className="icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        {project.codebasePath ? (
          <div className="sheet-actions">
            <button className="btn filled" onClick={() => open('claude', project.codebasePath!, { mode: 'continue' })}>
              <Play size={13} /> Continue last
            </button>
            <button className="btn outline" onClick={() => open('claude', project.codebasePath!, { mode: 'new' })}>
              <Plus size={14} /> New session
            </button>
          </div>
        ) : (
          <p className="muted">Link a codebase folder in project settings to launch Claude Code there.</p>
        )}
      </div>
      <div className="sheet-body">
        <div className="field-label">Recent sessions in this codebase</div>
        {!sessions.length && <p className="muted small">No Claude Code sessions found for this folder yet.</p>}
        <div className="session-list">
          {sessions.map((x) => (
            <div key={x.id} className={cx('session', project.claudeSessionId === x.id && 'pinned')}>
              <div className="session-main">
                <div className="session-title">{x.title}</div>
                <div className="session-meta mono">
                  {ago(x.updatedAt)} · {x.id.slice(0, 8)}
                </div>
              </div>
              <button className="btn text small" onClick={() => s.updateProject(project.id, { claudeSessionId: project.claudeSessionId === x.id ? null : x.id })}>
                {project.claudeSessionId === x.id ? 'Unpin' : 'Pin'}
              </button>
              <button className="btn tonal small" onClick={() => open('claude', project.codebasePath!, { mode: 'resume', sessionId: x.id })}>
                Resume
              </button>
            </div>
          ))}
        </div>
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// Settings

function ProjectSettings({ project }: { project: Project }) {
  const s = useStore();
  const [name, setName] = useState(project.name);
  const [summary, setSummary] = useState(project.summary);
  const [codebase, setCodebase] = useState(project.codebasePath ?? '');
  const [notes, setNotes] = useState(project.notes);
  const [linkLabel, setLinkLabel] = useState('');
  const [linkTarget, setLinkTarget] = useState('');
  useEffect(() => {
    setName(project.name);
    setSummary(project.summary);
    setCodebase(project.codebasePath ?? '');
    setNotes(project.notes);
  }, [project.id, project.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = name !== project.name || summary !== project.summary || codebase !== (project.codebasePath ?? '') || notes !== project.notes;
  const addLink = () => {
    if (!linkTarget.trim()) return;
    const l: ProjectLink = { id: `l_${Date.now().toString(36)}`, label: linkLabel.trim() || basename(linkTarget.trim()), target: linkTarget.trim(), kind: /^https?:\/\//i.test(linkTarget) ? 'url' : 'folder' };
    s.updateProject(project.id, { links: [...project.links, l] });
    setLinkLabel('');
    setLinkTarget('');
  };

  return (
    <div className="hub-page scroll">
      <div className="settings-col">
        <h2 className="display">Project settings</h2>
        <section className="card-section">
          <Field label="Name">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Summary">
            <input className="input" value={summary} onChange={(e) => setSummary(e.target.value)} />
          </Field>
          <Field label="Codebase folder">
            <PathInput value={codebase} onChange={setCodebase} />
          </Field>
          <Field label="Notes" hint={`Stored in projects/${project.id}/project.md, readable by your agents.`}>
            <textarea className="input" rows={6} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          <div className="dialog-actions">
            <button className="btn filled" disabled={!dirty} onClick={() => s.updateProject(project.id, { name, summary, codebasePath: codebase.trim() || null, notes })}>
              Save changes
            </button>
          </div>
        </section>

        <section className="card-section">
          <div className="field-label">Color</div>
          <ColorPicker value={project.color} onChange={(c) => s.updateProject(project.id, { color: c })} />
          <div className="field-label" style={{ marginTop: 16 }}>
            Status
          </div>
          <Segmented
            value={project.status}
            onChange={(v) => s.updateProject(project.id, { status: v })}
            options={[
              { value: 'active', label: 'Active' },
              { value: 'paused', label: 'Paused' },
              { value: 'archived', label: 'Archived' },
            ]}
          />
          <p className="muted small">
            Task ids use the key <b className="mono">{project.key}</b> (e.g. {project.key}-{project.nextTaskNumber}).
          </p>
        </section>

        <section className="card-section">
          <div className="field-label">Linked folders and links</div>
          <p className="muted small">They show up as cards on the project canvas and open with one click.</p>
          {project.links.map((l) => (
            <div key={l.id} className="link-row">
              {l.kind === 'url' ? <Link2 size={14} /> : <Folder size={14} />}
              <b>{l.label}</b>
              <span className="mono muted small grow ellipsis">{l.target}</span>
              <button className="icon-btn xs" title="Remove" onClick={() => s.updateProject(project.id, { links: project.links.filter((x) => x.id !== l.id) })}>
                <Trash2 size={13} />
              </button>
            </div>
          ))}
          <div className="link-add">
            <input className="input" placeholder="Label" value={linkLabel} onChange={(e) => setLinkLabel(e.target.value)} />
            <PathInput value={linkTarget} onChange={setLinkTarget} placeholder="Folder path or https:// link" />
            <button className="btn tonal" disabled={!linkTarget.trim()} onClick={addLink}>
              <Plus size={14} /> Add
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}

