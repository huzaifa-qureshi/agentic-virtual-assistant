import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type Board, type BoardItem, type BoardPatch, type BoardScreen, type NewBoardItem } from '../api';
import { useStore } from '../store';

export const newId = () => `b_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

type Undo = () => Promise<void>;

/**
 * A project's board with optimistic edits: changes show at once, save in the background,
 * and the file's version wins again once nothing is in flight. Reloads when the board
 * changes elsewhere (an agent, another window, a hand edit).
 */
export function useBoard(projectId: string) {
  const s = useStore();
  const [board, setBoard] = useState<Board | null>(null);
  const pending = useRef(0);
  const lastSaved = useRef<string | null>(null);
  const undos = useRef<Undo[]>([]);
  const current = useRef<Board | null>(null);
  current.current = board;

  const load = useCallback(async () => {
    try {
      const b = await api.board(projectId);
      if (pending.current) return;
      if (b.updatedAt !== lastSaved.current || !current.current) {
        lastSaved.current = b.updatedAt;
        setBoard(b);
      }
    } catch (e) {
      s.toast(e instanceof Error ? e.message : String(e), 'error');
    }
  }, [projectId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    undos.current = [];
    setBoard(null);
    lastSaved.current = null;
    load();
  }, [projectId, load]);

  useEffect(() => {
    if (current.current) load();
  }, [s.revision]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Apply locally now, then save; the saved board replaces ours once nothing else is pending. */
  const run = useCallback(
    async (local: (b: Board) => Board, save: () => Promise<Board | { board: Board }>) => {
      setBoard((b) => (b ? local(b) : b));
      pending.current++;
      try {
        const r = await save();
        const b = 'board' in r ? r.board : r;
        lastSaved.current = b.updatedAt;
        if (pending.current === 1) setBoard(b);
      } catch (e) {
        s.toast(e instanceof Error ? e.message : String(e), 'error');
        pending.current--;
        await load();
        return;
      }
      pending.current--;
    },
    [load], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const pushUndo = (u: Undo) => {
    undos.current.push(u);
    if (undos.current.length > 50) undos.current.shift();
  };

  const add = useCallback(
    async (items: NewBoardItem[], opts: { undo?: boolean } = {}) => {
      const withIds = items.map((i) => ({ ...i, id: i.id ?? newId(), createdAt: i.createdAt ?? new Date().toISOString() }));
      const maxZ = (b: Board) => b.items.reduce((m, i) => Math.max(m, i.z), 0);
      await run(
        (b) => ({ ...b, items: [...b.items, ...withIds.map((i, n) => ({ w: 240, h: 160, x: 0, y: 0, ...i, z: i.type === 'section' ? 0 : maxZ(b) + n + 1 }) as BoardItem)] }),
        () => api.addBoardItems(projectId, withIds),
      );
      if (opts.undo !== false) pushUndo(() => remove(withIds.map((i) => i.id!), { undo: false }));
      return withIds.map((i) => i.id!);
    },
    [projectId, run], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const patch = useCallback(
    async (p: BoardPatch, opts: { undo?: boolean } = {}) => {
      const b0 = current.current;
      if (opts.undo !== false && b0) {
        const before: BoardPatch = {
          items: (p.items ?? []).map((ch) => {
            const it = b0.items.find((i) => i.id === ch.id);
            const prev: Partial<BoardItem> & { id: string } = { id: ch.id };
            if (it) for (const k of Object.keys(ch) as Array<keyof BoardItem>) if (k !== 'id') (prev as any)[k] = it[k] ?? null;
            return prev;
          }),
          nodes: p.nodes ? Object.fromEntries(Object.keys(p.nodes).filter((k) => b0.nodes[k]).map((k) => [k, b0.nodes[k]])) : undefined,
        };
        pushUndo(() => patch(before, { undo: false }));
      }
      await run(
        (b) => ({
          ...b,
          nodes: p.nodes ? { ...b.nodes, ...p.nodes } : b.nodes,
          items: b.items.map((it) => {
            const ch = p.items?.find((c) => c.id === it.id);
            return ch ? { ...it, ...ch } : it;
          }),
        }),
        () => api.patchBoard(projectId, p),
      );
    },
    [projectId, run], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const remove = useCallback(
    async (ids: string[], opts: { undo?: boolean } = {}) => {
      const gone = current.current?.items.filter((i) => ids.includes(i.id)) ?? [];
      if (!gone.length) return;
      await run(
        (b) => ({ ...b, items: b.items.filter((i) => !ids.includes(i.id)) }),
        () => api.removeBoardItems(projectId, ids),
      );
      if (opts.undo !== false) pushUndo(() => add(gone, { undo: false }).then(() => undefined));
    },
    [projectId, run], // eslint-disable-line react-hooks/exhaustive-deps
  );

  /** Add or rename screens (the full list, in order). */
  const setScreens = useCallback(
    async (screens: BoardScreen[]) => {
      await run(
        (b) => ({ ...b, screens }),
        () => api.patchBoard(projectId, { screens }),
      );
    },
    [projectId, run],
  );

  /** Remove a screen and everything on it (its files go to the workspace trash). */
  const deleteScreen = useCallback(
    async (screenId: string) => {
      await run(
        (b) => ({ ...b, screens: b.screens.filter((s) => s.id !== screenId), items: b.items.filter((i) => i.screen !== screenId) }),
        () => api.deleteBoardScreen(projectId, screenId),
      );
      undos.current = [];
    },
    [projectId, run],
  );

  const undo = useCallback(async () => {
    const u = undos.current.pop();
    if (u) await u();
  }, []);

  return { board, add, patch, remove, undo, setScreens, deleteScreen, reload: load };
}

export type BoardApi = ReturnType<typeof useBoard>;
