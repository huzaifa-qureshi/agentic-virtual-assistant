import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import type { Workspace } from '../core/workspace';
import { isWorkspaceDir, openWorkspace } from '../core/node-storage';
import { readConfig } from '../core/config';
import { addDays, resolveDate, startOfWeek, toDateKey } from '../core/dates';
import { PRIORITIES, TASK_STATUSES, type BoardItem, type Task } from '../core/types';
import { IMAGE_EXT, itemsInSection, MAIN_SCREEN, placeNewItem, screenItems, VIDEO_EXT } from '../core/board';
import fsp from 'node:fs/promises';
import nodePath from 'node:path';

// ---------- workspace resolution ----------
function argValue(flag: string): string | undefined {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function workspace(): Promise<Workspace> {
  // Re-read every call so switching workspaces in the app is picked up without restarting agents.
  const explicit = argValue('--workspace') || process.env.VA_WORKSPACE;
  const root = explicit || (await readConfig()).workspacePath;
  if (!root) throw new Error('Personal VA has no workspace yet. Open the Personal VA app and choose a workspace folder first.');
  if (!(await isWorkspaceDir(root))) throw new Error(`"${root}" is not a Personal VA workspace.`);
  return openWorkspace(root);
}

const server = new McpServer(
  { name: 'personal-va', version: '0.1.0' },
  {
    instructions: [
      'Personal VA is the user\'s local task manager, project hub and time tracker.',
      'To add work for the user, call find_project (pass your current working directory as cwd) and then create_task.',
      'plannedDate is the day the user plans to work on a task; deadline is the hard due date. "Do X on Wednesday" sets plannedDate only. Set deadline only when the user says due/deadline/by.',
      'Dates accept YYYY-MM-DD, today, tomorrow, or weekday names (resolved to the next such day, today included).',
      'create_task returns an existing open task instead of a duplicate when the title matches.',
    ].join(' '),
  },
);

function agentName(): string {
  const info = server.server.getClientVersion();
  return info?.name ? String(info.name) : 'agent';
}

const ok = (data: unknown) => ({ content: [{ type: 'text' as const, text: typeof data === 'string' ? data : JSON.stringify(data, null, 2) }] });

function wrap<A>(fn: (args: A) => Promise<unknown>) {
  return async (args: A) => {
    try {
      return ok(await fn(args));
    } catch (err: any) {
      return { isError: true, content: [{ type: 'text' as const, text: err?.message ?? String(err) }] };
    }
  };
}

function brief(t: Task) {
  return {
    id: t.id,
    project: t.projectId,
    title: t.title,
    status: t.status,
    priority: t.priority,
    plannedDate: t.plannedDate,
    deadline: t.deadline,
    tags: t.tags.length ? t.tags : undefined,
  };
}

const statusEnum = z.enum(TASK_STATUSES);
const priorityEnum = z.enum(PRIORITIES);
const dateArg = (what: string) => z.string().nullable().optional().describe(`${what}. YYYY-MM-DD, "today", "tomorrow", a weekday like "wednesday", or null to clear.`);

// ---------- overview & projects ----------
server.registerTool(
  'get_workspace_overview',
  {
    title: 'Workspace overview',
    description: 'Projects with open task counts, today\'s plan size and the running timer. A good first call.',
    inputSchema: {},
  },
  wrap(async () => {
    const ws = await workspace();
    const [info, projects, tasks, timer, spaces] = await Promise.all([ws.info(), ws.listProjects(), ws.listTasks(), ws.getTimer(), ws.listSpaces()]);
    const plan = await ws.dailyPlan();
    const spaceName = (id: string | null) => spaces.find((x) => x.id === id)?.name;
    return {
      workspace: info.path,
      today: toDateKey(),
      spaces: spaces.map((x) => x.name),
      projects: projects.map((p) => ({
        id: p.id,
        key: p.key,
        name: p.name,
        status: p.status,
        space: spaceName(p.spaceId),
        summary: p.summary || undefined,
        codebases: p.codebases.map((c) => c.path),
        openTasks: tasks.filter((t) => t.projectId === p.id && t.status !== 'done').length,
      })),
      todayPlan: { overdue: plan.overdue.length, today: plan.today.length, inProgress: plan.inProgress.length, dueSoon: plan.dueSoon.length },
      timer,
    };
  }),
);

server.registerTool(
  'find_project',
  {
    title: 'Find project',
    description: 'Identify which project the user means. Pass your working directory as cwd: a cwd inside a project\'s codebase is the strongest match. Returns ranked candidates.',
    inputSchema: {
      query: z.string().optional().describe('Project name or words from the request.'),
      cwd: z.string().optional().describe('The agent\'s current working directory.'),
    },
  },
  wrap(async ({ query, cwd }: { query?: string; cwd?: string }) => {
    const ws = await workspace();
    const found = await ws.findProjects(query, cwd);
    if (!found.length) return { matches: [], hint: 'No match. Call list_projects, or create_project if this is new work.' };
    return { matches: found.slice(0, 5).map((f) => ({ id: f.project.id, name: f.project.name, key: f.project.key, codebases: f.project.codebases.map((c) => c.path), score: f.score, reason: f.reason })) };
  }),
);

server.registerTool(
  'list_projects',
  { title: 'List projects', description: 'All projects in the workspace.', inputSchema: { includeArchived: z.boolean().optional() } },
  wrap(async ({ includeArchived }: { includeArchived?: boolean }) => {
    const ws = await workspace();
    const spaces = await ws.listSpaces();
    return (await ws.listProjects())
      .filter((p) => includeArchived || p.status !== 'archived')
      .map((p) => ({
        id: p.id,
        key: p.key,
        name: p.name,
        status: p.status,
        space: spaces.find((x) => x.id === p.spaceId)?.name,
        summary: p.summary,
        codebases: p.codebases.map((c) => c.path),
      }));
  }),
);

server.registerTool(
  'get_project',
  {
    title: 'Get project',
    description: 'Full project context: notes, linked folders, docs list and open tasks.',
    inputSchema: { project: z.string().describe('Project id, key or name.') },
  },
  wrap(async ({ project }: { project: string }) => {
    const ws = await workspace();
    const p = await ws.requireProject(project);
    const [tasks, docs] = await Promise.all([ws.listTasks({ projectId: p.id }), ws.listDocs(p.id)]);
    const { canvas: _c, nextTaskNumber: _n, ...rest } = p;
    return {
      ...rest,
      folder: `${ws.root}/projects/${p.id}`,
      docs: docs.map((d) => ({ name: d.name, title: d.title, updatedAt: d.updatedAt })),
      openTasks: tasks.filter((t) => t.status !== 'done').map(brief),
      doneCount: tasks.filter((t) => t.status === 'done').length,
    };
  }),
);

server.registerTool(
  'create_project',
  {
    title: 'Create project',
    description: 'Create a new project. Check find_project first so you do not create a duplicate.',
    inputSchema: {
      name: z.string(),
      summary: z.string().optional(),
      codebasePath: z.string().optional().describe('Absolute path of the project\'s code folder.'),
      codebasePaths: z.array(z.string()).optional().describe('Several code folders (e.g. api and web). Use instead of codebasePath.'),
      space: z.string().optional().describe('Space (group) name, e.g. "Clients". Created if it does not exist.'),
      notes: z.string().optional().describe('Markdown notes.'),
    },
  },
  wrap(async ({ codebasePaths, ...args }: { name: string; summary?: string; codebasePath?: string; codebasePaths?: string[]; space?: string; notes?: string }) => {
    const ws = await workspace();
    const paths = codebasePaths?.length ? codebasePaths : args.codebasePath ? [args.codebasePath] : [];
    const existing = (await ws.findProjects(args.name, paths[0])).find((f) => f.score >= 90);
    if (existing) return { project: existing.project, duplicate: true, note: 'A matching project already exists; nothing was created.' };
    return { project: await ws.createProject({ ...args, codebases: paths }), duplicate: false };
  }),
);

server.registerTool(
  'update_project',
  {
    title: 'Update project',
    description: 'Change project fields. notes replaces the whole Markdown body.',
    inputSchema: {
      project: z.string(),
      name: z.string().optional(),
      summary: z.string().optional(),
      notes: z.string().optional(),
      codebasePath: z.string().nullable().optional().describe('Sets the first code folder.'),
      codebasePaths: z.array(z.string()).optional().describe('Replaces the whole list of code folders.'),
      space: z.string().nullable().optional().describe('Move to this space (name or id); null removes it from its space.'),
      claudeSessionId: z.string().nullable().optional().describe('Claude Code session id to resume from the project hub.'),
      status: z.enum(['active', 'paused', 'archived']).optional(),
    },
  },
  wrap(async ({ project, codebasePaths, space, ...patch }: any) => {
    const ws = await workspace();
    if (codebasePaths) patch.codebases = codebasePaths;
    if (space !== undefined) patch.spaceId = space ? (await ws.createSpace(space)).id : null;
    const { canvas: _c, ...p } = await ws.updateProject(project, patch);
    return p;
  }),
);

// ---------- board ----------
server.registerTool(
  'get_board',
  {
    title: 'Get project board',
    description:
      "What the user pinned on the project's board: notes, links, images, videos and files, grouped by screen (canvas, e.g. \"Project\", \"Inspiration\") and section. Files come with absolute paths you can open (e.g. inspiration screenshots). Use it as context for design and implementation.",
    inputSchema: { project: z.string().describe('Project id, key or name.') },
  },
  wrap(async ({ project }: { project: string }) => {
    const ws = await workspace();
    const p = await ws.requireProject(project);
    const board = await ws.getBoard(p.id);
    const abs = (file?: string) => (file ? nodePath.join(ws.root, ...ws.boardFilePath(p.id, file).split('/')) : undefined);
    const view = (i: BoardItem) => ({
      id: i.id,
      type: i.type,
      text: i.text || undefined,
      url: i.url,
      title: i.meta?.title,
      color: i.type === 'swatch' ? i.color : undefined,
      file: abs(i.file),
      createdBy: i.createdBy,
    });
    const screen = (screenId: string) => {
      const items = screenItems(board, screenId);
      const sections = items.filter((i) => i.type === 'section');
      const content = items.filter((i) => i.type !== 'section');
      const used = new Set<string>();
      return {
        sections: sections.map((s) => {
          const inside = itemsInSection(content, s);
          inside.forEach((i) => used.add(i.id));
          return { title: s.text || 'Section', items: inside.map(view) };
        }),
        unsorted: content.filter((i) => !used.has(i.id)).map(view),
      };
    };
    return {
      boardMarkdown: nodePath.join(ws.root, 'projects', p.id, 'board', 'BOARD.md'),
      screens: board.screens.map((s) => ({ name: s.name, ...screen(s.id) })),
    };
  }),
);

server.registerTool(
  'add_to_board',
  {
    title: 'Pin to project board',
    description:
      "Pin a note, a link, or a local file (screenshot, PDF, video…) on the project's board so the user sees it in the app. Lands on the Inspiration screen unless you name another screen (created if missing). Optionally inside a section (created if missing). Give exactly one of note, link or filePath.",
    inputSchema: {
      project: z.string().describe('Project id, key or name.'),
      note: z.string().optional().describe('Markdown text for a note card.'),
      link: z.string().optional().describe('URL for a link card.'),
      filePath: z.string().optional().describe('Absolute path of a local file to copy onto the board.'),
      screen: z.string().optional().describe('Screen (canvas) name, e.g. "Inspiration" (default) or "Project".'),
      section: z.string().optional().describe('Section title within the screen, e.g. "Moodboard" or "Spec".'),
    },
  },
  wrap(async (args: { project: string; note?: string; link?: string; filePath?: string; screen?: string; section?: string }) => {
    const ws = await workspace();
    const p = await ws.requireProject(args.project);
    const by = agentName();
    if ([args.note, args.link, args.filePath].filter(Boolean).length !== 1) throw new Error('Give exactly one of note, link or filePath.');
    let board = await ws.getBoard(p.id);
    const wantedScreen = (args.screen ?? 'Inspiration').trim();
    let target = board.screens.find((s) => s.name.toLowerCase() === wantedScreen.toLowerCase() || s.id === wantedScreen);
    if (!target && args.screen) {
      target = { id: `s_${Date.now().toString(36)}`, name: wantedScreen };
      board = await ws.patchBoard(p.id, { screens: [...board.screens, target] });
    }
    const screenId = target?.id ?? MAIN_SCREEN;
    let section: BoardItem | null = null;
    if (args.section) {
      section = screenItems(board, screenId).find((i) => i.type === 'section' && (i.text ?? '').toLowerCase() === args.section!.toLowerCase()) ?? null;
      if (!section) {
        const at = placeNewItem(board, 640, 420, null, screenId);
        const r = await ws.addBoardItems(p.id, [{ type: 'section', text: args.section, screen: screenId, x: at.x, y: at.y, w: 640, h: 420, color: '#4F8EF7' }], by);
        board = r.board;
        section = r.added[0];
      }
    }
    let item: Partial<BoardItem> & { type: BoardItem['type'] };
    if (args.note) item = { type: 'note', text: args.note, color: '#F2C94C', w: 240, h: Math.min(420, 80 + args.note.split('\n').length * 20) };
    else if (args.link) {
      if (!/^https?:\/\//i.test(args.link)) throw new Error('Links must start with http(s)://');
      item = { type: 'link', url: args.link, w: 300, h: 92 };
    } else {
      const src = args.filePath!;
      const data = new Uint8Array(await fsp.readFile(src));
      const saved = await ws.saveBoardAsset(p.id, nodePath.basename(src), data);
      const type = IMAGE_EXT.test(src) ? 'image' : VIDEO_EXT.test(src) ? 'video' : 'file';
      item = { type, file: saved.file, name: saved.name, size: saved.size, w: type === 'file' ? 260 : 360, h: type === 'file' ? 76 : type === 'video' ? 203 : 240 };
    }
    const at = placeNewItem(board, item.w!, item.h!, section, screenId);
    const { added } = await ws.addBoardItems(p.id, [{ ...item, ...at, screen: screenId }], by);
    const screenName = board.screens.find((s) => s.id === screenId)?.name;
    return { added: added[0], screen: screenName, section: section?.text, note: 'It shows on the project board in the app right away.' };
  }),
);

// ---------- tasks ----------
server.registerTool(
  'list_tasks',
  {
    title: 'List tasks',
    description: 'Tasks, optionally filtered. Open tasks only unless includeDone is true.',
    inputSchema: {
      project: z.string().optional(),
      status: z.array(statusEnum).optional(),
      plannedDate: z.string().optional().describe('Only tasks planned for this day.'),
      search: z.string().optional(),
      includeDone: z.boolean().optional(),
      limit: z.number().int().positive().max(500).optional(),
    },
  },
  wrap(async (a: { project?: string; status?: Task['status'][]; plannedDate?: string; search?: string; includeDone?: boolean; limit?: number }) => {
    const ws = await workspace();
    const tasks = await ws.listTasks({
      projectId: a.project,
      status: a.status,
      plannedDate: a.plannedDate ? (resolveDate(a.plannedDate) ?? undefined) : undefined,
      search: a.search,
      includeDone: a.includeDone || a.status?.includes('done') ? undefined : false,
    });
    return tasks.slice(0, a.limit ?? 100).map(brief);
  }),
);

server.registerTool(
  'get_task',
  { title: 'Get task', description: 'One task with its description.', inputSchema: { id: z.string().describe('Task id like MIC-12.') } },
  wrap(async ({ id }: { id: string }) => {
    const t = await (await workspace()).getTask(id);
    if (!t) throw new Error(`Task ${id} not found.`);
    return t;
  }),
);

server.registerTool(
  'create_task',
  {
    title: 'Create task',
    description:
      'Add a task to a project. "Add X for Wednesday" means plannedDate=wednesday, not a deadline. Returns the existing task instead of creating a duplicate when an open task with the same title exists.',
    inputSchema: {
      project: z.string().describe('Project id, key or name (use find_project first if unsure).'),
      title: z.string(),
      description: z.string().optional().describe('Markdown details, acceptance criteria, context.'),
      status: statusEnum.optional().describe('Defaults to todo.'),
      priority: priorityEnum.optional(),
      plannedDate: dateArg('Day the user plans to work on it'),
      deadline: dateArg('Hard due date, only if the user gave one'),
      tags: z.array(z.string()).optional(),
      estimateMinutes: z.number().int().positive().optional(),
      allowDuplicate: z.boolean().optional().describe('Create even if an open task has the same title.'),
    },
  },
  wrap(async ({ project, allowDuplicate, ...rest }: any) => {
    const ws = await workspace();
    const { task, duplicate } = await ws.createTask({ ...rest, projectId: project, createdBy: agentName() }, { dedupe: !allowDuplicate });
    return { task: brief(task), duplicate, note: duplicate ? 'An open task with this title already exists; returned it instead of creating another.' : 'Created. It is visible in the app now.' };
  }),
);

server.registerTool(
  'update_task',
  {
    title: 'Update task',
    description: 'Change any task fields. Pass project to move it to another project. Pass null to clear dates.',
    inputSchema: {
      id: z.string(),
      title: z.string().optional(),
      description: z.string().optional().describe('Replaces the description.'),
      appendDescription: z.string().optional().describe('Appended to the description as a new paragraph.'),
      status: statusEnum.optional(),
      priority: priorityEnum.optional(),
      plannedDate: dateArg('Planned work day'),
      deadline: dateArg('Hard due date'),
      tags: z.array(z.string()).optional(),
      project: z.string().optional(),
      estimateMinutes: z.number().int().positive().nullable().optional(),
    },
  },
  wrap(async ({ id, project, appendDescription, ...patch }: any) => {
    const ws = await workspace();
    if (appendDescription) {
      const cur = await ws.getTask(id);
      if (!cur) throw new Error(`Task ${id} not found.`);
      patch.description = [patch.description ?? cur.description, appendDescription].filter(Boolean).join('\n\n');
    }
    return brief(await ws.updateTask(id, { ...patch, ...(project ? { projectId: project } : {}) }));
  }),
);

server.registerTool(
  'complete_task',
  { title: 'Complete task', description: 'Mark a task done.', inputSchema: { id: z.string() } },
  wrap(async ({ id }: { id: string }) => brief(await (await workspace()).updateTask(id, { status: 'done' }))),
);

server.registerTool(
  'delete_task',
  { title: 'Delete task', description: 'Move a task to the workspace trash. Only when the user asks to delete it.', inputSchema: { id: z.string() } },
  wrap(async ({ id }: { id: string }) => {
    await (await workspace()).deleteTask(id);
    return { deleted: id, note: 'Moved to .va/trash; recoverable.' };
  }),
);

server.registerTool(
  'get_daily_plan',
  {
    title: 'Daily plan',
    description: 'What the user should focus on for a day across all projects: overdue, planned or due today, in progress, and deadlines in the next 7 days.',
    inputSchema: { date: z.string().optional().describe('Defaults to today.') },
  },
  wrap(async ({ date }: { date?: string }) => {
    const plan = await (await workspace()).dailyPlan(date);
    return {
      date: plan.date,
      overdue: plan.overdue.map(brief),
      today: plan.today.map(brief),
      inProgress: plan.inProgress.map(brief),
      dueSoon: plan.dueSoon.map(brief),
      completedToday: plan.completed.map(brief),
    };
  }),
);

// ---------- docs ----------
server.registerTool(
  'list_docs',
  { title: 'List docs', description: 'Documentation and notes stored for a project.', inputSchema: { project: z.string() } },
  wrap(async ({ project }: { project: string }) => (await workspace()).listDocs(project)),
);

server.registerTool(
  'read_doc',
  { title: 'Read doc', description: 'Read one project document.', inputSchema: { project: z.string(), name: z.string() } },
  wrap(async ({ project, name }: { project: string; name: string }) => (await workspace()).readDoc(project, name)),
);

server.registerTool(
  'write_doc',
  {
    title: 'Write doc',
    description: 'Create or update a Markdown document in a project (specs, decisions, notes). mode "append" adds to the end.',
    inputSchema: { project: z.string(), name: z.string().describe('File name, e.g. architecture.md'), content: z.string(), mode: z.enum(['replace', 'append']).optional() },
  },
  wrap(async ({ project, name, content, mode }: { project: string; name: string; content: string; mode?: 'replace' | 'append' }) => {
    const ws = await workspace();
    let body = content;
    if (mode === 'append') {
      const cur = await ws.readDoc(project, name).catch(() => '');
      body = cur ? `${cur.trimEnd()}\n\n${content}` : content;
    }
    return ws.writeDoc(project, name, body);
  }),
);

// ---------- time ----------
server.registerTool(
  'timer_status',
  { title: 'Timer status', description: 'The running or paused timer, with elapsed minutes.', inputSchema: {} },
  wrap(async () => {
    const t = await (await workspace()).getTimer();
    if (!t) return { running: false, timer: null };
    const ms = t.accumulatedMs + (t.running && t.segmentStart ? Date.now() - new Date(t.segmentStart).getTime() : 0);
    return { running: t.running, elapsedMinutes: Math.round(ms / 60000), timer: t };
  }),
);

server.registerTool(
  'start_timer',
  {
    title: 'Start timer',
    description: 'Start tracking time on a project (and optionally a task). A running timer is stopped and saved first.',
    inputSchema: { project: z.string(), task: z.string().optional().describe('Task id.'), note: z.string().optional() },
  },
  wrap(async ({ project, task, note }: { project: string; task?: string; note?: string }) => (await workspace()).startTimer({ projectId: project, taskId: task, note, source: agentName() })),
);

server.registerTool(
  'pause_timer',
  { title: 'Pause timer', description: 'Pause the running timer (time so far is saved).', inputSchema: {} },
  wrap(async () => (await workspace()).pauseTimer(agentName())),
);

server.registerTool(
  'resume_timer',
  { title: 'Resume timer', description: 'Resume a paused timer.', inputSchema: {} },
  wrap(async () => (await workspace()).resumeTimer()),
);

server.registerTool(
  'stop_timer',
  { title: 'Stop timer', description: 'Stop the timer and save the time entry.', inputSchema: {} },
  wrap(async () => {
    const r = await (await workspace()).stopTimer(agentName());
    return r ? { stopped: true, minutes: Math.round(r.totalMs / 60000), project: r.timer.projectId, task: r.timer.taskId } : { stopped: false, note: 'No timer was running.' };
  }),
);

server.registerTool(
  'log_time',
  {
    title: 'Log time',
    description: 'Add a finished time entry. Give start and end (ISO date-times), or minutes (ending now, or on date).',
    inputSchema: {
      project: z.string(),
      task: z.string().optional(),
      start: z.string().optional(),
      end: z.string().optional(),
      minutes: z.number().positive().optional(),
      date: z.string().optional().describe('Day for a minutes-only entry; defaults to today.'),
      note: z.string().optional(),
    },
  },
  wrap(async (a: { project: string; task?: string; start?: string; end?: string; minutes?: number; date?: string; note?: string }) => {
    let start = a.start;
    let end = a.end;
    if (!start || !end) {
      if (!a.minutes) throw new Error('Give start and end, or minutes.');
      // Logged time is in the past: "monday" means the most recent Monday.
      let day = resolveDate(a.date ?? 'today')!;
      if (day > toDateKey()) day = addDays(day, -7);
      if (day > toDateKey()) throw new Error('Cannot log time in the future.');
      const endD = day === toDateKey() ? new Date() : new Date(`${day}T18:00:00`);
      end = endD.toISOString();
      start = new Date(endD.getTime() - a.minutes * 60000).toISOString();
    }
    return (await workspace()).addEntry({ projectId: a.project, taskId: a.task ?? null, start, end, note: a.note ?? '', source: agentName() });
  }),
);

server.registerTool(
  'time_summary',
  {
    title: 'Time summary',
    description: 'Hours per project and task for a date range (defaults to this week, Monday to today).',
    inputSchema: { from: z.string().optional(), to: z.string().optional() },
  },
  wrap(async ({ from, to }: { from?: string; to?: string }) => {
    const ws = await workspace();
    const f = resolveDate(from ?? startOfWeek(toDateKey()))!;
    const t = resolveDate(to ?? 'today')!;
    const entries = await ws.listEntries(f, t);
    const byProject: Record<string, number> = {};
    const byTask: Record<string, number> = {};
    const byDay: Record<string, number> = {};
    for (const e of entries) {
      const min = (new Date(e.end).getTime() - new Date(e.start).getTime()) / 60000;
      byProject[e.projectId] = (byProject[e.projectId] ?? 0) + min;
      if (e.taskId) byTask[e.taskId] = (byTask[e.taskId] ?? 0) + min;
      const d = toDateKey(new Date(e.start));
      byDay[d] = (byDay[d] ?? 0) + min;
    }
    const h = (m: number) => Math.round((m / 60) * 100) / 100;
    const days: Record<string, number> = {};
    for (let d = f; d <= t; d = addDays(d, 1)) days[d] = h(byDay[d] ?? 0);
    return {
      from: f,
      to: t,
      totalHours: h(Object.values(byProject).reduce((a, b) => a + b, 0)),
      hoursByProject: Object.fromEntries(Object.entries(byProject).map(([k, v]) => [k, h(v)])),
      hoursByTask: Object.fromEntries(Object.entries(byTask).map(([k, v]) => [k, h(v)])),
      hoursByDay: days,
    };
  }),
);

async function main() {
  await server.connect(new StdioServerTransport());
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
