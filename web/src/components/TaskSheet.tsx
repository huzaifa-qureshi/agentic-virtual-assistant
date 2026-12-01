import { useEffect, useState } from 'react';
import { Bot, ChevronRight, Play, Square, Trash2, X } from 'lucide-react';
import { api, type Task, type TimeEntry } from '../api';
import { useStore } from '../store';
import { projectVars } from '../theme';
import { STATUS_LABEL, PRIORITY_LABEL, formatDuration, entryMs, cx, fromDateKey, relDay } from '../util';
import { AutoTextarea, DateField, Dialog, PRIORITY_ORDER, PriorityIcon, ProjectSelect, Segmented, Sheet } from './ui';
import { TASK_STATUSES } from '../../../src/core/types';

const DETAILS_KEY = 'va.task.details';

/** "Due in 3 days", "Overdue by 2 days"… with a tone for the badge. */
function dueInfo(deadline: string | null, today: string, done: boolean): { text: string; tone: 'ok' | 'soon' | 'late' | 'done' } | null {
  if (!deadline) return null;
  const days = Math.round((fromDateKey(deadline).getTime() - fromDateKey(today).getTime()) / 86_400_000);
  if (done) return { text: 'Done', tone: 'done' };
  if (days < 0) return { text: `Overdue by ${-days} day${days === -1 ? '' : 's'}`, tone: 'late' };
  if (days === 0) return { text: 'Due today', tone: 'soon' };
  if (days === 1) return { text: 'Due tomorrow', tone: 'soon' };
  return { text: `Due in ${days} days`, tone: days <= 3 ? 'soon' : 'ok' };
}

const shortStamp = (iso: string) => new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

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
  // Secondary fields fold away; the choice sticks across tasks.
  const [details, setDetails] = useState(() => localStorage.getItem(DETAILS_KEY) === '1');
  const toggleDetails = () =>
    setDetails((d) => {
      localStorage.setItem(DETAILS_KEY, d ? '0' : '1');
      return !d;
    });
  const due = dueInfo(task.deadline, s.today, task.status === 'done');
  const saveTags = () => {
    const next = tags.split(',').map((t) => t.trim()).filter(Boolean);
    if (next.join(',') !== task.tags.join(',')) save({ tags: next });
  };

  return (
    <Sheet onClose={onClose} width={680}>
      <div className="sheet-head ts-head" style={project ? projectVars(project.color, s.dark) : undefined}>
        <div className="sheet-head-row">
          {project && (
            <span className="ts-project">
              <span className="pchip-dot" /> {project.name}
            </span>
          )}
          <span className="task-id mono">{task.id}</span>
          <div className="grow" />
          <button className={cx('ts-timer', running && 'on')} onClick={running ? s.stopTimer : () => s.startTimer(task.projectId, task.id)} title={running ? 'Stop timer' : 'Start timer'}>
            {running ? <Square size={11} /> : <Play size={12} />}
            {tracked > 0 ? formatDuration(tracked) : running ? 'Running' : 'Start timer'}
          </button>
          <button className="icon-btn" title="Delete task" onClick={() => setConfirmDelete(true)}>
            <Trash2 size={15} />
          </button>
          <button className="icon-btn" title="Close (Esc)" onClick={onClose}>
            <X size={17} />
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
      </div>

      <div className="sheet-body ts-body">
        <div className="ts-props">
          <span className="ts-label">Status</span>
          <div className="status-tabs" role="radiogroup" aria-label="Status">
            {TASK_STATUSES.map((v) => (
              <button key={v} role="radio" aria-checked={task.status === v} className={cx(v, task.status === v && 'on')} onClick={() => save({ status: v })}>
                <span className={cx('status-dot', v)} />
                {STATUS_LABEL[v]}
              </button>
            ))}
          </div>

          <span className="ts-label">Deadline</span>
          <div className="ts-due">
            <DateField kind="deadline" value={task.deadline} onChange={(v) => save({ deadline: v })} />
            {due && <span className={cx('due-badge', due.tone)}>{due.text}</span>}
          </div>
        </div>

        <div className="ts-desc">
          <div className="ts-section-head">
            <span className="ts-label">Description</span>
            <span className="field-hint">Markdown</span>
          </div>
          <AutoTextarea
            className="input desc"
            value={desc}
            placeholder="What needs to happen, acceptance criteria, links…"
            onChange={(e) => setDesc(e.target.value)}
            onBlur={() => desc !== task.description && save({ description: desc })}
          />
        </div>

        <div className={cx('ts-details', details && 'open')}>
          <button className="ts-details-toggle" onClick={toggleDetails} aria-expanded={details}>
            <ChevronRight size={14} className="ts-chev" />
            <span className="ts-label">Details</span>
            {!details && (
              <span className="ts-summary">
                {task.priority !== 'none' && (
                  <span className="chip mini">
                    <PriorityIcon p={task.priority} size={11} /> {PRIORITY_LABEL[task.priority]}
                  </span>
                )}
                {task.plannedDate && <span className="chip mini">Planned {relDay(task.plannedDate, s.today)}</span>}
                {task.estimateMinutes ? <span className="chip mini">{formatDuration(task.estimateMinutes * 60000)}</span> : null}
                {task.tags.map((t) => (
                  <span key={t} className="chip mini">
                    #{t}
                  </span>
                ))}
              </span>
            )}
          </button>
          {details && (
            <div className="ts-props compact">
              <span className="ts-label">Priority</span>
              <Segmented
                size="sm"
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

              <span className="ts-label" title="The day you intend to work on it">
                Planned for
              </span>
              <DateField kind="planned" value={task.plannedDate} onChange={(v) => save({ plannedDate: v })} />

              <span className="ts-label">Project</span>
              <ProjectSelect value={task.projectId} onChange={(id) => save({ projectId: id })} />

              <span className="ts-label">Estimate</span>
              <div className="datefield">
                {[15, 30, 60, 120].map((m) => (
                  <button key={m} type="button" className={cx('chip', task.estimateMinutes === m && 'on')} onClick={() => save({ estimateMinutes: task.estimateMinutes === m ? null : m })}>
                    {formatDuration(m * 60000)}
                  </button>
                ))}
                <input
                  key={task.estimateMinutes ?? 'none'}
                  className="input ts-mins"
                  type="number"
                  min={0}
                  step={15}
                  placeholder="min"
                  aria-label="Estimate in minutes"
                  defaultValue={task.estimateMinutes ?? ''}
                  onBlur={(e) => {
                    const v = e.target.value ? Number(e.target.value) : null;
                    if (v !== task.estimateMinutes) save({ estimateMinutes: v });
                  }}
                />
              </div>

              <span className="ts-label">Tags</span>
              <input
                className="input"
                value={tags}
                placeholder="comma, separated"
                onChange={(e) => setTags(e.target.value)}
                onBlur={saveTags}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              />
            </div>
          )}
        </div>

        <div className="meta ts-meta">
          {task.createdBy !== 'user' && (
            <span>
              <Bot size={12} /> Added by {task.createdBy}
            </span>
          )}
          <span>Created {shortStamp(task.createdAt)}</span>
          {task.completedAt && <span>Completed {shortStamp(task.completedAt)}</span>}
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
