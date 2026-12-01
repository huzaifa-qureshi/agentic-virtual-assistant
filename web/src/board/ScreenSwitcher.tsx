import { useState } from 'react';
import { ChevronDown, ChevronUp, Layers, Pencil, Plus, Trash2 } from 'lucide-react';
import type { BoardScreen } from '../api';
import { MAIN_SCREEN } from '../../../src/core/board';
import { cx } from '../util';

const COLLAPSED_KEY = 'va.screens.collapsed';

/** Floating list of a project's screens (canvases), top right of the board, like Figma's pages. */
export function ScreenSwitcher({
  screens,
  current,
  counts,
  onPick,
  onAdd,
  onRename,
  onDelete,
}: {
  screens: BoardScreen[];
  current: string;
  counts: Record<string, number>;
  onPick: (id: string) => void;
  onAdd: (name: string) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
}) {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSED_KEY) === '1');
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [confirm, setConfirm] = useState<string | null>(null);
  const active = screens.find((x) => x.id === current);

  const toggle = () => {
    setCollapsed((c) => {
      localStorage.setItem(COLLAPSED_KEY, c ? '0' : '1');
      return !c;
    });
  };
  const rename = (id: string) => {
    const name = draft.trim();
    if (name && name !== screens.find((x) => x.id === id)?.name) onRename(id, name);
    setEditing(null);
  };
  const create = () => {
    const name = newName.trim() || `Screen ${screens.length + 1}`;
    onAdd(name);
    setAdding(false);
    setNewName('');
  };
  // Typing here must not reach the board's shortcuts (Delete, Ctrl+A…).
  const stopKeys = (e: React.KeyboardEvent) => e.stopPropagation();

  if (collapsed) {
    return (
      <button className="board-ui screen-switch collapsed" onClick={toggle} title="Show screens">
        <Layers size={14} />
        <span className="ellipsis">{active?.name ?? 'Project'}</span>
        <ChevronDown size={13} className="muted" />
      </button>
    );
  }

  return (
    <div className="board-ui screen-switch" onPointerDown={(e) => e.stopPropagation()}>
      <div className="screen-head">
        <Layers size={14} />
        <span className="grow">Screens</span>
        <button className="icon-btn xs" title="New screen" onClick={() => setAdding(true)}>
          <Plus size={14} />
        </button>
        <button className="icon-btn xs" title="Hide" onClick={toggle}>
          <ChevronUp size={14} />
        </button>
      </div>
      {screens.map((sc) =>
        editing === sc.id ? (
          <form
            key={sc.id}
            className="menu-item editing"
            onSubmit={(e) => {
              e.preventDefault();
              rename(sc.id);
            }}
          >
            <input
              className="menu-input"
              autoFocus
              value={draft}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={() => rename(sc.id)}
              onKeyDown={(e) => {
                stopKeys(e);
                if (e.key === 'Escape') setEditing(null);
              }}
            />
          </form>
        ) : (
          <div
            key={sc.id}
            role="button"
            className={cx('menu-item', sc.id === current && 'on')}
            onClick={() => {
              setConfirm(null);
              onPick(sc.id);
            }}
            onDoubleClick={() => {
              setDraft(sc.name);
              setEditing(sc.id);
            }}
          >
            <span className="grow ellipsis">{sc.name}</span>
            {confirm === sc.id ? (
              <button
                className="menu-confirm"
                title={counts[sc.id] ? `Its ${counts[sc.id]} items go to the workspace trash` : undefined}
                onClick={(e) => {
                  e.stopPropagation();
                  setConfirm(null);
                  onDelete(sc.id);
                }}
              >
                Delete{counts[sc.id] ? ` + ${counts[sc.id]}` : ''}
              </button>
            ) : (
              <>
                <span className="menu-count">{counts[sc.id] || ''}</span>
                <span className="menu-acts">
                  <button
                    className="icon-btn xs"
                    title="Rename (or double-click)"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDraft(sc.name);
                      setEditing(sc.id);
                    }}
                  >
                    <Pencil size={12} />
                  </button>
                  {sc.id !== MAIN_SCREEN && (
                    <button
                      className="icon-btn xs"
                      title="Delete screen"
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirm(sc.id);
                      }}
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </span>
              </>
            )}
          </div>
        ),
      )}
      {adding && (
        <form
          className="menu-item new editing"
          onSubmit={(e) => {
            e.preventDefault();
            create();
          }}
        >
          <input
            className="menu-input"
            autoFocus
            placeholder={`Screen ${screens.length + 1}`}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onBlur={() => (newName.trim() ? create() : setAdding(false))}
            onKeyDown={(e) => {
              stopKeys(e);
              if (e.key === 'Escape') {
                setAdding(false);
                setNewName('');
              }
            }}
          />
        </form>
      )}
    </div>
  );
}
