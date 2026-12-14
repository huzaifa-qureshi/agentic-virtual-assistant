import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import type { Workspace } from '../core/workspace';
import { initWorkspace, isWorkspaceDir, openWorkspace } from '../core/node-storage';
import { readConfig, writeConfig, DEFAULT_PORT } from '../core/config';
import { toDateKey } from '../core/dates';
import { listClaudeSessions } from './claude';
import { openFolder, openInVsCode, openTerminal, openUrl, pickFolder } from './system';
import { mcpSetup, registerClient } from './mcpinfo';
import { linkPreview } from './linkpreview';
import { gitInfo } from './git';

export interface ServerOptions {
  port?: number;
  host?: string;
  staticDir?: string | null;
}

export interface RunningServer {
  url: string;
  port: number;
  close: () => Promise<void>;
}

export async function startServer(opts: ServerOptions = {}): Promise<RunningServer> {
  const cfg = await readConfig();
  const port = opts.port ?? (Number(process.env.VA_PORT) || cfg.port || DEFAULT_PORT);
  const host = opts.host ?? '127.0.0.1';

  let ws: Workspace | null = null;
  if (cfg.workspacePath && (await isWorkspaceDir(cfg.workspacePath))) ws = openWorkspace(cfg.workspacePath);

  // ---------- live updates (SSE) ----------
  const clients = new Set<Response>();
  let watcher: fs.FSWatcher | null = null;
  let pending: NodeJS.Timeout | null = null;
  const changed = new Set<string>();

  const broadcast = (event: string, data: unknown) => {
    const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const c of clients) c.write(msg);
  };

  const watch = () => {
    watcher?.close();
    watcher = null;
    if (!ws) return;
    try {
      watcher = fs.watch(ws.root, { recursive: true }, (_ev, file) => {
        const f = String(file ?? '').replace(/\\/g, '/');
        if (!f || f.startsWith('.va/lock') || f.endsWith('.tmp') || f.startsWith('.git/') || f.startsWith('node_modules/')) return;
        changed.add(f);
        if (pending) clearTimeout(pending);
        pending = setTimeout(() => {
          broadcast('change', { files: [...changed].slice(0, 50) });
          changed.clear();
        }, 120);
      });
      watcher.on('error', () => {});
    } catch {
      /* folder vanished */
    }
  };
  watch();

  const need = (): Workspace => {
    if (!ws) throw Object.assign(new Error('No workspace selected.'), { status: 409 });
    return ws;
  };

  // ---------- app ----------
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '5mb' }));

  // Only this machine's own pages may use the runtime: block DNS rebinding, other sites' requests, and framing.
  const allowedHosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`]);
  const allowedOrigins = new Set([...allowedHosts].map((h) => `http://${h}`).concat(['http://localhost:5177', 'http://127.0.0.1:5177']));
  // The only API requests a page can't add a header to: the live-update stream and board files in <img>/<video>.
  const headerless = /^\/api\/(events|projects\/[^/]+\/board\/assets\/[^/]+)$/i;
  app.use((req, res, next) => {
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
    if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(String(req.headers.host ?? ''))) return res.status(403).send('Forbidden host');
    // Express matches routes regardless of case, so this check must too.
    const isApi = /^\/api(\/|$)/i.test(req.path);
    // Fetch Metadata: browsers label who started a request, even an <img> or a form that sends no Origin.
    // Only our own pages ("same-origin") and direct visits ("none") may use the API.
    const site = req.headers['sec-fetch-site'];
    if (isApi && site && site !== 'same-origin' && site !== 'none') return res.status(403).json({ error: 'Requests from other sites are not allowed.' });
    const origin = req.headers.origin;
    if (origin && !allowedOrigins.has(origin)) return res.status(403).json({ error: 'Cross-origin requests are not allowed.' });
    const headerlessOk = (req.method === 'GET' || req.method === 'HEAD') && headerless.test(req.path);
    if (isApi && req.headers['x-va-client'] !== '1' && !headerlessOk) return res.status(403).json({ error: 'Missing client header.' });
    next();
  });

  const api = express.Router();

  api.get('/state', async (_req, res) => {
    const c = await readConfig();
    res.json({
      configured: !!ws,
      workspace: ws ? await ws.info() : null,
      recent: c.recentWorkspaces,
      desktop: !!process.versions.electron,
      platform: process.platform,
      today: toDateKey(),
    });
  });

  api.post('/workspace/select', async (req, res) => {
    const target = String(req.body?.path ?? '').trim();
    if (!target || !path.isAbsolute(target)) throw httpError(400, 'Choose an absolute folder path.');
    await fsp.mkdir(target, { recursive: true });
    const st = await fsp.stat(target);
    if (!st.isDirectory()) throw httpError(400, 'That path is a file, not a folder.');
    ws = await initWorkspace(target, req.body?.name);
    const c = await readConfig();
    await writeConfig({ workspacePath: ws.root, recentWorkspaces: [ws.root, ...c.recentWorkspaces.filter((p) => p !== ws!.root)].slice(0, 8) });
    watch();
    broadcast('workspace', { path: ws.root });
    res.json({ workspace: await ws.info() });
  });

  api.post('/workspace/close', async (_req, res) => {
    ws = null;
    watch();
    await writeConfig({ workspacePath: null });
    broadcast('workspace', { path: null });
    res.json({ ok: true });
  });

  api.post('/system/pick-folder', async (req, res) => {
    res.json({ path: await pickFolder(req.body?.title, typeof req.body?.startPath === 'string' ? req.body.startPath : null) });
  });

  api.post('/system/open', async (req, res) => {
    const { kind, target, sessionId, mode } = req.body ?? {};
    const t = String(target ?? '');
    let message: string | undefined;
    if (kind === 'vscode') await openInVsCode(t);
    else if (kind === 'folder') message = await openFolder(t);
    else if (kind === 'url') await openUrl(t);
    else if (kind === 'terminal') await openTerminal(t);
    else if (kind === 'claude') await openTerminal(t, { mode: mode === 'resume' ? 'resume' : mode === 'continue' ? 'continue' : 'new', sessionId });
    else if (kind === 'workspace') message = await openFolder(need().root);
    else throw httpError(400, 'Unknown open kind.');
    res.json({ ok: true, ...(message ? { message } : {}) });
  });

  api.get('/system/path-exists', async (req, res) => {
    const p = String(req.query.path ?? '');
    let kind: 'folder' | 'file' | null = null;
    try {
      const st = await fsp.stat(p);
      kind = st.isDirectory() ? 'folder' : 'file';
    } catch {}
    res.json({ exists: !!kind, kind });
  });

  api.get('/mcp-info', async (_req, res) => res.json(mcpSetup(need().root)));
  api.post('/mcp-register', async (req, res) => {
    const id = req.body?.client;
    if (id !== 'claude' && id !== 'codex') return res.status(400).json({ error: 'Unknown client.' });
    res.json(await registerClient(id));
  });

  // settings
  api.get('/settings', async (_req, res) => res.json(await need().getSettings()));
  api.patch('/settings', async (req, res) => res.json(await need().saveSettings(req.body ?? {})));

  // projects
  api.get('/projects', async (_req, res) => res.json(await need().listProjects()));
  api.post('/projects', async (req, res) => res.json(await need().createProject(req.body ?? {})));
  api.get('/projects/:id', async (req, res) => {
    const p = await need().getProject(req.params.id);
    if (!p) throw httpError(404, 'Project not found.');
    res.json(p);
  });
  api.patch('/projects/:id', async (req, res) => res.json(await need().updateProject(req.params.id, req.body ?? {})));
  api.delete('/projects/:id', async (req, res) => res.json(await need().deleteProject(req.params.id)));
  api.get('/projects/:id/claude-sessions', async (req, res) => {
    const p = await need().requireProject(req.params.id);
    // Sessions of every codebase, newest first, each tagged with the folder it runs in.
    const lists = await Promise.all(p.codebases.map(async (c) => (await listClaudeSessions(c.path)).map((x) => ({ ...x, path: c.path, codebase: c.label }))));
    res.json(lists.flat().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 12));
  });

  // board
  api.get('/projects/:id/board', async (req, res) => res.json(await need().getBoard(req.params.id)));
  api.post('/projects/:id/board/items', async (req, res) => res.json(await need().addBoardItems(req.params.id, req.body?.items ?? [], 'user')));
  api.patch('/projects/:id/board', async (req, res) => res.json(await need().patchBoard(req.params.id, req.body ?? {})));
  api.post('/projects/:id/board/remove', async (req, res) => res.json(await need().removeBoardItems(req.params.id, req.body?.ids ?? [])));
  api.delete('/projects/:id/board/screens/:screen', async (req, res) => res.json(await need().deleteBoardScreen(req.params.id, req.params.screen)));
  api.post('/projects/:id/board/assets', express.raw({ type: () => true, limit: '100mb' }), async (req, res) => {
    const data = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!data.length) throw httpError(400, 'Empty file.');
    res.json(await need().saveBoardAsset(req.params.id, String(req.query.name ?? 'file'), new Uint8Array(data)));
  });
  api.get('/projects/:id/board/assets/:name', async (req, res) => {
    const w = need();
    const p = await w.requireProject(req.params.id);
    const abs = path.join(w.root, ...w.boardFilePath(p.id, `assets/${req.params.name}`).split('/'));
    // sendFile handles ranges, so videos can seek.
    // dotfiles: the workspace itself may sit under a dot-folder; the file name was already checked by boardFilePath.
    // Board files can come from anywhere (a shared folder, an agent), so none may run script on this origin:
    // a sandboxed, script-free CSP, no MIME sniffing, and anything but images and video downloads instead of opening.
    const media = /\.(png|jpe?g|gif|webp|avif|bmp|mp4|webm|mov|m4v|ogg)$/i.test(abs);
    const headers: Record<string, string> = {
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "sandbox; default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'",
      ...(media ? {} : { 'Content-Disposition': 'attachment' }),
    };
    res.sendFile(abs, { dotfiles: 'allow', headers }, (err) => {
      if (err && !res.headersSent) res.status(404).json({ error: 'File not found.' });
    });
  });
  api.get('/link-preview', async (req, res) => res.json(await linkPreview(String(req.query.url ?? ''))));
  api.get('/projects/:id/git', async (req, res) => {
    const p = await need().requireProject(req.params.id);
    res.json(Object.fromEntries(await Promise.all(p.codebases.map(async (c) => [c.id, await gitInfo(c.path)] as const))));
  });

  // spaces
  api.get('/spaces', async (_req, res) => res.json(await need().listSpaces()));
  api.post('/spaces', async (req, res) => res.json(await need().createSpace(String(req.body?.name ?? ''), req.body?.color)));
  api.patch('/spaces/:id', async (req, res) => res.json(await need().updateSpace(req.params.id, req.body ?? {})));
  api.delete('/spaces/:id', async (req, res) => {
    await need().deleteSpace(req.params.id);
    res.json({ ok: true });
  });

  // docs
  api.get('/projects/:id/docs', async (req, res) => res.json(await need().listDocs(req.params.id)));
  api.get('/projects/:id/docs/:name', async (req, res) => res.json({ name: req.params.name, content: await need().readDoc(req.params.id, req.params.name) }));
  api.put('/projects/:id/docs/:name', async (req, res) => res.json(await need().writeDoc(req.params.id, req.params.name, String(req.body?.content ?? ''))));
  api.delete('/projects/:id/docs/:name', async (req, res) => {
    await need().deleteDoc(req.params.id, req.params.name);
    res.json({ ok: true });
  });

  // tasks
  api.get('/tasks', async (req, res) => {
    res.json(await need().listTasks({ projectId: (req.query.project as string) || undefined }));
  });
  api.post('/tasks', async (req, res) => {
    const { task } = await need().createTask({ ...(req.body ?? {}), createdBy: 'user' });
    res.json(task);
  });
  api.patch('/tasks/:id', async (req, res) => res.json(await need().updateTask(req.params.id, req.body ?? {})));
  api.delete('/tasks/:id', async (req, res) => {
    await need().deleteTask(req.params.id);
    res.json({ ok: true });
  });
  api.get('/daily', async (req, res) => res.json(await need().dailyPlan((req.query.date as string) || undefined)));

  // time
  api.get('/timer', async (_req, res) => res.json(await need().getTimer()));
  api.post('/timer/start', async (req, res) => res.json(await need().startTimer({ ...(req.body ?? {}), source: 'app' })));
  api.post('/timer/pause', async (_req, res) => res.json(await need().pauseTimer('app')));
  api.post('/timer/resume', async (_req, res) => res.json(await need().resumeTimer()));
  api.post('/timer/stop', async (_req, res) => res.json(await need().stopTimer('app')));
  api.get('/time/entries', async (req, res) => res.json(await need().listEntries(req.query.from as string, req.query.to as string)));
  // Entries added by hand are "manual", or "hours" when logged as a total for the day without clock times.
  api.post('/time/entries', async (req, res) => res.json(await need().addEntry({ ...(req.body ?? {}), source: req.body?.source === 'hours' ? 'hours' : 'manual' })));
  api.delete('/time/entries/:id', async (req, res) => {
    await need().deleteEntry(req.params.id);
    res.json({ ok: true });
  });

  // events
  api.get('/events', (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(`event: hello\ndata: {}\n\n`);
    clients.add(res);
    const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
    req.on('close', () => {
      clearInterval(ping);
      clients.delete(res);
    });
  });

  app.use('/api', api);
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

  // static UI (production / desktop)
  const staticDir = opts.staticDir === undefined ? defaultStaticDir() : opts.staticDir;
  if (staticDir && fs.existsSync(staticDir)) {
    app.use(
      express.static(staticDir, {
        index: false,
        setHeaders: (res, file) => {
          if (file.endsWith('sw.js') || file.endsWith('.html') || file.endsWith('.webmanifest')) res.setHeader('Cache-Control', 'no-cache');
        },
      }),
    );
    app.get(/.*/, (_req, res) => res.sendFile(path.join(staticDir, 'index.html')));
  }

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err?.status ?? (err?.code === 'ENOENT' ? 404 : 400);
    res.status(status).json({ error: err?.message ?? String(err) });
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve());
  });
  const url = `http://localhost:${port}`;
  return {
    url,
    port,
    close: async () => {
      watcher?.close();
      for (const c of clients) c.end();
      await new Promise<void>((r) => server.close(() => r()));
    },
  };
}

function httpError(status: number, message: string) {
  return Object.assign(new Error(message), { status });
}

function defaultStaticDir() {
  if (process.env.VA_STATIC_DIR) return process.env.VA_STATIC_DIR;
  // Bundled as dist/server.cjs next to dist/web.
  return typeof __dirname !== 'undefined' ? path.join(__dirname, 'web') : path.join(process.cwd(), 'dist', 'web');
}
