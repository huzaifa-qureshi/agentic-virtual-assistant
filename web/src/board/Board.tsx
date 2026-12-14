import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Bot, Check, Copy, ExternalLink, FileDown, Frame, ImagePlus, Layers, LayoutGrid, Link2, Maximize, Minus, Palette, Plus, StickyNote, Trash2, X,
} from 'lucide-react';
import { api, MODE, type BoardItem, type BoardScreen, type NewBoardItem, type Project } from '../api';
import { useStore } from '../store';
import { projectVars } from '../theme';
import { cx } from '../util';
import { boardMarkdown, IMAGE_EXT, itemsInSection, MAIN_SCREEN, screenItems, VIDEO_EXT } from '../../../src/core/board';
import { newId, useBoard } from './useBoard';
import { FileBody, ImageBody, LinkBody, NOTE_COLORS, NoteBody, SwatchBody, useAssetUrl, VideoBody } from './items';
import { ScreenSwitcher } from './ScreenSwitcher';

export interface SystemNode {
  id: string;
  className?: string;
  content: ReactNode;
  onOpen: () => void;
}

export const NODE_W = 260;

function defaultPos(index: number) {
  const col = index % 3;
  const row = Math.floor(index / 3);
  return { x: (col - 1) * (NODE_W + 56) - NODE_W / 2, y: row * 250 - 150 };
}

type Drag =
  | { kind: 'pan'; sx: number; sy: number; ox: number; oy: number }
  | { kind: 'box'; sx: number; sy: number; bx: number; by: number; add: boolean }
  | { kind: 'node'; id: string; sx: number; sy: number; ox: number; oy: number; moved: boolean }
  | { kind: 'items'; sx: number; sy: number; origin: Record<string, { x: number; y: number }>; moved: boolean }
  | { kind: 'resize'; id: string; sx: number; sy: number; ow: number; oh: number; ratio: number | null };

const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

type View = { x: number; y: number; k: number };

export function Board({
  project,
  systemNodes: allNodes,
  head,
  screen: wanted,
  onScreen,
}: {
  project: Project;
  systemNodes: SystemNode[];
  head: ReactNode;
  /** Screen (canvas) to show; unknown ids fall back to the main screen. */
  screen: string;
  onScreen: (id: string) => void;
}) {
  const s = useStore();
  const { board, add: addRaw, patch, remove, undo, setScreens, deleteScreen } = useBoard(project.id);
  const screens = board?.screens ?? [];
  const screen = !board || screens.some((x) => x.id === wanted) ? wanted : MAIN_SCREEN;
  // The project cards live on the main screen only.
  const systemNodes = screen === MAIN_SCREEN ? allNodes : [];
  // Everything added from here lands on the screen in view.
  const add = (list: NewBoardItem[], opts?: { undo?: boolean }) => addRaw(list.map((i) => ({ screen, ...i })), opts);
  const wrap = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const colorInput = useRef<HTMLInputElement>(null);
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const [sel, setSel] = useState<string[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [live, setLive] = useState<Record<string, { x: number; y: number; w?: number; h?: number }>>({});
  const [box, setBox] = useState<null | { x: number; y: number; w: number; h: number }>(null);
  const [lightbox, setLightbox] = useState<BoardItem | null>(null);
  const [popover, setPopover] = useState<null | 'link' | 'export'>(null);
  const [linkDraft, setLinkDraft] = useState('');
  const [colorFor, setColorFor] = useState<string | null>(null);
  const drag = useRef<Drag | null>(null);
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const items = useMemo(() => (board ? screenItems(board, screen) : []), [board, screen]);

  // ---------- coordinates ----------
  const toBoard = useCallback(
    (cx: number, cy: number) => {
      const r = wrap.current!.getBoundingClientRect();
      return { x: (cx - r.left - view.x) / view.k, y: (cy - r.top - view.y) / view.k };
    },
    [view],
  );
  const center = () => {
    const r = wrap.current!.getBoundingClientRect();
    return { x: (r.width / 2 - view.x) / view.k, y: (r.height / 2 - view.y) / view.k };
  };
  const dropPoint = () => pointer.current ?? center();

  // Each screen keeps its own pan and zoom while the project is open.
  const views = useRef<Record<string, View>>({});
  // Which screen `view` belongs to; until the first placement it belongs to none.
  const viewOf = useRef<{ project: string; screen: string } | null>(null);
  if (viewOf.current?.project === project.id) views.current[viewOf.current.screen] = view;
  useEffect(() => {
    if (viewOf.current?.project !== project.id) views.current = {};
    viewOf.current = { project: project.id, screen };
    const r = wrap.current?.getBoundingClientRect();
    const saved = views.current[screen];
    if (saved) setView(saved);
    else if (r) setView({ x: r.width / 2, y: r.height / 2.4, k: 1 });
    setSel([]);
    setEditing(null);
    setPopover(null);
  }, [project.id, screen]);

  // ---------- built-in cards: saved spot, or the first free grid slot ----------
  const nodePos = useMemo(() => {
    const out: Record<string, { x: number; y: number }> = {};
    const taken: Array<{ x: number; y: number }> = [];
    const saved = board?.nodes ?? {};
    for (const n of systemNodes) if (saved[n.id]) taken.push((out[n.id] = saved[n.id]));
    const free = (p: { x: number; y: number }) => taken.every((t) => Math.abs(t.x - p.x) >= NODE_W + 8 || Math.abs(t.y - p.y) >= 230);
    systemNodes.forEach((n, i) => {
      if (out[n.id]) return;
      let k = i;
      while (!free(defaultPos(k)) && k < i + 60) k++;
      taken.push((out[n.id] = defaultPos(k)));
    });
    return out;
  }, [systemNodes.map((n) => n.id).join('|'), board?.nodes]); // eslint-disable-line react-hooks/exhaustive-deps

  const geo = (it: BoardItem) => ({ ...it, ...(live[it.id] ?? {}) });

  // ---------- view ----------
  const zoomAt = (factor: number, px?: number, py?: number) => {
    const r = wrap.current!.getBoundingClientRect();
    const cx = px ?? r.width / 2;
    const cy = py ?? r.height / 2;
    setView((v) => {
      const k = Math.min(2.5, Math.max(0.2, v.k * factor));
      return { k, x: cx - ((cx - v.x) * k) / v.k, y: cy - ((cy - v.y) * k) / v.k };
    });
  };
  const fit = () => {
    const r = wrap.current?.getBoundingClientRect();
    const rects = [
      ...systemNodes.map((n) => ({ x: nodePos[n.id].x, y: nodePos[n.id].y, w: NODE_W, h: 170 })),
      ...items.map((i) => ({ x: i.x, y: i.y, w: i.w, h: i.h })),
    ];
    if (!r || !rects.length) return;
    const minX = Math.min(...rects.map((p) => p.x));
    const maxX = Math.max(...rects.map((p) => p.x + p.w));
    const minY = Math.min(...rects.map((p) => p.y));
    const maxY = Math.max(...rects.map((p) => p.y + p.h));
    const k = Math.min(1.25, Math.max(0.2, Math.min((r.width - 160) / (maxX - minX), (r.height - 200) / (maxY - minY))));
    setView({ k, x: r.width / 2 - ((minX + maxX) / 2) * k, y: r.height / 2 - ((minY + maxY) / 2) * k });
  };

  // ---------- adding things ----------
  const imageSize = (blob: Blob) =>
    new Promise<{ w: number; h: number }>((resolve) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve({ w: img.naturalWidth || 320, h: img.naturalHeight || 240 });
      };
      img.onerror = () => resolve({ w: 320, h: 240 });
      img.src = url;
    });

  const addFiles = async (files: File[], at = dropPoint()) => {
    let dx = 0;
    const big = files.some((f) => f.size > 8 * 1024 * 1024);
    if (big) s.toast('Uploading…');
    const ids: string[] = [];
    for (const f of files) {
      try {
        const name = f.name && f.name !== 'image.png' ? f.name : `pasted-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.${(f.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`;
        const isImage = f.type.startsWith('image/') || IMAGE_EXT.test(name);
        const isVideo = f.type.startsWith('video/') || VIDEO_EXT.test(name);
        const up = await api.uploadBoardAsset(project.id, f, name);
        let w = 260;
        let h = 76;
        let type: BoardItem['type'] = 'file';
        if (isImage) {
          const n = await imageSize(f);
          w = Math.min(380, n.w);
          h = Math.round((w * n.h) / n.w);
          type = 'image';
        } else if (isVideo) {
          w = 380;
          h = 214;
          type = 'video';
        }
        ids.push(...(await add([{ type, file: up.file, name: up.name, size: up.size, x: Math.round(at.x + dx - w / 2), y: Math.round(at.y - h / 2), w, h }])));
        dx += w + 24;
      } catch (e) {
        s.toast(e instanceof Error ? e.message : String(e), 'error');
      }
    }
    if (ids.length) setSel(ids);
  };

  const addLink = async (url: string, at = dropPoint()) => {
    const [id] = await add([{ type: 'link', url, x: Math.round(at.x - 150), y: Math.round(at.y - 55), w: 300, h: 92 }]);
    setSel([id]);
    const yt = /youtu\.?be/.test(url);
    const meta = await api.linkPreview(url);
    const h = yt ? 270 : meta?.image ? 250 : meta?.description ? 112 : 92;
    if (meta || h !== 92) await patch({ items: [{ id, meta, h }] }, { undo: false });
  };

  const addNote = async (text = '', at = dropPoint(), edit = true) => {
    const [id] = await add([{ type: 'note', text, color: NOTE_COLORS[0], x: Math.round(at.x - 120), y: Math.round(at.y - 70), w: 240, h: text ? Math.min(400, 70 + text.split('\n').length * 20) : 150 }]);
    setSel([id]);
    if (edit) setEditing(id);
  };

  const addSection = async () => {
    const c = center();
    const [id] = await add([{ type: 'section', text: 'Section', color: NOTE_COLORS[4], x: Math.round(c.x - 320), y: Math.round(c.y - 200), w: 640, h: 400 }]);
    setSel([id]);
    setEditing(id);
  };

  const addSwatch = async () => {
    const c = center();
    const palette = ['#7C8CF8', '#F2994A', '#3DBE7A', '#EB5757', '#2EC4B6', '#E36DA6'];
    const [id] = await add([{ type: 'swatch', color: palette[items.filter((i) => i.type === 'swatch').length % palette.length], x: Math.round(c.x - 70), y: Math.round(c.y - 75), w: 140, h: 150 }]);
    setSel([id]);
    setColorFor(id);
    requestAnimationFrame(() => colorInput.current?.click());
  };

  // ---------- paste & drop ----------
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (isTyping(e.target) || !e.clipboardData) return;
      const files = [...e.clipboardData.files];
      if (files.length) {
        e.preventDefault();
        addFiles(files);
        return;
      }
      const text = e.clipboardData.getData('text/plain').trim();
      if (!text) return;
      e.preventDefault();
      if (/^https?:\/\/\S+$/i.test(text)) addLink(text);
      else addNote(text, dropPoint(), false);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  // ---------- keyboard ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || lightbox) return;
      const mod = e.ctrlKey || e.metaKey;
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel.length) {
        e.preventDefault();
        remove(sel);
        setSel([]);
      } else if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        undo();
      } else if (mod && e.key.toLowerCase() === 'd' && sel.length) {
        e.preventDefault();
        const copies = items.filter((i) => sel.includes(i.id)).map(({ id: _id, z: _z, createdAt: _c, ...rest }) => ({ ...rest, x: rest.x + 24, y: rest.y + 24 }) as NewBoardItem);
        add(copies).then(setSel);
      } else if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setSel(items.map((i) => i.id));
      } else if (e.key === 'Escape') {
        setSel([]);
        setPopover(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ---------- pointer ----------
  const startItemDrag = (e: React.PointerEvent, it: BoardItem) => {
    if (editing === it.id) return;
    const t = e.target as HTMLElement;
    if (t.closest('button, a, input, textarea, video, iframe, .resize-handle, .item-bar')) return;
    e.stopPropagation();
    let next = sel;
    if (e.shiftKey) next = sel.includes(it.id) ? sel.filter((x) => x !== it.id) : [...sel, it.id];
    else if (!sel.includes(it.id)) next = [it.id];
    setSel(next);
    // Moving a section carries everything inside it.
    const moving = new Set(next);
    for (const id of next) {
      const sec = items.find((i) => i.id === id && i.type === 'section');
      if (sec) itemsInSection(items, sec).forEach((i) => moving.add(i.id));
    }
    const origin: Record<string, { x: number; y: number }> = {};
    for (const i of items) if (moving.has(i.id)) origin[i.id] = { x: i.x, y: i.y };
    drag.current = { kind: 'items', sx: e.clientX, sy: e.clientY, origin, moved: false };
    wrap.current!.setPointerCapture(e.pointerId);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('.board-ui, .node, .bitem')) return;
    setPopover(null);
    // Blur (which saves) rather than unmount the editor.
    if (editing && isTyping(document.activeElement)) (document.activeElement as HTMLElement).blur();
    else if (editing) setEditing(null);
    if (e.shiftKey) {
      const p = toBoard(e.clientX, e.clientY);
      drag.current = { kind: 'box', sx: e.clientX, sy: e.clientY, bx: p.x, by: p.y, add: true };
    } else {
      setSel([]);
      drag.current = { kind: 'pan', sx: e.clientX, sy: e.clientY, ox: view.x, oy: view.y };
    }
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (wrap.current) pointer.current = toBoard(e.clientX, e.clientY);
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.sx) / view.k;
    const dy = (e.clientY - d.sy) / view.k;
    if (d.kind === 'pan') setView((v) => ({ ...v, x: d.ox + (e.clientX - d.sx), y: d.oy + (e.clientY - d.sy) }));
    else if (d.kind === 'node') {
      if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
      setLive((l) => ({ ...l, [d.id]: { x: Math.round(d.ox + dx), y: Math.round(d.oy + dy) } }));
    } else if (d.kind === 'items') {
      if (Math.abs(dx) + Math.abs(dy) > 2) d.moved = true;
      const next: typeof live = {};
      for (const [id, o] of Object.entries(d.origin)) next[id] = { x: Math.round(o.x + dx), y: Math.round(o.y + dy) };
      setLive(next);
    } else if (d.kind === 'resize') {
      let w = Math.max(80, Math.round(d.ow + dx));
      let h = Math.max(50, Math.round(d.oh + dy));
      if (d.ratio) h = Math.round(w / d.ratio);
      const it = items.find((i) => i.id === d.id)!;
      setLive({ [d.id]: { x: it.x, y: it.y, w, h } });
    } else if (d.kind === 'box') {
      const p = toBoard(e.clientX, e.clientY);
      setBox({ x: Math.min(p.x, d.bx), y: Math.min(p.y, d.by), w: Math.abs(p.x - d.bx), h: Math.abs(p.y - d.by) });
    }
  };

  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.kind === 'node') {
      if (!d.moved) systemNodes.find((n) => n.id === d.id)?.onOpen();
      else if (live[d.id]) patch({ nodes: { [d.id]: live[d.id] } });
    } else if (d.kind === 'items' && d.moved) {
      patch({ items: Object.entries(live).map(([id, p]) => ({ id, x: p.x, y: p.y })) });
    } else if (d.kind === 'resize' && live[d.id]) {
      const p = live[d.id];
      patch({ items: [{ id: d.id, w: p.w, h: p.h }] });
    } else if (d.kind === 'box' && box) {
      const hit = items.filter((i) => i.x < box.x + box.w && i.x + i.w > box.x && i.y < box.y + box.h && i.y + i.h > box.y).map((i) => i.id);
      setSel((cur) => [...new Set([...cur, ...hit])]);
    }
    setBox(null);
    // Keep the dragged positions until the board state catches up.
    requestAnimationFrame(() => setLive({}));
  };

  // ---------- item actions ----------
  const absPath = (file: string) => {
    const rel = `projects/${project.id}/board/${file}`;
    return MODE === 'runtime' && s.app?.workspace?.path ? `${s.app.workspace.path}\\${rel.replace(/\//g, '\\')}` : rel;
  };
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      s.toast(`${what} copied`);
    } catch {
      s.toast(text);
    }
  };
  const forClaude = (it: BoardItem) => {
    if (it.file) return copy(absPath(it.file), 'File path');
    if (it.type === 'link') return copy(it.url ?? '', 'Link');
    if (it.type === 'swatch') return copy(it.color ?? '', 'Color');
    if (it.type === 'section') {
      const md = boardMarkdown({ ...board!, items }, { projectName: project.name, assetPath: absPath, sectionId: it.id });
      return copy(md, 'Section as Markdown');
    }
    return copy(it.text ?? '', 'Note');
  };
  /** Send items to another screen; a section takes what's inside it along. */
  const moveTo = (ids: string[], to: string) => {
    const moving = new Set(ids);
    for (const id of ids) {
      const sec = items.find((i) => i.id === id && i.type === 'section');
      if (sec) itemsInSection(items, sec).forEach((i) => moving.add(i.id));
    }
    patch({ items: [...moving].map((id) => ({ id, screen: to })) });
    setSel([]);
    setHover(null);
    const name = screens.find((x) => x.id === to)?.name ?? 'screen';
    s.toast(`Moved ${moving.size === 1 ? '1 item' : `${moving.size} items`} to ${name} (Ctrl Z to undo)`);
  };

  const openItem = async (it: BoardItem) => {
    if (it.type === 'image' || it.type === 'video') return setLightbox(it);
    if (it.type === 'link' && it.url) return void (/^https?:\/\//i.test(it.url) && window.open(it.url, '_blank', 'noopener'));
    if (it.type === 'note' || it.type === 'section') return setEditing(it.id);
    if (it.type === 'swatch') {
      setColorFor(it.id);
      return colorInput.current?.click();
    }
    if (it.file) {
      const r = await api.open('folder', absPath(it.file)).catch((e) => ({ ok: false, message: e.message }));
      if (r?.message) s.toast(r.message, r.ok ? 'info' : 'error');
    }
  };

  const exportSpec = async (sectionId: string | null) => {
    const sec = items.find((i) => i.id === sectionId);
    const title = sec ? sec.text || 'Section' : `${project.name} board`;
    const md = boardMarkdown({ ...board!, items }, { projectName: project.name, assetPath: absPath, sectionId, title });
    const name = `${title.replace(/[<>:"/\\|?*]/g, '-').trim() || 'Board'}.md`;
    try {
      await api.writeDoc(project.id, name, md);
      s.toast(`Saved to docs as ${name}`);
      setPopover(null);
    } catch (e) {
      s.toast(e instanceof Error ? e.message : String(e), 'error');
    }
  };

  // ---------- render ----------
  const ordered = [...items].sort((a, b) => (a.type === 'section' ? -1 : 0) - (b.type === 'section' ? -1 : 0) || a.z - b.z);
  const sections = items.filter((i) => i.type === 'section');
  const single = sel.length === 1 ? items.find((i) => i.id === sel[0]) : undefined;
  const barFor = hover && !drag.current ? items.find((i) => i.id === hover) : single;

  const body = (it: BoardItem) => {
    switch (it.type) {
      case 'note':
        return (
          <NoteBody
            item={it}
            editing={editing === it.id}
            onDone={(text, height) => {
              setEditing(null);
              if (text !== (it.text ?? '') || (height && height > it.h)) patch({ items: [{ id: it.id, text, h: Math.max(it.h, Math.min(600, height ?? it.h)) }] });
            }}
          />
        );
      case 'image':
        return <ImageBody projectId={project.id} item={it} />;
      case 'video':
        return <VideoBody projectId={project.id} item={it} />;
      case 'link':
        return <LinkBody item={it} />;
      case 'file':
        return <FileBody item={it} />;
      case 'swatch':
        return <SwatchBody item={it} />;
      case 'section':
        return editing === it.id ? (
          <input
            className="section-title-edit"
            autoFocus
            defaultValue={it.text}
            onPointerDown={(e) => e.stopPropagation()}
            onFocus={(e) => e.currentTarget.select()}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
            }}
            onBlur={(e) => {
              setEditing(null);
              const v = e.currentTarget.value.trim();
              if (v && v !== it.text) patch({ items: [{ id: it.id, text: v }] });
            }}
          />
        ) : (
          <div className="section-title">{it.text || 'Section'}</div>
        );
    }
  };

  return (
    <div
      ref={wrap}
      className="canvas board"
      style={{ backgroundPosition: `${view.x}px ${view.y}px`, backgroundSize: `${22 * view.k}px ${22 * view.k}px` }}
      onWheel={(e) => {
        if ((e.target as HTMLElement).closest('.note-edit')) return;
        const r = wrap.current!.getBoundingClientRect();
        if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) > 40) zoomAt(e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX - r.left, e.clientY - r.top);
        else setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onDoubleClick={(e) => {
        // Pointer capture retargets the event to the board, so look up what is really under the pointer.
        const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
        if (!el || el.closest('.board-ui, .node, .note-edit, .section-title-edit')) return;
        const card = el.closest<HTMLElement>('.bitem');
        const it = card ? items.find((i) => i.id === card.dataset.id) : undefined;
        if (it && it.type === 'section' && !el.closest('.section-title')) return void addNote('', toBoard(e.clientX, e.clientY));
        if (it) return void openItem(it);
        addNote('', toBoard(e.clientX, e.clientY));
      }}
      onDragOver={(e) => {
        if ([...e.dataTransfer.types].some((t) => t === 'Files' || t === 'text/uri-list' || t === 'text/plain')) e.preventDefault();
      }}
      onDrop={(e) => {
        e.preventDefault();
        const at = toBoard(e.clientX, e.clientY);
        const files = [...e.dataTransfer.files];
        if (files.length) return void addFiles(files, at);
        const text = (e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain')).trim().split('\n')[0];
        if (/^https?:\/\//i.test(text)) addLink(text, at);
        else if (text) addNote(text, at, false);
      }}
    >
      <div className="canvas-layer" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}>
        {ordered
          .filter((i) => i.type === 'section')
          .map((it) => {
            const g = geo(it);
            return (
              <div
                key={it.id}
                className={cx('bitem section', sel.includes(it.id) && 'sel')}
                style={{ left: g.x, top: g.y, width: g.w, height: g.h, zIndex: 0, ...projectVars(it.color || NOTE_COLORS[4], s.dark) }}
                data-id={it.id}
                onPointerDown={(e) => startItemDrag(e, it)}
                onMouseEnter={() => setHover(it.id)}
                onMouseLeave={() => setHover((h) => (h === it.id ? null : h))}
              >
                {body(it)}
                {sel.length === 1 && sel[0] === it.id && <ResizeHandle onDown={(e) => startResize(e, it)} />}
              </div>
            );
          })}

        {systemNodes.map((n) => {
          const p = live[n.id] ?? nodePos[n.id];
          return (
            <div
              key={n.id}
              className={cx('node', n.className)}
              style={{ left: p.x, top: p.y, width: NODE_W, zIndex: 1 }}
              onPointerDown={(e) => {
                if ((e.target as HTMLElement).closest('button')) return;
                e.stopPropagation();
                drag.current = { kind: 'node', id: n.id, sx: e.clientX, sy: e.clientY, ox: p.x, oy: p.y, moved: false };
                wrap.current!.setPointerCapture(e.pointerId);
              }}
            >
              {n.content}
            </div>
          );
        })}

        {ordered
          .filter((i) => i.type !== 'section')
          .map((it) => {
            const g = geo(it);
            const tint = it.type === 'note' ? projectVars(it.color || NOTE_COLORS[0], s.dark) : undefined;
            return (
              <div
                key={it.id}
                className={cx('bitem', it.type, sel.includes(it.id) && 'sel', editing === it.id && 'editing')}
                style={{ left: g.x, top: g.y, width: g.w, height: g.h, zIndex: 2 + it.z, ...tint }}
                data-id={it.id}
                onPointerDown={(e) => startItemDrag(e, it)}
                onMouseEnter={() => setHover(it.id)}
                onMouseLeave={() => setHover((h) => (h === it.id ? null : h))}
              >
                {body(it)}
                {sel.length === 1 && sel[0] === it.id && it.type !== 'swatch' && <ResizeHandle onDown={(e) => startResize(e, it)} />}
              </div>
            );
          })}

        {barFor && !editing && (
          <ItemBar
            key={barFor.id}
            item={geo(barFor)}
            onOpen={barFor.type === 'note' || barFor.type === 'section' ? undefined : () => openItem(barFor)}
            onCopy={() => forClaude(barFor)}
            onDelete={() => {
              remove([barFor.id]);
              setSel((x) => x.filter((id) => id !== barFor.id));
              setHover(null);
            }}
            onColor={barFor.type === 'note' || barFor.type === 'section' ? (c) => patch({ items: [{ id: barFor.id, color: c }] }) : undefined}
            onHover={(on) => setHover(on ? barFor.id : null)}
            screens={screens.filter((x) => x.id !== screen)}
            onMove={(to) => moveTo(sel.includes(barFor.id) ? sel : [barFor.id], to)}
          />
        )}

        {box && <div className="box-select" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} />}
      </div>

      {head}

      {!items.length && board && <div className="board-hint">Paste or drop anything here</div>}

      {board && (
        <ScreenSwitcher
          screens={screens}
          current={screen}
          counts={Object.fromEntries(screens.map((x) => [x.id, screenItems(board, x.id).length]))}
          onPick={onScreen}
          onAdd={async (name) => {
            const id = newId().replace(/^b_/, 's_');
            await setScreens([...screens, { id, name }]);
            onScreen(id);
          }}
          onRename={(id, name) => setScreens(screens.map((x) => (x.id === id ? { ...x, name } : x)))}
          onDelete={async (id) => {
            if (id === screen) onScreen(MAIN_SCREEN);
            await deleteScreen(id);
          }}
        />
      )}

      <div className="board-ui board-toolbar">
        <ToolBtn title="Note (or double-click the board)" onClick={() => addNote('', center())}>
          <StickyNote size={16} />
        </ToolBtn>
        <ToolBtn title="Section" onClick={addSection}>
          <Frame size={16} />
        </ToolBtn>
        <ToolBtn title="Upload images, videos or files" onClick={() => fileInput.current?.click()}>
          <ImagePlus size={16} />
        </ToolBtn>
        <div className="tool-wrap">
          <ToolBtn title="Link" on={popover === 'link'} onClick={() => setPopover(popover === 'link' ? null : 'link')}>
            <Link2 size={16} />
          </ToolBtn>
          {popover === 'link' && (
            <form
              className="tool-pop"
              onSubmit={(e) => {
                e.preventDefault();
                const u = linkDraft.trim();
                if (!u) return;
                addLink(/^https?:\/\//i.test(u) ? u : `https://${u}`, center());
                setLinkDraft('');
                setPopover(null);
              }}
            >
              <input className="input" autoFocus placeholder="https://…" value={linkDraft} onChange={(e) => setLinkDraft(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
            </form>
          )}
        </div>
        <ToolBtn title="Color swatch" onClick={addSwatch}>
          <Palette size={16} />
        </ToolBtn>
        <span className="tool-sep" />
        <div className="tool-wrap">
          <ToolBtn title="Export as a spec doc" on={popover === 'export'} onClick={() => setPopover(popover === 'export' ? null : 'export')}>
            <FileDown size={16} />
          </ToolBtn>
          {popover === 'export' && (
            <div className="tool-pop menu-list">
              <div className="tool-pop-title">Save as a doc</div>
              <button className="menu-item" onClick={() => exportSpec(null)}>
                <LayoutGrid size={14} /> Whole board
              </button>
              {sections.map((sec) => (
                <button key={sec.id} className="menu-item" onClick={() => exportSpec(sec.id)}>
                  <span className="space-dot" style={projectVars(sec.color || NOTE_COLORS[4], s.dark)} /> {sec.text || 'Section'}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="board-ui canvas-tools">
        <button className="icon-btn" onClick={() => zoomAt(1.15)} title="Zoom in">
          <Plus size={15} />
        </button>
        <button className="icon-btn" onClick={() => zoomAt(1 / 1.15)} title="Zoom out">
          <Minus size={15} />
        </button>
        <button className="icon-btn" onClick={fit} title="Fit everything">
          <Maximize size={14} />
        </button>
        {systemNodes.length > 0 && (
          <button
            className="icon-btn"
            title="Tidy up the project cards"
            onClick={() => patch({ nodes: Object.fromEntries(systemNodes.map((n, i) => [n.id, defaultPos(i)])) })}
          >
            <LayoutGrid size={14} />
          </button>
        )}
      </div>

      <input
        ref={fileInput}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (files.length) addFiles(files, center());
        }}
      />
      <input
        ref={colorInput}
        type="color"
        className="hidden-color"
        value={items.find((i) => i.id === colorFor)?.color ?? '#7c8cf8'}
        onChange={(e) => colorFor && patch({ items: [{ id: colorFor, color: e.target.value }] }, { undo: false })}
      />

      {lightbox && <Lightbox projectId={project.id} item={lightbox} onClose={() => setLightbox(null)} onCopy={() => forClaude(lightbox)} />}
    </div>
  );

  function startResize(e: React.PointerEvent, it: BoardItem) {
    e.stopPropagation();
    drag.current = { kind: 'resize', id: it.id, sx: e.clientX, sy: e.clientY, ow: it.w, oh: it.h, ratio: it.type === 'image' || it.type === 'video' ? it.w / it.h : null };
    wrap.current!.setPointerCapture(e.pointerId);
  }
}

function ToolBtn({ title, onClick, children, on }: { title: string; onClick: () => void; children: ReactNode; on?: boolean }) {
  return (
    <button className={cx('tool-btn', on && 'on')} title={title} aria-label={title} onClick={onClick}>
      {children}
    </button>
  );
}

function ResizeHandle({ onDown }: { onDown: (e: React.PointerEvent) => void }) {
  return <span className="resize-handle" onPointerDown={onDown} />;
}

function ItemBar({
  item,
  onOpen,
  onCopy,
  onDelete,
  onColor,
  onHover,
  screens,
  onMove,
}: {
  item: BoardItem;
  onOpen?: () => void;
  onCopy: () => void;
  onDelete: () => void;
  onColor?: (c: string) => void;
  onHover: (on: boolean) => void;
  /** Other screens this item can move to. */
  screens: BoardScreen[];
  onMove: (screenId: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  const [moving, setMoving] = useState(false);
  return (
    <div
      className="board-ui item-bar"
      style={{ left: item.x + item.w, top: item.y - 8 }}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseEnter={() => onHover(true)}
      onMouseLeave={() => onHover(false)}
    >
      {onColor &&
        NOTE_COLORS.map((c) => (
          <button key={c} className={cx('bar-color', item.color === c && 'on')} style={{ background: c }} title="Color" onClick={() => onColor(c)} />
        ))}
      {onOpen && (
        <button className="icon-btn xs" title="Open" onClick={onOpen}>
          <ExternalLink size={13} />
        </button>
      )}
      <button
        className="icon-btn xs"
        title={item.file ? 'Copy file path for Claude Code' : 'Copy for Claude Code'}
        onClick={() => {
          onCopy();
          setCopied(true);
          setTimeout(() => setCopied(false), 1200);
        }}
      >
        {copied ? <Check size={13} /> : item.file ? <Bot size={13} /> : <Copy size={13} />}
      </button>
      {screens.length > 0 && (
        <div className="tool-wrap">
          <button className={cx('icon-btn xs', moving && 'on')} title="Move to another screen" onClick={() => setMoving((m) => !m)}>
            <Layers size={13} />
          </button>
          {moving && (
            <div className="tool-pop menu-list move-pop">
              <div className="tool-pop-title">Move to screen</div>
              {screens.map((sc) => (
                <button key={sc.id} className="menu-item" onClick={() => onMove(sc.id)}>
                  <Layers size={13} /> <span className="ellipsis">{sc.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <button className="icon-btn xs" title="Delete (Ctrl Z to undo)" onClick={onDelete}>
        <Trash2 size={13} />
      </button>
    </div>
  );
}

function Lightbox({ projectId, item, onClose, onCopy }: { projectId: string; item: BoardItem; onClose: () => void; onCopy: () => void }) {
  const url = useAssetUrl(projectId, item.file);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="board-ui lightbox" onPointerDown={onClose}>
      <div className="lightbox-bar" onPointerDown={(e) => e.stopPropagation()}>
        <span className="mono small">{item.name}</span>
        <button className="icon-btn" title="Copy file path for Claude Code" onClick={onCopy}>
          <Bot size={15} />
        </button>
        <button className="icon-btn" title="Close" onClick={onClose}>
          <X size={16} />
        </button>
      </div>
      {url &&
        (item.type === 'video' ? (
          <video src={url} controls autoPlay onPointerDown={(e) => e.stopPropagation()} />
        ) : (
          <img src={url} alt={item.name ?? ''} onPointerDown={(e) => e.stopPropagation()} />
        ))}
    </div>
  );
}
