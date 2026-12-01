import { useEffect, useState, type ReactNode } from 'react';
import { Bot, Code2, FileText, Folder, FolderKanban, LayoutGrid, Link2, Plus, Settings2, SquareTerminal, Trash2, X, Play } from 'lucide-react';
import { api, type ClaudeSession, type Codebase, type DocInfo, type GitInfo, type Project, type ProjectLink } from '../api';
import { Board, type SystemNode } from '../board/Board';
import { ago, ClaudeCard, CodebaseCard, DocsCard, LinkNode, TasksCard, TimeCard } from '../board/nodes';
import { useStore } from '../store';
import { navigate, useLocation } from '../router';
import { projectVars } from '../theme';
import { addDays, basename, cx, entryMs, toDateKey } from '../util';
import { startOfWeek } from '../../../src/core/dates';
import { Kanban } from '../components/Kanban';
import { Dialog, Empty, Field, Segmented, Sheet } from '../components/ui';
import { ColorPicker, PathInput, SpaceChips } from '../components/Dialogs';
import { ProjectDocs } from './ProjectDocs';
import { MAIN_SCREEN } from '../../../src/core/board';

type Tab = 'canvas' | 'board' | 'docs' | 'settings';

export function ProjectHub({ id }: { id: string }) {
  const s = useStore();
  const { query } = useLocation();
  const project = s.project(id);
  const tab = (query.get('tab') as Tab) || 'canvas';
  const projectSpace = project?.spaceId ?? null;
  useEffect(() => {
    if (project && s.spaceId && s.spaceId !== projectSpace) s.setSpace(projectSpace);
  }, [project?.id, projectSpace]); // eslint-disable-line react-hooks/exhaustive-deps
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
        {tab === 'canvas' && (
          <ProjectCanvas
            project={project}
            onTab={setTab}
            screen={query.get('screen') || MAIN_SCREEN}
            onScreen={(sc) => navigate(`/projects/${project.id}${sc === MAIN_SCREEN ? '' : `?screen=${encodeURIComponent(sc)}`}`)}
          />
        )}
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

function ProjectCanvas({ project, onTab, screen, onScreen }: { project: Project; onTab: (t: Tab) => void; screen: string; onScreen: (id: string) => void }) {
  const s = useStore();
  const [sessions, setSessions] = useState<ClaudeSession[]>([]);
  const [docs, setDocs] = useState<DocInfo[]>([]);
  const [git, setGit] = useState<Record<string, GitInfo | null>>({});
  const [panel, setPanel] = useState<string | null>(null);
  const tasks = s.tasks.filter((t) => t.projectId === project.id);
  const cbKey = project.codebases.map((c) => c.path).join('|');

  useEffect(() => {
    api.claudeSessions(project.id).then(setSessions, () => setSessions([]));
    api.docs(project.id).then(setDocs, () => setDocs([]));
  }, [project.id, cbKey, s.revision]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    api.gitInfo(project.id).then(setGit);
  }, [project.id, cbKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = async (kind: Parameters<typeof api.open>[0], target?: string, extra?: Parameters<typeof api.open>[2]) => {
    try {
      const r = await api.open(kind, target, extra);
      if (r?.message) s.toast(r.message, r.ok ? 'info' : 'error');
    } catch (e) {
      s.toast(e instanceof Error ? e.message : String(e), 'error');
    }
  };

  const week = startOfWeek(s.today);
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(week, i);
    return { d, ms: s.recentEntries.filter((e) => e.projectId === project.id && toDateKey(new Date(e.start)) === d).reduce((a, e) => a + entryMs(e), 0) };
  });
  const weekMs = days.reduce((a, x) => a + x.ms, 0);
  const timerState = s.timer?.projectId === project.id ? (s.timer.running ? 'running' : 'paused') : null;
  const first = project.codebases[0];

  const nodes: SystemNode[] = [
    ...(project.codebases.length
      ? project.codebases.map((c, i) => ({
          id: i === 0 ? 'codebase' : `codebase-${c.id}`,
          className: 'n-term',
          content: <CodebaseCard c={c} git={git[c.id]} onOpen={(k) => open(k, c.path)} />,
          onOpen: () => setPanel(`codebase:${c.id}`),
        }))
      : [{ id: 'codebase', className: 'n-term', content: <CodebaseCard c={null} onOpen={() => {}} />, onOpen: () => onTab('settings') }]),
    {
      id: 'claude',
      className: 'n-claude',
      content: (
        <ClaudeCard
          session={sessions[0]}
          count={sessions.length}
          canStart={!!first}
          pinned={!!project.claudeSessionId}
          onContinue={() => open('claude', first!.path, { mode: project.claudeSessionId ? 'resume' : 'continue', sessionId: project.claudeSessionId ?? undefined })}
          onNew={() => open('claude', first!.path, { mode: 'new' })}
        />
      ),
      onOpen: () => setPanel('claude'),
    },
    { id: 'board', className: 'n-tasks', content: <TasksCard tasks={tasks} onAdd={() => s.setUi({ newTask: { projectId: project.id } })} />, onOpen: () => onTab('board') },
    { id: 'docs', className: 'n-docs', content: <DocsCard docs={docs} onNew={() => onTab('docs')} />, onOpen: () => onTab('docs') },
    {
      id: 'time',
      className: 'n-time',
      content: <TimeCard days={days} total={weekMs} state={timerState} onStart={() => s.startTimer(project.id)} onStop={() => s.stopTimer()} />,
      onOpen: () => navigate(`/timer?project=${project.id}`),
    },
    ...project.links.map<SystemNode>((l) => ({
      id: `link-${l.id}`,
      content: <LinkNode label={l.label} target={l.target} kind={l.kind} onOpen={() => open(l.kind === 'url' ? 'url' : 'folder', l.target)} />,
      onOpen: () => open(l.kind === 'url' ? 'url' : 'folder', l.target),
    })),
  ];
  const panelCodebase = panel?.startsWith('codebase:') ? project.codebases.find((c) => `codebase:${c.id}` === panel) : undefined;

  return (
    <>
      <Board
        project={project}
        systemNodes={nodes}
        screen={screen}
        onScreen={onScreen}
        head={
          <div className="canvas-head">
            <div>
              <h2 className="display">{project.name}</h2>
              {project.summary && <p className="muted">{project.summary}</p>}
            </div>
          </div>
        }
      />
      {panel === 'claude' && <ClaudePanel project={project} sessions={sessions} onClose={() => setPanel(null)} open={open} />}
      {panelCodebase && (
        <Sheet onClose={() => setPanel(null)} width={440}>
          <div className="sheet-head">
            <div className="sheet-head-row">
              <h3 className="display small">{panelCodebase.label}</h3>
              <div className="grow" />
              <button className="icon-btn" onClick={() => setPanel(null)}>
                <X size={16} />
              </button>
            </div>
            <div className="mono small muted">{panelCodebase.path}</div>
          </div>
          <div className="sheet-body">
            <div className="action-list">
              <button className="action" onClick={() => open('vscode', panelCodebase.path)}>
                <Code2 size={16} /> Open in VS Code
              </button>
              <button className="action" onClick={() => open('folder', panelCodebase.path)}>
                <Folder size={16} /> Open folder
              </button>
              <button className="action" onClick={() => open('terminal', panelCodebase.path)}>
                <SquareTerminal size={16} /> Open terminal here
              </button>
              <button className="action" onClick={() => open('claude', panelCodebase.path, { mode: 'new' })}>
                <Bot size={16} /> Start Claude Code here
              </button>
            </div>
          </div>
        </Sheet>
      )}
    </>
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
        {project.codebases.length ? (
          <div className="claude-starts">
            {project.codebases.map((c) => (
              <div key={c.id} className="claude-start">
                {project.codebases.length > 1 && <span className="claude-start-label">{c.label}</span>}
                <button className="btn filled small" onClick={() => open('claude', c.path, { mode: 'continue' })}>
                  <Play size={12} /> Continue last
                </button>
                <button className="btn outline small" onClick={() => open('claude', c.path, { mode: 'new' })}>
                  <Plus size={13} /> New
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted">Link a codebase folder in project settings to launch Claude Code there.</p>
        )}
      </div>
      <div className="sheet-body">
        <div className="field-label">Recent sessions</div>
        {!sessions.length && <p className="muted small">No Claude Code sessions found for this folder yet.</p>}
        <div className="session-list">
          {sessions.map((x) => (
            <div key={x.id} className={cx('session', project.claudeSessionId === x.id && 'pinned')}>
              <div className="session-main">
                <div className="session-title">{x.title}</div>
                <div className="session-meta mono">
                  {project.codebases.length > 1 && x.codebase ? `${x.codebase} · ` : ''}
                  {ago(x.updatedAt)} · {x.id.slice(0, 8)}
                </div>
              </div>
              <button className="btn text small" onClick={() => s.updateProject(project.id, { claudeSessionId: project.claudeSessionId === x.id ? null : x.id })}>
                {project.claudeSessionId === x.id ? 'Unpin' : 'Pin'}
              </button>
              <button className="btn tonal small" onClick={() => open('claude', x.path ?? project.codebasePath!, { mode: 'resume', sessionId: x.id })}>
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
  const [notes, setNotes] = useState(project.notes);
  const [cbLabel, setCbLabel] = useState('');
  const [cbPath, setCbPath] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [linkLabel, setLinkLabel] = useState('');
  const [linkTarget, setLinkTarget] = useState('');
  useEffect(() => {
    setName(project.name);
    setSummary(project.summary);
    setNotes(project.notes);
  }, [project.id, project.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = name !== project.name || summary !== project.summary || notes !== project.notes;
  const addCodebase = () => {
    const p = cbPath.trim();
    if (!p) return;
    s.updateProject(project.id, { codebases: [...project.codebases, { id: '', label: cbLabel.trim(), path: p }] });
    setCbLabel('');
    setCbPath('');
  };
  const setCodebases = (codebases: Codebase[]) => s.updateProject(project.id, { codebases });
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
          <Field label="Notes" hint={`Stored in projects/${project.id}/project.md, readable by your agents.`}>
            <textarea className="input" rows={6} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          <div className="dialog-actions">
            <button className="btn filled" disabled={!dirty} onClick={() => s.updateProject(project.id, { name, summary, notes })}>
              Save changes
            </button>
          </div>
        </section>

        <section className="card-section">
          <div className="field-label">Codebases</div>
          {project.codebases.map((c) => (
            <div key={c.id} className="link-row">
              <Code2 size={14} />
              <input
                className="inline-input"
                defaultValue={c.label}
                title="Rename"
                onBlur={(e) => {
                  const v = e.target.value.trim();
                  if (v && v !== c.label) setCodebases(project.codebases.map((x) => (x.id === c.id ? { ...x, label: v } : x)));
                }}
              />
              <span className="mono muted small grow ellipsis">{c.path}</span>
              <button className="icon-btn xs" title="Remove" onClick={() => setCodebases(project.codebases.filter((x) => x.id !== c.id))}>
                <Trash2 size={13} />
              </button>
            </div>
          ))}
          <div className="link-add">
            <input className="input" placeholder="Name (api, web…)" value={cbLabel} onChange={(e) => setCbLabel(e.target.value)} />
            <PathInput value={cbPath} onChange={setCbPath} />
            <button className="btn tonal" disabled={!cbPath.trim()} onClick={addCodebase}>
              <Plus size={14} /> Add
            </button>
          </div>
        </section>

        <section className="card-section">
          <div className="field-label">Space</div>
          <SpaceChips value={project.spaceId} onChange={(spaceId) => s.updateProject(project.id, { spaceId })} />
          <div className="field-label" style={{ marginTop: 16 }}>
            Color
          </div>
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

        <section className="card-section danger-zone">
          <div className="danger-row">
            <div>
              <b>Delete project</b>
              <p className="muted small">Tasks and docs move to the workspace trash.</p>
            </div>
            <button className="btn danger-outline" onClick={() => setDeleting(true)}>
              <Trash2 size={14} /> Delete
            </button>
          </div>
        </section>
      </div>
      {deleting && <DeleteProjectDialog project={project} onClose={() => setDeleting(false)} />}
    </div>
  );
}

function DeleteProjectDialog({ project, onClose }: { project: Project; onClose: () => void }) {
  const s = useStore();
  const [busy, setBusy] = useState(false);
  const count = s.tasks.filter((t) => t.projectId === project.id).length;
  return (
    <Dialog title={`Delete ${project.name}?`} onClose={onClose} width={400}>
      <p className="muted">
        {count} task{count === 1 ? '' : 's'} and its docs move to <span className="mono">.va/trash</span>. Logged time stays in your timesheets.
      </p>
      <div className="dialog-actions">
        <button className="btn text" onClick={onClose}>
          Cancel
        </button>
        <button
          className="btn danger"
          autoFocus
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            if (await s.deleteProject(project.id)) {
              s.toast(`Deleted ${project.name}`);
              navigate('/projects');
            } else setBusy(false);
          }}
        >
          Delete project
        </button>
      </div>
    </Dialog>
  );
}

