import type { ReactNode } from 'react';
import { Code2, ExternalLink, FileText, Folder, GitBranch, Link2, Play, Plus, Square, SquareTerminal } from 'lucide-react';
import type { ClaudeSession, Codebase, DocInfo, GitInfo, Task } from '../api';
import { PixelMark } from '../components/TopBar';
import { cx, formatDuration, weekdayShort } from '../util';

/** The built-in project cards. Each has its own look; all share the footer action row. */

const stop = (fn: () => void) => (e: React.MouseEvent) => {
  e.stopPropagation();
  fn();
};

function Foot({ children }: { children: ReactNode }) {
  return <div className="node-foot">{children}</div>;
}

function Act({ icon, label, onClick }: { icon: ReactNode; label: string; onClick: () => void }) {
  return (
    <button className="node-act" onClick={stop(onClick)}>
      {icon} {label}
    </button>
  );
}

export function CodebaseCard({ c, git, onOpen }: { c: Codebase | null; git?: GitInfo | null; onOpen: (kind: 'vscode' | 'folder' | 'terminal') => void }) {
  if (!c) {
    return (
      <>
        <div className="term-head">
          <span className="term-dots">
            <i />
            <i />
            <i />
          </span>
          <span>codebase</span>
        </div>
        <div className="term-body muted">
          <span className="term-prompt">$</span> no folder linked yet
        </div>
        <Foot>
          <span className="node-foot-text">Add one in settings</span>
        </Foot>
      </>
    );
  }
  return (
    <>
      <div className="term-head">
        <span className="term-dots">
          <i />
          <i />
          <i />
        </span>
        <span className="term-name">{c.label}</span>
        {git?.branch && (
          <span className="term-branch">
            <GitBranch size={11} /> {git.branch}
          </span>
        )}
      </div>
      <div className="term-body">
        <div className="term-path" title={c.path}>
          <span className="term-prompt">~</span> {c.path}
        </div>
        {git?.commit ? (
          <div className="term-commit" title={git.commit}>
            <span className="term-prompt">●</span> {git.commit}
            {git.when && <span className="term-when"> · {git.when}</span>}
          </div>
        ) : (
          <div className="term-commit muted">
            <span className="term-prompt">●</span> {git === null ? 'not a git repo' : '…'}
          </div>
        )}
      </div>
      <Foot>
        <Act icon={<Code2 size={12} />} label="VS Code" onClick={() => onOpen('vscode')} />
        <Act icon={<Folder size={12} />} label="Folder" onClick={() => onOpen('folder')} />
        <Act icon={<SquareTerminal size={12} />} label="Terminal" onClick={() => onOpen('terminal')} />
      </Foot>
    </>
  );
}

export function ClaudeCard({ session, count, canStart, pinned, onContinue, onNew }: { session?: ClaudeSession; count: number; canStart: boolean; pinned: boolean; onContinue: () => void; onNew: () => void }) {
  return (
    <>
      <div className="claude-card">
        <div className="claude-head">
          <span className="claude-bot">
            <PixelMark size={18} />
          </span>
          <b>Claude Code</b>
          <span className={cx('claude-state', session && 'on')}>{session ? ago(session.updatedAt) : 'idle'}</span>
        </div>
        <div className={cx('claude-bubble', !session && 'empty')}>
          <span className="claude-text">{session ? session.title : canStart ? 'No sessions in this codebase yet.' : 'Link a codebase to start a session.'}</span>
        </div>
        {count > 1 && <div className="claude-more">+{count - 1} more session{count > 2 ? 's' : ''}</div>}
      </div>
      <Foot>
        {canStart ? (
          <>
            <Act icon={<Play size={11} />} label={pinned ? 'Resume pinned' : 'Continue'} onClick={onContinue} />
            <Act icon={<Plus size={12} />} label="New" onClick={onNew} />
          </>
        ) : (
          <span className="node-foot-text">{count} sessions</span>
        )}
      </Foot>
    </>
  );
}

const COLS: Array<{ key: Task['status']; label: string }> = [
  { key: 'backlog', label: 'Later' },
  { key: 'todo', label: 'To do' },
  { key: 'in_progress', label: 'Doing' },
  { key: 'done', label: 'Done' },
];

export function TasksCard({ tasks, onAdd }: { tasks: Task[]; onAdd: () => void }) {
  const open = tasks.filter((t) => t.status !== 'done').sort((a, b) => (a.status === 'in_progress' ? -1 : 0) - (b.status === 'in_progress' ? -1 : 0) || a.order - b.order);
  const max = Math.max(1, ...COLS.map((c) => tasks.filter((t) => t.status === c.key).length));
  return (
    <>
      <div className="mini-board">
        <div className="mini-head">
          <b>Tasks</b>
          <span className="muted small">{open.length} open</span>
        </div>
        <div className="mini-cols">
          {COLS.map((c) => {
            const n = tasks.filter((t) => t.status === c.key).length;
            return (
              <div key={c.key} className={cx('mini-col', c.key)}>
                <div className="mini-bar">
                  <span style={{ height: `${(n / max) * 100}%` }} />
                </div>
                <span className="mini-n">{n}</span>
                <span className="mini-label">{c.label}</span>
              </div>
            );
          })}
        </div>
        <div className="mini-list">
          {open.slice(0, 3).map((t) => (
            <div key={t.id} className="mini-task">
              <span className={cx('mini-dot', t.status)} />
              <span className="ellipsis">{t.title}</span>
            </div>
          ))}
          {!open.length && <div className="muted small">All clear.</div>}
        </div>
      </div>
      <Foot>
        <Act icon={<Plus size={12} />} label="Add task" onClick={onAdd} />
      </Foot>
    </>
  );
}

export function DocsCard({ docs, onNew }: { docs: DocInfo[]; onNew: () => void }) {
  return (
    <>
      <div className="paper-stack">
        <div className="paper">
          <div className="paper-head">
            <FileText size={14} />
            <b>Docs & notes</b>
            <span className="muted small">{docs.length}</span>
          </div>
          {docs.slice(0, 3).map((d) => (
            <div key={d.name} className="paper-line">
              {d.title}
            </div>
          ))}
          {!docs.length && <div className="paper-line muted">Specs, decisions, context</div>}
        </div>
      </div>
      <Foot>
        <Act icon={<Plus size={12} />} label="New doc" onClick={onNew} />
      </Foot>
    </>
  );
}

export function TimeCard({ days, total, state, onStart, onStop }: { days: Array<{ d: string; ms: number }>; total: number; state: 'running' | 'paused' | null; onStart: () => void; onStop: () => void }) {
  const max = Math.max(3_600_000, ...days.map((x) => x.ms));
  return (
    <>
      <div className={cx('time-card', state === 'running' && 'running')}>
        <div className="time-top">
          <span className="time-total">{formatDuration(total)}</span>
          <span className="muted small">{state ? (state === 'running' ? 'tracking now' : 'paused') : 'this week'}</span>
        </div>
        <div className="time-bars">
          {days.map((x) => (
            <div key={x.d} className="time-col" title={`${weekdayShort(x.d)} · ${formatDuration(x.ms)}`}>
              <div className="time-bar">
                {Array.from({ length: 6 }, (_, i) => (
                  <i key={i} className={x.ms / max > (5 - i) / 6 + 0.001 ? 'on' : ''} />
                ))}
              </div>
              <span>{weekdayShort(x.d).slice(0, 1)}</span>
            </div>
          ))}
        </div>
      </div>
      <Foot>{state ? <Act icon={<Square size={11} />} label="Stop" onClick={onStop} /> : <Act icon={<Play size={11} />} label="Start timer" onClick={onStart} />}</Foot>
    </>
  );
}

export function LinkNode({ label, target, kind, onOpen }: { label: string; target: string; kind: 'url' | 'folder' | 'file'; onOpen: () => void }) {
  return (
    <>
      <div className="node-main">
        <div className="node-head">
          <span className="node-icon">{kind === 'url' ? <Link2 size={16} /> : <Folder size={16} />}</span>
          <div className="node-titles">
            <div className="node-title">{label}</div>
            <div className="node-sub">{target}</div>
          </div>
        </div>
      </div>
      <Foot>
        <Act icon={<ExternalLink size={12} />} label="Open" onClick={onOpen} />
      </Foot>
    </>
  );
}

export function ago(iso: string) {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}
