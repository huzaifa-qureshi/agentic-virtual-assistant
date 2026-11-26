export const TASK_STATUSES = ['backlog', 'todo', 'in_progress', 'done'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const PRIORITIES = ['none', 'low', 'medium', 'high', 'urgent'] as const;
export type Priority = (typeof PRIORITIES)[number];

export const PROJECT_STATUSES = ['active', 'paused', 'archived'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export interface ProjectLink {
  id: string;
  label: string;
  /** Absolute folder/file path or URL. */
  target: string;
  kind: 'folder' | 'file' | 'url';
}

export interface Project {
  /** Stable slug, also the folder name under projects/. */
  id: string;
  /** Short uppercase key used for task ids, e.g. MIC -> MIC-12. */
  key: string;
  name: string;
  /** Free-form notes (body of project.md). */
  notes: string;
  /** One-line summary. */
  summary: string;
  color: string;
  status: ProjectStatus;
  codebasePath: string | null;
  links: ProjectLink[];
  /** Claude Code session to resume from the project hub. */
  claudeSessionId: string | null;
  /** Node positions on the project canvas. */
  canvas: Record<string, { x: number; y: number }>;
  nextTaskNumber: number;
  createdAt: string;
  updatedAt: string;
}

export interface Task {
  /** e.g. MIC-12 */
  id: string;
  projectId: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: Priority;
  /** The day you plan to work on it (YYYY-MM-DD). Not a deadline. */
  plannedDate: string | null;
  /** The hard due date (YYYY-MM-DD). */
  deadline: string | null;
  tags: string[];
  /** Sort order inside a status column. */
  order: number;
  estimateMinutes: number | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface TimeEntry {
  id: string;
  projectId: string;
  taskId: string | null;
  start: string;
  end: string;
  note: string;
  source: string;
}

export interface ActiveTimer {
  projectId: string;
  taskId: string | null;
  note: string;
  running: boolean;
  /** Start of the current running segment. */
  segmentStart: string | null;
  /** Milliseconds from finished segments in this session. */
  accumulatedMs: number;
  startedAt: string;
}

export interface DocInfo {
  name: string;
  title: string;
  size: number;
  updatedAt: string;
}

export interface WorkspaceSettings {
  themeMode: 'dark' | 'light' | 'system';
  accent: string;
}

export interface DailyPlan {
  date: string;
  overdue: Task[];
  today: Task[];
  inProgress: Task[];
  dueSoon: Task[];
  completed: Task[];
}

export type TaskInput = Partial<Omit<Task, 'id' | 'createdAt' | 'updatedAt' | 'completedAt' | 'order'>> & {
  title: string;
  projectId: string;
};

export type TaskPatch = Partial<Omit<Task, 'id' | 'createdAt' | 'updatedAt'>>;
