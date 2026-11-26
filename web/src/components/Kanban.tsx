import { useMemo, useRef, useState } from 'react';
import { Bot, CalendarDays, Flag, Play, Plus, Square } from 'lucide-react';
import type { Task, TaskStatus } from '../api';
import { useStore } from '../store';
import { projectVars } from '../theme';
import { addDays, cx, relDay, STATUS_LABEL } from '../util';
import { PriorityIcon, ProjectChip } from './ui';
import { TASK_STATUSES } from '../../../src/core/types';

export function CheckCircle({ done, onToggle, size = 20 }: { done: boolean; onToggle: () => void; size?: number }) {
  return (
    <button
      className={cx('check', done && 'on')}
      style={{ width: size, height: size }}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      aria-label={done ? 'Mark not done' : 'Mark done'}
    >
      {done && (
        <svg viewBox="0 0 10 10" width={size * 0.55} height={size * 0.55} shapeRendering="crispEdges">
          <path d="M1 5h1v1h1v1h1V6h1V5h1V4h1V3h1V2h1v1H9v1H8v1H7v1H6v1H5v1H4V8H3V7H2V6H1z" fill="currentColor" />
        </svg>
      )}
    </button>
  );
}

export function DateChips({ task }: { task: Task }) {
  const { today } = useStore();
  const overdue = task.deadline && task.deadline < today && task.status !== 'done';
  const near = task.deadline && !overdue && task.deadline <= addDays(today, 2) && task.status !== 'done';
  return (
    <>
      {task.plannedDate && (
        <span className={cx('chip mini', task.plannedDate < today && task.status !== 'done' && 'warn')} title="Planned for">
          <CalendarDays size={11} /> {relDay(task.plannedDate, today)}
        </span>
      )}
      {task.deadline && (
        <span className={cx('chip mini', overdue && 'danger', near && 'warn')} title="Deadline">
          <Flag size={11} /> {relDay(task.deadline, today)}
        </span>
      )}
    </>
  );
}

export function TaskCard({ task, showProject, onDragStart }: { task: Task; showProject?: boolean; onDragStart?: (e: React.DragEvent) => void }) {
  const s = useStore();
  const p = s.project(task.projectId);
  const running = s.timer?.taskId === task.id;
  return (
    <div
      className={cx('tcard', task.status === 'done' && 'done', running && 'running')}
      draggable={!!onDragStart}
      onDragStart={onDragStart}
      onClick={() => s.setUi({ taskId: task.id })}
      style={p ? projectVars(p.color, s.dark) : undefined}
    >
      <div className="tcard-row">
        <CheckCircle done={task.status === 'done'} onToggle={() => s.updateTask(task.id, { status: task.status === 'done' ? 'todo' : 'done' })} size={18} />
        <div className="tcard-title">{task.title}</div>
      </div>
      <div className="tcard-meta">
        <PriorityIcon p={task.priority} size={12} />
        <span className="task-id mono">{task.id}</span>
        {showProject && <ProjectChip project={p} />}
        <DateChips task={task} />
        {task.createdBy !== 'user' && (
          <span className="chip mini ghost" title={`Added by ${task.createdBy}`}>
            <Bot size={11} />
          </span>
        )}
        <span className="grow" />
        {task.status !== 'done' && (
          <button
            className={cx('icon-btn xs tcard-play', running && 'on')}
            title={running ? 'Stop timer' : 'Start timer'}
            onClick={(e) => {
              e.stopPropagation();
              running ? s.stopTimer() : s.startTimer(task.projectId, task.id);
            }}
          >
            {running ? <Square size={11} /> : <Play size={12} />}
          </button>
        )}
      </div>
    </div>
  );
}

export function Kanban({ projectId, search = '' }: { projectId?: string; search?: string }) {
  const s = useStore();
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<{ status: TaskStatus; index: number } | null>(null);
  const [showAllDone, setShowAllDone] = useState(false);

  const columns = useMemo(() => {
    const q = search.trim().toLowerCase();
    const live = new Set(s.projects.filter((p) => p.status !== 'archived' || p.id === projectId).map((p) => p.id));
    const list = s.tasks.filter(
      (t) => (projectId ? t.projectId === projectId : live.has(t.projectId)) && (!q || `${t.id} ${t.title} ${t.tags.join(' ')}`.toLowerCase().includes(q)),
    );
    const by: Record<TaskStatus, Task[]> = { backlog: [], todo: [], in_progress: [], done: [] };
    for (const t of list) by[t.status].push(t);
    for (const k of TASK_STATUSES) by[k].sort((a, b) => a.order - b.order);
    by.done.sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''));
    return by;
  }, [s.tasks, s.projects, projectId, search]);

  const drop = (status: TaskStatus, index: number) => {
    const id = dragId;
    setDragId(null);
    setOver(null);
    if (!id) return;
    const col = columns[status].filter((t) => t.id !== id);
    const before = col[index - 1];
    const after = col[index];
    let order: number;
    if (before && after) order = (before.order + after.order) / 2;
    else if (before) order = before.order + 1000;
    else if (after) order = after.order - 1000;
    else order = Date.now();
    const t = s.tasks.find((x) => x.id === id);
    if (!t || (t.status === status && t.order === order)) return;
    s.updateTask(id, { status, order });
  };

  return (
    <div className="kanban">
      {TASK_STATUSES.map((status) => {
        let tasks = columns[status];
        const hidden = status === 'done' && !showAllDone ? Math.max(0, tasks.length - 12) : 0;
        if (hidden) tasks = tasks.slice(0, 12);
        return (
          <Column
            key={status}
            status={status}
            tasks={tasks}
            count={columns[status].length}
            projectId={projectId}
            dragging={!!dragId}
            overIndex={over?.status === status ? over.index : null}
            onOver={(index) => setOver({ status, index })}
            onDrop={(index) => drop(status, index)}
            onDragStart={(id) => setDragId(id)}
            footer={
              hidden ? (
                <button className="btn text small" onClick={() => setShowAllDone(true)}>
                  Show {hidden} older
                </button>
              ) : null
            }
          />
        );
      })}
    </div>
  );
}

function Column(props: {
  status: TaskStatus;
  tasks: Task[];
  count: number;
  projectId?: string;
  dragging: boolean;
  overIndex: number | null;
  onOver: (index: number) => void;
  onDrop: (index: number) => void;
  onDragStart: (id: string) => void;
  footer?: React.ReactNode;
}) {
  const s = useStore();
  const listRef = useRef<HTMLDivElement>(null);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');

  const indexAt = (y: number) => {
    const cards = [...(listRef.current?.querySelectorAll<HTMLElement>('.tcard') ?? [])];
    for (let i = 0; i < cards.length; i++) {
      const r = cards[i].getBoundingClientRect();
      if (y < r.top + r.height / 2) return i;
    }
    return cards.length;
  };

  const add = async () => {
    const t = title.trim();
    const projectId = props.projectId ?? s.projects.find((p) => p.status !== 'archived')?.id;
    if (!t || !projectId) return;
    setTitle('');
    await s.createTask({ title: t, projectId, status: props.status });
  };

  return (
    <section
      className={cx('kcol', `k-${props.status}`, props.dragging && 'droppable')}
      onDragOver={(e) => {
        e.preventDefault();
        props.onOver(indexAt(e.clientY));
      }}
      onDrop={(e) => {
        e.preventDefault();
        props.onDrop(indexAt(e.clientY));
      }}
    >
      <header className="kcol-head">
        <span className={cx('status-dot', props.status)} />
        <span className="kcol-title">{STATUS_LABEL[props.status]}</span>
        <span className="kcol-count">{props.count}</span>
        <span className="grow" />
        <button className="icon-btn xs" title="Add task" onClick={() => setAdding(true)}>
          <Plus size={14} />
        </button>
      </header>
      <div className="kcol-list" ref={listRef}>
        {props.tasks.map((t, i) => (
          <div key={t.id} className="kslot">
            {props.overIndex === i && <div className="drop-line" />}
            <TaskCard
              task={t}
              showProject={!props.projectId}
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', t.id);
                props.onDragStart(t.id);
              }}
            />
          </div>
        ))}
        {props.overIndex === props.tasks.length && <div className="drop-line" />}
        {adding ? (
          <input
            className="input kadd"
            autoFocus
            value={title}
            placeholder="Task title, Enter to add"
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') add();
              if (e.key === 'Escape') {
                e.preventDefault();
                setAdding(false);
                setTitle('');
              }
            }}
            onBlur={() => {
              if (!title.trim()) setAdding(false);
            }}
          />
        ) : (
          props.status !== 'done' && (
            <button className="kadd-btn" onClick={() => setAdding(true)}>
              <Plus size={13} /> Add
            </button>
          )
        )}
        {props.footer}
      </div>
    </section>
  );
}
