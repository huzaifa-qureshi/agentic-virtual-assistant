import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { initWorkspace, openWorkspace } from '../src/core/node-storage';

const root = path.join(os.tmpdir(), 'va-smoke-' + Date.now());
const ws = await initWorkspace(root, 'Smoke');
const p = await ws.createProject({ name: 'Microtech', codebasePath: root });
const p2 = await ws.createProject({ name: 'Masters Research' });
const { task } = await ws.createTask({ projectId: 'microtech', title: 'Implement shipment tracking', plannedDate: 'wednesday', priority: 'high' });
const dup = await ws.createTask({ projectId: 'MIC', title: 'implement shipment tracking!' }, { dedupe: true });
// concurrent creates must get unique ids
const many = await Promise.all(Array.from({ length: 8 }, (_, i) => openWorkspace(root).createTask({ projectId: 'microtech', title: 'T' + i })));
const ids = new Set(many.map((m) => m.task.id));
await ws.updateTask(task.id, { status: 'done' });
const moved = await ws.updateTask('MIC-3', { projectId: p2.id, deadline: 'tomorrow' });
await ws.startTimer({ projectId: 'microtech', taskId: 'MIC-2' });
await new Promise((r) => setTimeout(r, 1200));
const stop = await ws.stopTimer();
const entries = await ws.listEntries();
const plan = await ws.dailyPlan();
const found = await ws.findProjects(undefined, path.join(root, 'sub'));
console.log({ p: [p.id, p.key, p2.key], task: [task.id, task.plannedDate], dup: dup.duplicate, unique: ids.size, moved: [moved.id, moved.projectId, moved.deadline], stopMs: stop?.totalMs, entries: entries.length, completed: plan.completed.length, found: found[0]?.project.id });
console.log(await fsp.readFile(path.join(root, 'projects/microtech/tasks', task.id + '.md'), 'utf8'));
await fsp.rm(root, { recursive: true, force: true });
