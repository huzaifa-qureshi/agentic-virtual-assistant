import fs from 'node:fs';
import fsp from 'node:fs/promises';
import readline from 'node:readline';
import os from 'node:os';
import path from 'node:path';

export interface ClaudeSession {
  id: string;
  title: string;
  updatedAt: string;
  sizeKb: number;
}

/** Claude Code stores sessions per directory, with every non-alphanumeric character of the path replaced by "-". */
function projectKey(dir: string) {
  return path.resolve(dir).replace(/[^a-zA-Z0-9]/g, '-');
}

export async function listClaudeSessions(dir: string, limit = 8): Promise<ClaudeSession[]> {
  const root = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
  const folder = path.join(root, projectKey(dir));
  let names: string[];
  try {
    names = (await fsp.readdir(folder)).filter((n) => n.endsWith('.jsonl'));
  } catch {
    return [];
  }
  const stats = await Promise.all(
    names.map(async (n) => {
      const st = await fsp.stat(path.join(folder, n));
      return { n, st };
    }),
  );
  stats.sort((a, b) => b.st.mtimeMs - a.st.mtimeMs);
  const out: ClaudeSession[] = [];
  for (const { n, st } of stats.slice(0, limit)) {
    out.push({
      id: n.replace(/\.jsonl$/, ''),
      title: (await firstPrompt(path.join(folder, n))) || 'Untitled session',
      updatedAt: st.mtime.toISOString(),
      sizeKb: Math.round(st.size / 1024),
    });
  }
  return out;
}

async function firstPrompt(file: string): Promise<string | null> {
  // Lines can be several MB (pasted images), so read whole lines rather than a fixed prefix.
  const stream = fs.createReadStream(file, { encoding: 'utf8' });
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  let count = 0;
  try {
    let summary: string | null = null;
    for await (const line of rl) {
      if (++count > 60) break;
      if (!line.trim()) continue;
      let obj: any;
      try {
        obj = JSON.parse(line);
      } catch {
        continue;
      }
      if (obj.type === 'summary' && typeof obj.summary === 'string') summary ??= obj.summary;
      if (obj.type === 'user' && obj.message && !obj.isMeta) {
        const c = obj.message.content;
        const parts: string[] = typeof c === 'string' ? [c] : Array.isArray(c) ? c.filter((p: any) => p?.type === 'text').map((p: any) => String(p.text)) : [];
        for (const raw of parts) {
          if (raw.startsWith('Caveat:')) continue;
          // Drop injected blocks (system reminders, command wrappers) and keep what the person typed.
          const text = raw
            .replace(/<(system-reminder|local-command-[\w-]+|command-[\w-]+)>[\s\S]*?<\/\1>/g, ' ')
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
          if (text) return summary ?? text.slice(0, 140);
        }
      }
    }
    return summary;
  } catch {
    return null;
  } finally {
    rl.close();
    stream.destroy();
  }
}
