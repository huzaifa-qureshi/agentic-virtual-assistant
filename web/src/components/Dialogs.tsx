import { useEffect, useState } from 'react';
import { FolderOpen, Plus, X } from 'lucide-react';
import { api, MODE, type Priority } from '../api';
import { navigate } from '../router';
import { useStore } from '../store';
import { PROJECT_COLORS, projectVars } from '../theme';
import { cx, PRIORITY_LABEL } from '../util';
import { DateField, Dialog, Field, PRIORITY_ORDER, PriorityIcon, ProjectSelect } from './ui';

export async function browseFolder(title?: string, startPath?: string): Promise<string | null> {
  const start = startPath?.trim() || undefined;
  if (window.vaDesktop?.pickFolder) return window.vaDesktop.pickFolder(title, start);
  const r = await api.pickFolder(title, start);
  return r.path;
}

export function PathInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  const { toast } = useStore();
  return (
    <div className="path-input">
      <input
        className="input"
        value={value}
        placeholder={placeholder ?? 'C:\\path\\to\\folder'}
        onChange={(e) => onChange(e.target.value)}
        spellCheck={false}
      />
      {MODE === 'runtime' && (
        <button
          type="button"
          className="btn tonal"
          onClick={async () => {
            try {
              const p = await browseFolder(undefined, value);
              if (p) onChange(p);
            } catch (e) {
              toast(e instanceof Error ? e.message : String(e), 'error');
            }
          }}
        >
          <FolderOpen size={15} /> Browse
        </button>
      )}
    </div>
  );
}

export function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  const { dark } = useStore();
  return (
    <div className="swatches">
      {PROJECT_COLORS.map((c) => (
        <button key={c} type="button" className={cx('swatch', c === value && 'on')} style={projectVars(c, dark)} onClick={() => onChange(c)} aria-label={c} />
      ))}
    </div>
  );
}

/** Pick a space: chips for "None" and each space. */
export function SpaceChips({ value, onChange }: { value: string | null; onChange: (id: string | null) => void }) {
  const s = useStore();
  return (
    <div className="space-chips">
      <button type="button" className={cx('space-chip', !value && 'on')} onClick={() => onChange(null)}>
        None
      </button>
      {s.spaces.map((sp) => (
        <button key={sp.id} type="button" className={cx('space-chip', value === sp.id && 'on')} style={projectVars(sp.color, s.dark)} onClick={() => onChange(sp.id)}>
          <span className="space-dot" />
          {sp.name}
        </button>
      ))}
    </div>
  );
}

/** One or more code folders. */
export function CodebaseInputs({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="codebase-inputs">
      {value.map((p, i) => (
        <div key={i} className="codebase-input">
          <PathInput value={p} onChange={(v) => onChange(value.map((x, j) => (j === i ? v : x)))} />
          {value.length > 1 && (
            <button type="button" className="icon-btn" title="Remove" onClick={() => onChange(value.filter((_, j) => j !== i))}>
              <X size={14} />
            </button>
          )}
        </div>
      ))}
      <button type="button" className="btn text small add-more" onClick={() => onChange([...value, ''])}>
        <Plus size={13} /> Another codebase
      </button>
    </div>
  );
}

export function NewProjectDialog() {
  const s = useStore();
  const [name, setName] = useState('');
  const [summary, setSummary] = useState('');
  const [codebases, setCodebases] = useState<string[]>(['']);
  const [spaceId, setSpaceId] = useState<string | null>(null);
  const [color, setColor] = useState(PROJECT_COLORS[s.projects.length % PROJECT_COLORS.length]);
  const [busy, setBusy] = useState(false);
  const opened = s.ui.newProject;
  useEffect(() => {
    if (!opened) return;
    setName('');
    setSummary('');
    setCodebases(['']);
    setSpaceId(typeof opened === 'object' ? opened.spaceId : s.spaceId);
    setColor(PROJECT_COLORS[s.allProjects.length % PROJECT_COLORS.length]);
  }, [opened]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!opened) return null;
  const close = () => s.setUi({ newProject: false });
  const submit = async () => {
    if (!name.trim()) return;
    setBusy(true);
    const paths = codebases.map((c) => c.trim()).filter(Boolean);
    const p = await s.createProject({
      name: name.trim(),
      summary,
      codebases: paths.map((path) => ({ id: '', label: '', path })),
      spaceId,
      color,
    });
    setBusy(false);
    if (p) {
      close();
      navigate(`/projects/${p.id}`);
    }
  };
  return (
    <Dialog title="New project" onClose={close}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Field label="Name">
          <input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Microtech" />
        </Field>
        <Field label="One-line summary">
          <input
            className="input"
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="Logistics platform for China → Karachi shipments"
          />
        </Field>
        <Field label="Codebase folders">
          <CodebaseInputs value={codebases} onChange={setCodebases} />
        </Field>
        {s.spaces.length > 0 && (
          <Field label="Space">
            <SpaceChips value={spaceId} onChange={setSpaceId} />
          </Field>
        )}
        <Field label="Color">
          <ColorPicker value={color} onChange={setColor} />
        </Field>
        <div className="dialog-actions">
          <button type="button" className="btn text" onClick={close}>
            Cancel
          </button>
          <button className="btn filled" disabled={!name.trim() || busy}>
            Create project
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function NewTaskDialog() {
  const s = useStore();
  const init = s.ui.newTask;
  if (!init) return null;
  return <NewTaskForm key={JSON.stringify(init)} />;
}

function NewTaskForm() {
  const s = useStore();
  const init = s.ui.newTask!;
  const firstProject = s.projects.find((p) => p.status !== 'archived');
  const [projectId, setProjectId] = useState(init.projectId || firstProject?.id || '');
  const [title, setTitle] = useState(init.title ?? '');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<Priority>(init.priority ?? 'none');
  const [plannedDate, setPlanned] = useState<string | null>(init.plannedDate ?? null);
  const [deadline, setDeadline] = useState<string | null>(init.deadline ?? null);
  const close = () => s.setUi({ newTask: null });
  if (!firstProject)
    return (
      <Dialog title="New task" onClose={close}>
        <p className="muted">Create a project first: every task belongs to a project.</p>
        <div className="dialog-actions">
          <button className="btn filled" onClick={() => s.setUi({ newTask: null, newProject: true })}>
            New project
          </button>
        </div>
      </Dialog>
    );
  const submit = async () => {
    if (!title.trim() || !projectId) return;
    const t = await s.createTask({
      title: title.trim(),
      projectId,
      description,
      priority,
      plannedDate,
      deadline,
      status: init.status ?? 'todo',
    });
    if (t) {
      s.toast(`Added ${t.id}`);
      close();
    }
  };
  return (
    <Dialog title="New task" onClose={close} width={520}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <input className="input big" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What needs doing?" />
        <textarea className="input" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Details (optional)" />
        <div className="field-row two">
          <Field label="Project">
            <ProjectSelect value={projectId} onChange={setProjectId} />
          </Field>
          <Field label="Priority">
            <select className="select" value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
              {PRIORITY_ORDER.map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_LABEL[p]}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Planned for">
          <DateField kind="planned" value={plannedDate} onChange={setPlanned} />
        </Field>
        <Field label="Deadline">
          <DateField kind="deadline" value={deadline} onChange={setDeadline} />
        </Field>
        <div className="dialog-actions">
          <span className="muted small grow">
            <PriorityIcon p={priority} /> Enter to add
          </span>
          <button type="button" className="btn text" onClick={close}>
            Cancel
          </button>
          <button className="btn filled" disabled={!title.trim()}>
            Add task
          </button>
        </div>
      </form>
    </Dialog>
  );
}
