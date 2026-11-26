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
