import { useEffect, useState } from 'react';
import { Bot, Check, Play, Square, Trash2, X } from 'lucide-react';
import { api, type Task, type TimeEntry } from '../api';
import { useStore } from '../store';
import { projectVars } from '../theme';
import { STATUS_LABEL, PRIORITY_LABEL, formatDuration, entryMs, cx } from '../util';
import { AutoTextarea, DateField, Dialog, Field, PRIORITY_ORDER, PriorityIcon, ProjectSelect, Segmented, Sheet } from './ui';
import { TASK_STATUSES } from '../../../src/core/types';

export function TaskSheet() {
  const s = useStore();
  const task = s.tasks.find((t) => t.id === s.ui.taskId);
  const close = () => s.setUi({ taskId: null });
  if (!s.ui.taskId) return null;
  if (!task) {
    return (
      <Sheet onClose={close}>
        <div className="sheet-body">
          <p className="muted">This task no longer exists.</p>
        </div>
      </Sheet>
    );
  }
  return <TaskEditor key={task.id} task={task} onClose={close} />;
}

function TaskEditor({ task, onClose }: { task: Task; onClose: () => void }) {
  const s = useStore();
  const project = s.project(task.projectId);
  const [title, setTitle] = useState(task.title);
  const [desc, setDesc] = useState(task.description);
  const [tags, setTags] = useState(task.tags.join(', '));
  const [entries, setEntries] = useState<TimeEntry[]>([]);

  // Keep local drafts in sync when an agent edits the same task.
  useEffect(() => setTitle(task.title), [task.title]);
  useEffect(() => setDesc(task.description), [task.description]);
  useEffect(() => setTags(task.tags.join(', ')), [task.tags.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    api.entries('0000-01-01', '9999-12-31').then((all) => setEntries(all.filter((e) => e.taskId === task.id)), () => {});
  }, [task.id, s.revision]);

  const save = (patch: Partial<Task>) => s.updateTask(task.id, patch);
  const running = s.timer?.taskId === task.id;
  // Finished segments are already saved as entries; add only the live one.
  const live = running && s.timer?.running && s.timer.segmentStart ? Date.now() - new Date(s.timer.segmentStart).getTime() : 0;
  const tracked = entries.reduce((a, e) => a + entryMs(e), 0) + live;
  const [confirmDelete, setConfirmDelete] = useState(false);

  return (
    <Sheet onClose={onClose}>
      <div className="sheet-head" style={project ? projectVars(project.color, s.dark) : undefined}>
        <div className="sheet-head-row">
          <span className="task-id mono">{task.id}</span>
          <div className="grow" />
          <button className="icon-btn" title="Delete task" onClick={() => setConfirmDelete(true)}>
            <Trash2 size={15} />
          </button>
          <button className="icon-btn" title="Close" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <AutoTextarea
          className="title-input"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => title.trim() && title !== task.title && save({ title: title.trim() })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              (e.target as HTMLTextAreaElement).blur();
            }
          }}
        />
        <div className="sheet-actions">
          <button className={cx('btn', task.status === 'done' ? 'tonal' : 'filled')} onClick={() => save({ status: task.status === 'done' ? 'todo' : 'done' })}>
            <Check size={15} /> {task.status === 'done' ? 'Reopen' : 'Mark done'}
          </button>
          {running ? (
            <button className="btn outline" onClick={s.stopTimer}>
              <Square size={13} /> Stop timer
            </button>
          ) : (
            <button className="btn outline" onClick={() => s.startTimer(task.projectId, task.id)}>
              <Play size={14} /> Start timer
            </button>
          )}
          <span className="muted small">{tracked > 0 ? `${formatDuration(tracked)} tracked` : 'No time tracked yet'}</span>
        </div>
      </div>
      <div className="sheet-body">
        <Field label="Status">
          <Segmented value={task.status} options={TASK_STATUSES.map((v) => ({ value: v, label: STATUS_LABEL[v] }))} onChange={(v) => save({ status: v })} />
        </Field>
        <Field label="Priority">
          <Segmented
            value={task.priority}
            options={PRIORITY_ORDER.map((p) => ({
              value: p,
              label: (
                <span className="prio-opt">
                  <PriorityIcon p={p} /> {p === 'none' ? 'None' : PRIORITY_LABEL[p]}
                </span>
              ),
            }))}
            onChange={(v) => save({ priority: v })}
          />
        </Field>
        <div className="field-row">
          <Field label="Planned for" hint="The day you intend to work on it">
            <DateField kind="planned" value={task.plannedDate} onChange={(v) => save({ plannedDate: v })} />
          </Field>
        </div>
        <div className="field-row">
          <Field label="Deadline" hint="Hard due date, if there is one">
            <DateField kind="deadline" value={task.deadline} onChange={(v) => save({ deadline: v })} />
          </Field>
        </div>
        <div className="field-row two">
          <Field label="Project">
            <ProjectSelect value={task.projectId} onChange={(id) => save({ projectId: id })} />
          </Field>
          <Field label="Estimate (min)">
            <input
              className="input"
              type="number"
              min={0}
              step={15}
              defaultValue={task.estimateMinutes ?? ''}
              onBlur={(e) => {
                const v = e.target.value ? Number(e.target.value) : null;
                if (v !== task.estimateMinutes) save({ estimateMinutes: v });
              }}
            />
          </Field>
        </div>
        <Field label="Tags">
          <input
            className="input"
            value={tags}
            placeholder="comma, separated"
            onChange={(e) => setTags(e.target.value)}
            onBlur={() => {
              const next = tags.split(',').map((t) => t.trim()).filter(Boolean);
              if (next.join(',') !== task.tags.join(',')) save({ tags: next });
            }}
          />
        </Field>
        <Field label="Description">
          <AutoTextarea
            className="input desc"
            value={desc}
            placeholder="Details, acceptance criteria, links… (Markdown)"
            onChange={(e) => setDesc(e.target.value)}
            onBlur={() => desc !== task.description && save({ description: desc })}
          />
        </Field>
        <div className="meta">
          {task.createdBy !== 'user' && (
            <span>
              <Bot size={12} /> Added by {task.createdBy}
            </span>
          )}
          <span>Created {new Date(task.createdAt).toLocaleString()}</span>
          {task.completedAt && <span>Completed {new Date(task.completedAt).toLocaleString()}</span>}
        </div>
      </div>
      {confirmDelete && (
        <Dialog title={`Delete ${task.id}?`} onClose={() => setConfirmDelete(false)} width={400}>
          <p className="muted">“{task.title}” moves to the workspace trash (.va/trash), so it can be recovered from the folder.</p>
          <div className="dialog-actions">
            <button className="btn text" onClick={() => setConfirmDelete(false)}>
              Cancel
            </button>
            <button
              className="btn danger"
              onClick={() => {
                s.deleteTask(task.id);
                onClose();
              }}
            >
              Delete
            </button>
          </div>
        </Dialog>
      )}
    </Sheet>
  );
}
