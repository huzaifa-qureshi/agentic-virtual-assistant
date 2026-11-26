import type { ActiveTimer, DocInfo, Priority, Project, ProjectLink, Task, TaskStatus, TimeEntry, WorkspaceSettings } from '../../src/core/types';

export type { ActiveTimer, DocInfo, Priority, Project, ProjectLink, Task, TaskStatus, TimeEntry, WorkspaceSettings };

export interface AppState {
  configured: boolean;
  workspace: { name: string; path: string; createdAt: string } | null;
  recent: string[];
  desktop: boolean;
  platform: string;
  today: string;
}

export interface ClaudeSession {
  id: string;
  title: string;
  updatedAt: string;
  sizeKb: number;
}

export interface McpClientStatus {
  id: 'claude' | 'codex';
  name: string;
  installed: boolean;
  registration: 'none' | 'current' | 'other';
}

export interface McpInfo {
  clients: McpClientStatus[];
  script: string;
  scriptExists: boolean;
  command: string;
  workspace: string;
  claude: string;
  codexCli: string;
  codexToml: string;
  json: string;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${url}`, {
      method,
      headers: { 'x-va-client': '1', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('Cannot reach the Personal VA runtime. Is the app running?', 0);
  }
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new ApiError(data?.error ?? res.statusText, res.status);
  return data as T;
}

const enc = encodeURIComponent;

export const api = {
  state: () => req<AppState>('GET', '/state'),
  selectWorkspace: (path: string, name?: string) => req<{ workspace: AppState['workspace'] }>('POST', '/workspace/select', { path, name }),
  closeWorkspace: () => req('POST', '/workspace/close', {}),
  pickFolder: (title?: string, startPath?: string) => req<{ path: string | null }>('POST', '/system/pick-folder', { title, startPath }),
  open: (kind: 'vscode' | 'folder' | 'terminal' | 'claude' | 'url' | 'workspace', target?: string, extra?: { sessionId?: string; mode?: 'new' | 'continue' | 'resume' }) =>
    req('POST', '/system/open', { kind, target, ...extra }),
  pathExists: (p: string) => req<{ exists: boolean; kind: 'folder' | 'file' | null }>('GET', `/system/path-exists?path=${enc(p)}`),
  mcpInfo: () => req<McpInfo>('GET', '/mcp-info'),
  mcpRegister: (client: McpClientStatus['id']) => req<McpClientStatus>('POST', '/mcp-register', { client }),

  settings: () => req<WorkspaceSettings>('GET', '/settings'),
  saveSettings: (s: Partial<WorkspaceSettings>) => req<WorkspaceSettings>('PATCH', '/settings', s),

  projects: () => req<Project[]>('GET', '/projects'),
  createProject: (p: Partial<Project> & { name: string }) => req<Project>('POST', '/projects', p),
  updateProject: (id: string, p: Partial<Project>) => req<Project>('PATCH', `/projects/${enc(id)}`, p),
  claudeSessions: (id: string) => req<ClaudeSession[]>('GET', `/projects/${enc(id)}/claude-sessions`),

  docs: (id: string) => req<DocInfo[]>('GET', `/projects/${enc(id)}/docs`),
  readDoc: (id: string, name: string) => req<{ content: string }>('GET', `/projects/${enc(id)}/docs/${enc(name)}`),
  writeDoc: (id: string, name: string, content: string) => req<DocInfo>('PUT', `/projects/${enc(id)}/docs/${enc(name)}`, { content }),
  deleteDoc: (id: string, name: string) => req('DELETE', `/projects/${enc(id)}/docs/${enc(name)}`),

  tasks: () => req<Task[]>('GET', '/tasks'),
  createTask: (t: Partial<Task> & { title: string; projectId: string }) => req<Task>('POST', '/tasks', t),
  updateTask: (id: string, t: Partial<Task>) => req<Task>('PATCH', `/tasks/${enc(id)}`, t),
  deleteTask: (id: string) => req('DELETE', `/tasks/${enc(id)}`),

  timer: () => req<ActiveTimer | null>('GET', '/timer'),
  startTimer: (projectId: string, taskId?: string | null, note?: string) => req<ActiveTimer>('POST', '/timer/start', { projectId, taskId, note }),
  pauseTimer: () => req<ActiveTimer>('POST', '/timer/pause', {}),
  resumeTimer: () => req<ActiveTimer>('POST', '/timer/resume', {}),
  stopTimer: () => req('POST', '/timer/stop', {}),
  entries: (from: string, to: string) => req<TimeEntry[]>('GET', `/time/entries?from=${from}&to=${to}`),
  addEntry: (e: Partial<TimeEntry> & { projectId: string; start: string; end: string }) => req<TimeEntry>('POST', '/time/entries', e),
  deleteEntry: (id: string) => req('DELETE', `/time/entries/${enc(id)}`),
};
