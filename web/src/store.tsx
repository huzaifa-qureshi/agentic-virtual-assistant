import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, type ActiveTimer, type AppState, type Project, type Space, type Task, type TimeEntry, type WorkspaceSettings } from './api';
import { ACCENTS, applyTheme, resolveDark } from './theme';
import { addDays, toDateKey } from './util';

type Status = 'loading' | 'setup' | 'ready' | 'offline';

export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'error';
}

interface Ui {
  taskId: string | null;
  command: boolean;
  /** Open the new-project dialog; an object preselects the space. */
  newProject: boolean | { spaceId: string | null };
  newTask: null | Partial<Task>;
}

interface Store {
  status: Status;
  app: AppState | null;
  /** Projects in the current space (all projects when no space is selected). */
  projects: Project[];
  /** Every project, whatever space is selected. */
  allProjects: Project[];
  /** Tasks of the projects in the current space. */
  tasks: Task[];
  spaces: Space[];
  /** Selected space; null shows everything. */
  spaceId: string | null;
  setSpace: (id: string | null) => void;
  createSpace: (name: string) => Promise<Space | null>;
  renameSpace: (id: string, name: string) => Promise<void>;
  deleteSpace: (id: string) => Promise<void>;
  deleteProject: (id: string) => Promise<boolean>;
  timer: ActiveTimer | null;
  settings: WorkspaceSettings;
  recentEntries: TimeEntry[];
  dark: boolean;
  today: string;
  revision: number;
  ui: Ui;
  setUi: (patch: Partial<Ui>) => void;
  toasts: Toast[];
  toast: (text: string, kind?: Toast['kind']) => void;
  refresh: () => Promise<void>;
  reloadAll: () => Promise<void>;
  project: (id: string | null | undefined) => Project | undefined;
  createTask: (t: Partial<Task> & { title: string; projectId: string }) => Promise<Task | null>;
  updateTask: (id: string, patch: Partial<Task>) => Promise<void>;
  deleteTask: (id: string) => Promise<void>;
  createProject: (p: Partial<Project> & { name: string }) => Promise<Project | null>;
  updateProject: (id: string, patch: Partial<Project>) => Promise<void>;
  startTimer: (projectId: string, taskId?: string | null) => Promise<void>;
  pauseTimer: () => Promise<void>;
  resumeTimer: () => Promise<void>;
  stopTimer: () => Promise<void>;
  saveSettings: (s: Partial<WorkspaceSettings>) => Promise<void>;
}

const Ctx = createContext<Store | null>(null);

const LS_THEME = 'va.theme';

function cachedTheme(): WorkspaceSettings {
  try {
    const t = JSON.parse(localStorage.getItem(LS_THEME) || 'null');
    if (t?.accent) return t;
  } catch {}
  return { themeMode: 'dark', accent: ACCENTS[0].hex };
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [app, setApp] = useState<AppState | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [spaceId, setSpaceId] = useState<string | null>(null);
  const [timer, setTimer] = useState<ActiveTimer | null>(null);
  const [settings, setSettings] = useState<WorkspaceSettings>(cachedTheme);
  const [recentEntries, setRecentEntries] = useState<TimeEntry[]>([]);
  const [revision, setRevision] = useState(0);
  const [ui, setUiState] = useState<Ui>({ taskId: null, command: false, newProject: false, newTask: null });
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [today, setToday] = useState(toDateKey());
  const [dark, setDark] = useState(() => resolveDark(cachedTheme().themeMode));

  const toast = useCallback((text: string, kind: Toast['kind'] = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 6000 : 3000);
  }, []);
  const fail = useCallback((e: unknown) => toast(e instanceof Error ? e.message : String(e), 'error'), [toast]);

  const setUi = useCallback((patch: Partial<Ui>) => setUiState((u) => ({ ...u, ...patch })), []);

  // Theme: apply immediately from cache, then from workspace settings.
  useEffect(() => {
    const { dark } = applyTheme(settings.accent, settings.themeMode);
    setDark(dark);
    localStorage.setItem(LS_THEME, JSON.stringify(settings));
    if (settings.themeMode !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const on = () => setDark(applyTheme(settings.accent, 'system').dark);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [settings.accent, settings.themeMode]);

  const refresh = useCallback(async () => {
    const t = toDateKey();
    setToday(t);
    const [p, ts, tm, en, sp] = await Promise.all([api.projects(), api.tasks(), api.timer(), api.entries(addDays(t, -34), t), api.spaces()]);
    setProjects(p);
    setSpaces(sp);
    setTasks(ts);
    setTimer(tm);
    setRecentEntries(en);
    setRevision((r) => r + 1);
  }, []);

  const reloadAll = useCallback(async () => {
    try {
      const s = await api.state();
      setApp(s);
      if (!s.configured) {
        setStatus('setup');
        return;
      }
      const [st] = await Promise.all([api.settings(), refresh()]);
      setSettings(st);
      setStatus('ready');
    } catch {
      setStatus('offline');
    }
  }, [refresh]);

  useEffect(() => {
    reloadAll();
  }, [reloadAll]);

  // Live updates from the runtime (UI edits, MCP agents, hand edits in the folder).
  const statusRef = useRef(status);
  statusRef.current = status;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = api.subscribe({
      hello: () => {
        if (statusRef.current === 'offline') reloadAll();
      },
      change: () => {
        if (statusRef.current !== 'ready') return;
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          refresh().catch(() => {});
          api.settings().then(setSettings).catch(() => {});
        }, 120);
      },
      workspace: () => reloadAll(),
      offline: () => setStatus((s) => (s === 'loading' ? s : 'offline')),
    });
    return () => {
      unsubscribe();
      if (timer) clearTimeout(timer);
    };
  }, [refresh, reloadAll]);

  // Roll over at midnight / when the window comes back.
  useEffect(() => {
    const check = () => {
      if (toDateKey() !== today) refresh().catch(() => {});
    };
    const id = setInterval(check, 60_000);
    window.addEventListener('focus', check);
    return () => {
      clearInterval(id);
      window.removeEventListener('focus', check);
    };
  }, [today, refresh]);

  const project = useCallback((id: string | null | undefined) => projects.find((p) => p.id === id), [projects]);

  // ---------- spaces ----------
  // The selected space is a per-workspace view preference, kept in this browser.
  const spaceKey = `va.space:${app?.workspace?.path ?? ''}`;
  useEffect(() => {
    setSpaceId(localStorage.getItem(spaceKey) || null);
  }, [spaceKey]);
  useEffect(() => {
    if (spaceId && spaces.length && !spaces.some((x) => x.id === spaceId)) setSpaceId(null);
  }, [spaces, spaceId]);
  const setSpace = useCallback(
    (id: string | null) => {
      setSpaceId(id);
      if (id) localStorage.setItem(spaceKey, id);
      else localStorage.removeItem(spaceKey);
    },
    [spaceKey],
  );
  const view = useMemo(() => {
    if (!spaceId) return { projects, tasks, entries: recentEntries };
    const ps = projects.filter((p) => p.spaceId === spaceId);
    const ids = new Set(ps.map((p) => p.id));
    return { projects: ps, tasks: tasks.filter((t) => ids.has(t.projectId)), entries: recentEntries.filter((e) => ids.has(e.projectId)) };
  }, [spaceId, projects, tasks, recentEntries]);

  const createTask = useCallback(
    async (t: Partial<Task> & { title: string; projectId: string }) => {
      try {
        const created = await api.createTask(t);
        setTasks((ts) => [...ts.filter((x) => x.id !== created.id), created]);
        return created;
      } catch (e) {
        fail(e);
        return null;
      }
    },
    [fail],
  );

  const updateTask = useCallback(
    async (id: string, patch: Partial<Task>) => {
      let before: Task[] = [];
      setTasks((ts) => {
        before = ts;
        return ts.map((t) => (t.id === id ? { ...t, ...patch } : t));
      });
      try {
        const saved = await api.updateTask(id, patch);
        setTasks((ts) => ts.map((t) => (t.id === id ? saved : t)));
      } catch (e) {
        setTasks(before);
        fail(e);
      }
    },
    [fail],
  );

  const deleteTask = useCallback(
    async (id: string) => {
      try {
        await api.deleteTask(id);
        setTasks((ts) => ts.filter((t) => t.id !== id));
        toast(`Moved ${id} to the workspace trash`);
      } catch (e) {
        fail(e);
      }
    },
    [fail, toast],
  );

  const createProject = useCallback(
    async (p: Partial<Project> & { name: string }) => {
      try {
        const created = await api.createProject(p);
        setProjects((ps) => [...ps, created]);
        return created;
      } catch (e) {
        fail(e);
        return null;
      }
    },
    [fail],
  );

  const updateProject = useCallback(
    async (id: string, patch: Partial<Project>) => {
      setProjects((ps) => ps.map((p) => (p.id === id ? { ...p, ...patch, canvas: { ...p.canvas, ...(patch.canvas ?? {}) } } : p)));
      try {
        const saved = await api.updateProject(id, patch);
        setProjects((ps) => ps.map((p) => (p.id === id ? saved : p)));
      } catch (e) {
        fail(e);
      }
    },
    [fail],
  );

  const timerAction = useCallback(
    (fn: () => Promise<unknown>) => async () => {
      try {
        await fn();
        setTimer(await api.timer());
        const t = toDateKey();
        setRecentEntries(await api.entries(addDays(t, -34), t));
      } catch (e) {
        fail(e);
      }
    },
    [fail],
  );

  const value: Store = {
    status,
    app,
    projects: view.projects,
    allProjects: projects,
    tasks: view.tasks,
    spaces,
    spaceId,
    setSpace,
    createSpace: async (name) => {
      try {
        const sp = await api.createSpace(name);
        setSpaces((xs) => (xs.some((x) => x.id === sp.id) ? xs : [...xs, sp]));
        return sp;
      } catch (e) {
        fail(e);
        return null;
      }
    },
    renameSpace: async (id, name) => {
      setSpaces((xs) => xs.map((x) => (x.id === id ? { ...x, name } : x)));
      try {
        await api.updateSpace(id, { name });
      } catch (e) {
        fail(e);
      }
    },
    deleteSpace: async (id) => {
      try {
        await api.deleteSpace(id);
        setSpaces((xs) => xs.filter((x) => x.id !== id));
        setProjects((ps) => ps.map((p) => (p.spaceId === id ? { ...p, spaceId: null } : p)));
        if (spaceId === id) setSpace(null);
      } catch (e) {
        fail(e);
      }
    },
    deleteProject: async (id) => {
      try {
        await api.deleteProject(id);
        setProjects((ps) => ps.filter((p) => p.id !== id));
        setTasks((ts) => ts.filter((t) => t.projectId !== id));
        setTimer(await api.timer());
        return true;
      } catch (e) {
        fail(e);
        return false;
      }
    },
    timer,
    settings,
    recentEntries: view.entries,
    dark,
    today,
    revision,
    ui,
    setUi,
    toasts,
    toast,
    refresh,
    reloadAll,
    project,
    createTask,
    updateTask,
    deleteTask,
    createProject,
    updateProject,
    startTimer: (projectId, taskId) => timerAction(() => api.startTimer(projectId, taskId))(),
    pauseTimer: timerAction(api.pauseTimer),
    resumeTimer: timerAction(api.resumeTimer),
    stopTimer: timerAction(api.stopTimer),
    saveSettings: async (s) => {
      setSettings((cur) => ({ ...cur, ...s }));
      try {
        setSettings(await api.saveSettings(s));
      } catch (e) {
        fail(e);
      }
    },
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error('StoreProvider missing');
  return s;
}

/** Re-render every `ms` while `active`. */
export function useTick(active: boolean, ms = 1000) {
  const [, set] = useState(0);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => set((n) => n + 1), ms);
    return () => clearInterval(id);
  }, [active, ms]);
}

export function useTasksByProject() {
  const { tasks } = useStore();
  return useMemo(() => {
    const m = new Map<string, Task[]>();
    for (const t of tasks) {
      const arr = m.get(t.projectId) ?? [];
      arr.push(t);
      m.set(t.projectId, arr);
    }
    return m;
  }, [tasks]);
}
