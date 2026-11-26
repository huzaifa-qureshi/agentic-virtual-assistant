import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import YAML from 'yaml';

export interface MdDoc<T = Record<string, unknown>> {
  data: T;
  body: string;
}

/** Parse a Markdown file with optional YAML frontmatter. */
export function parseMd<T = Record<string, unknown>>(text: string): MdDoc<T> {
  const src = text.replace(/^﻿/, '').replace(/\r\n/g, '\n');
  if (!src.startsWith('---\n')) return { data: {} as T, body: src.trim() };
  const end = src.indexOf('\n---', 4);
  if (end < 0) return { data: {} as T, body: src.trim() };
  const yaml = src.slice(4, end);
  let rest = src.slice(end + 4);
  rest = rest.replace(/^[^\n]*\n?/, ''); // drop the rest of the closing --- line
  const data = (YAML.parse(yaml) ?? {}) as T;
  return { data, body: rest.trim() };
}

export function stringifyMd(data: Record<string, unknown>, body: string): string {
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) if (v !== undefined) clean[k] = v;
  const yaml = YAML.stringify(clean, { lineWidth: 0 }).trimEnd();
  const b = (body ?? '').trim();
  return `---\n${yaml}\n---\n${b ? `\n${b}\n` : ''}`;
}

/** Write via a temp file and rename, so readers never see half a file. */
export async function writeFileAtomic(file: string, content: string): Promise<void> {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now().toString(36)}.tmp`;
  await fsp.writeFile(tmp, content, 'utf8');
  for (let i = 0; ; i++) {
    try {
      await fsp.rename(tmp, file);
      return;
    } catch (err) {
      // Windows can briefly refuse a rename while another process reads the file.
      if (i >= 8) {
        await fsp.rm(tmp, { force: true });
        throw err;
      }
      await sleep(25 * (i + 1));
    }
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Cross-process lock using an exclusive mkdir. The app runtime and every MCP
 * process (Claude Code, Codex, ...) take this lock for read-modify-write steps.
 */
export async function withLock<T>(lockDir: string, fn: () => Promise<T>): Promise<T> {
  const started = Date.now();
  for (;;) {
    try {
      await fsp.mkdir(lockDir);
      break;
    } catch (err: any) {
      if (err?.code !== 'EEXIST') {
        if (err?.code === 'ENOENT') {
          await fsp.mkdir(path.dirname(lockDir), { recursive: true });
          continue;
        }
        throw err;
      }
      try {
        const st = await fsp.stat(lockDir);
        if (Date.now() - st.mtimeMs > 15_000) {
          await fsp.rm(lockDir, { recursive: true, force: true });
          continue;
        }
      } catch {
        continue;
      }
      if (Date.now() - started > 10_000) throw new Error('Workspace is busy (lock timeout). Try again.');
      await sleep(15 + Math.random() * 30);
    }
  }
  try {
    return await fn();
  } finally {
    await fsp.rm(lockDir, { recursive: true, force: true }).catch(() => {});
  }
}

const cache = new Map<string, { mtime: number; size: number; value: unknown }>();

/** Read and parse a file, reusing the parsed result while the file is unchanged. */
export async function readCached<T>(file: string, parse: (text: string) => T): Promise<T> {
  const st = await fsp.stat(file);
  const hit = cache.get(file);
  if (hit && hit.mtime === st.mtimeMs && hit.size === st.size) return hit.value as T;
  const text = await fsp.readFile(file, 'utf8');
  const value = parse(text);
  cache.set(file, { mtime: st.mtimeMs, size: st.size, value });
  return value;
}

export async function exists(p: string): Promise<boolean> {
  try {
    await fsp.access(p);
    return true;
  } catch {
    return false;
  }
}

export function existsSync(p: string): boolean {
  return fs.existsSync(p);
}

export async function listDir(dir: string): Promise<fs.Dirent[]> {
  try {
    return await fsp.readdir(dir, { withFileTypes: true });
  } catch (err: any) {
    if (err?.code === 'ENOENT') return [];
    throw err;
  }
}

export function slugify(s: string): string {
  return (
    s
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'project'
  );
}

export function shortId(prefix: string): string {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}
