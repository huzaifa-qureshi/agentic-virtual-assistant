import type { Board, BoardItem, BoardScreen } from './types';

/** Pure board helpers shared by the app, the runtime and the MCP server. */

export const BOARD_DIR = 'board';
export const BOARD_FILE = 'board.json';
export const BOARD_MD = 'BOARD.md';
export const ASSETS_DIR = 'assets';
export const MAX_ASSET_BYTES = 100 * 1024 * 1024;

export const IMAGE_EXT = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i;
export const VIDEO_EXT = /\.(mp4|webm|mov|m4v|ogg)$/i;

/** The screen holding the built-in project cards. It can be renamed but never removed. */
export const MAIN_SCREEN = 'main';
export const DEFAULT_SCREENS: BoardScreen[] = [
  { id: MAIN_SCREEN, name: 'Project' },
  { id: 'inspiration', name: 'Inspiration' },
];

export function emptyBoard(nodes: Board['nodes'] = {}): Board {
  return { version: 1, screens: DEFAULT_SCREENS.map((s) => ({ ...s })), nodes, items: [], updatedAt: new Date(0).toISOString() };
}

/** Clean a screen list: trimmed names, unique ids, "main" present and first. Missing or empty → the defaults. */
export function normalizeScreens(raw: unknown): BoardScreen[] {
  if (!Array.isArray(raw) || !raw.length) return DEFAULT_SCREENS.map((s) => ({ ...s }));
  const out: BoardScreen[] = [];
  const seen = new Set<string>();
  for (const s of raw as any[]) {
    if (!s || typeof s.id !== 'string' || !s.id.trim() || seen.has(s.id)) continue;
    seen.add(s.id);
    const name = typeof s.name === 'string' && s.name.trim() ? s.name.trim().slice(0, 60) : s.id === MAIN_SCREEN ? 'Project' : 'Screen';
    out.push({ id: s.id, name });
  }
  const main = out.find((s) => s.id === MAIN_SCREEN) ?? { id: MAIN_SCREEN, name: 'Project' };
  return [main, ...out.filter((s) => s.id !== MAIN_SCREEN)];
}

/** The screen an item is on (unknown or missing → main). */
export function itemScreen(item: BoardItem, screens: BoardScreen[]): string {
  return item.screen && screens.some((s) => s.id === item.screen) ? item.screen : MAIN_SCREEN;
}

export function screenItems(board: Pick<Board, 'items' | 'screens'>, screenId: string): BoardItem[] {
  return board.items.filter((i) => itemScreen(i, board.screens) === screenId);
}

/** Board files live in the board's assets folder; no climbing out of it. */
export function isSafeBoardFile(file: unknown): file is string {
  return typeof file === 'string' && /^assets\/[^/\\]+$/.test(file) && !file.includes('..');
}

export function normalizeBoard(raw: any, fallbackNodes: Board['nodes'] = {}): Board {
  if (!raw || typeof raw !== 'object') return emptyBoard(fallbackNodes);
  const screens = normalizeScreens(raw.screens);
  const items: BoardItem[] = Array.isArray(raw.items)
    ? raw.items
        // An item pointing at a file outside the board folder (hand-edited or shared board.json) is dropped.
        .filter((x: any) => x && typeof x.id === 'string' && typeof x.type === 'string' && (x.file === undefined || isSafeBoardFile(x.file)))
        .map((x: any) => ({
          ...x,
          x: num(x.x),
          y: num(x.y),
          w: Math.max(40, num(x.w, 240)),
          h: Math.max(30, num(x.h, 160)),
          z: num(x.z),
        }))
    : [];
  for (const it of items) it.screen = itemScreen(it, screens);
  const nodes = raw.nodes && typeof raw.nodes === 'object' ? raw.nodes : fallbackNodes;
  return { version: 1, screens, nodes, items, updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date(0).toISOString() };
}

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** Items whose center lies inside a section. */
export function itemsInSection(items: BoardItem[], section: BoardItem): BoardItem[] {
  return items.filter((it) => {
    if (it.id === section.id || it.type === 'section') return false;
    const cx = it.x + it.w / 2;
    const cy = it.y + it.h / 2;
    return cx >= section.x && cx <= section.x + section.w && cy >= section.y && cy <= section.y + section.h;
  });
}

/** A free spot for a new item: inside a section if given, else to the right of everything. */
export function placeNewItem(board: Board, w: number, h: number, section?: BoardItem | null, screenId?: string): { x: number; y: number } {
  if (screenId) board = { ...board, items: screenItems(board, screenId) };
  const others = board.items.filter((i) => i.type !== 'section');
  if (section) {
    const inside = itemsInSection(others, section);
    const gap = 16;
    let x = section.x + gap;
    let y = section.y + 44;
    for (const it of inside.sort((a, b) => a.y - b.y || a.x - b.x)) {
      if (it.y < y + h && it.y + it.h > y && it.x < x + w && it.x + it.w > x) {
        x = it.x + it.w + gap;
        if (x + w > section.x + section.w) {
          x = section.x + gap;
          y = it.y + it.h + gap;
        }
      }
    }
    return { x, y };
  }
  if (!board.items.length) return { x: 520, y: -140 };
  const right = Math.max(...board.items.map((i) => i.x + i.w));
  const top = Math.min(...board.items.map((i) => i.y));
  return { x: right + 40, y: top };
}

/** Readable summary of a board (or one section) for agents and for "Export spec". */
export function boardMarkdown(
  board: Board,
  opts: { projectName: string; assetPath: (file: string) => string; sectionId?: string | null; title?: string; screenId?: string },
): string {
  const screens = board.screens?.length ? board.screens : DEFAULT_SCREENS;
  // The whole board: one top-level part per screen that has something on it.
  if (!opts.sectionId && !opts.screenId && !opts.title) {
    const used = screens.filter((s) => screenItems({ items: board.items, screens }, s.id).length);
    const head = `# ${opts.projectName} board\n\nGenerated by Personal VA from board.json. Edit the board in the app; this file is rewritten on every change.`;
    if (used.length <= 1 && (!used.length || used[0].id === MAIN_SCREEN)) return head + '\n\n' + screenMarkdown(board.items, opts, 2);
    return [head, ...used.map((s) => `## Screen: ${s.name}\n\n${screenMarkdown(screenItems({ items: board.items, screens }, s.id), opts, 3)}`)].join('\n\n') + '\n';
  }
  const items = opts.screenId ? screenItems({ items: board.items, screens }, opts.screenId) : board.items;
  if (opts.sectionId) {
    const sec = items.find((s) => s.id === opts.sectionId && s.type === 'section');
    if (!sec) return '';
    return `# ${opts.title || sec.text || 'Section'}\n\n${sectionBlock(itemsInSection(items.filter((i) => i.type !== 'section'), sec), opts)}\n`;
  }
  return `# ${opts.title || `${opts.projectName} board`}\n\n${screenMarkdown(items, opts, 2)}`;
}

function sectionBlock(list: BoardItem[], opts: { assetPath: (file: string) => string }, level = 2): string {
  return [...list]
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map((it) => itemLine(it, opts, level))
    .filter(Boolean)
    .join('\n\n');
}

/** Sections (as headings of `level`) and loose items of one screen. */
function screenMarkdown(items: BoardItem[], opts: { assetPath: (file: string) => string }, level: number): string {
  const sections = items.filter((i) => i.type === 'section').sort((a, b) => a.y - b.y || a.x - b.x);
  const content = items.filter((i) => i.type !== 'section');
  const h = '#'.repeat(level);
  const used = new Set<string>();
  const parts: string[] = [];
  for (const sec of sections) {
    const inside = itemsInSection(content, sec);
    inside.forEach((i) => used.add(i.id));
    parts.push(`${h} ${sec.text || 'Section'}`);
    parts.push(sectionBlock(inside, opts, level) || '_Empty_');
  }
  const loose = content.filter((i) => !used.has(i.id));
  if (loose.length) {
    if (sections.length) parts.push(`${h} Unsorted`);
    parts.push(sectionBlock(loose, opts, level));
  }
  return parts.join('\n\n') + '\n';
}

function itemLine(it: BoardItem, opts: { assetPath: (file: string) => string }, level: number): string {
  switch (it.type) {
    case 'note':
      // Note headings sit under the section headings.
      return (it.text ?? '').trim().replace(/^(#{1,4})\s/gm, (_m, hs: string) => `${'#'.repeat(Math.min(6, hs.length + level))} `);
    case 'link': {
      const title = it.meta?.title || it.text || it.url;
      return `- [${title}](${it.url})${it.meta?.description ? ` — ${it.meta.description}` : ''}`;
    }
    case 'image':
      return `![${it.text || it.name || 'image'}](${opts.assetPath(it.file ?? '')})`;
    case 'video':
      return `- Video: ${it.name || it.file} (${opts.assetPath(it.file ?? '')})`;
    case 'file':
      return `- File: ${it.name || it.file} (${opts.assetPath(it.file ?? '')})`;
    case 'swatch':
      return `- Color ${it.color}${it.text ? ` (${it.text})` : ''}`;
    default:
      return '';
  }
}

/** A file name that is safe on every OS and unique among `taken`. */
export function safeAssetName(name: string, taken: Set<string>): string {
  const clean = (name || 'file').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').replace(/\s+/g, '-').slice(-80) || 'file';
  const dot = clean.lastIndexOf('.');
  const base = dot > 0 ? clean.slice(0, dot) : clean;
  const ext = dot > 0 ? clean.slice(dot) : '';
  let out = clean;
  for (let i = 2; taken.has(out.toLowerCase()); i++) out = `${base}-${i}${ext}`;
  return out;
}

export function youtubeId(url: string): string | null {
  const m = url.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{11})/);
  return m ? m[1] : null;
}
