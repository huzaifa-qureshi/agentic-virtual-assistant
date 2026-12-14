// Core workspace smoke test: projects, task ids under concurrency, dedupe, moves, timer, daily plan.
// Runs against a throwaway folder in the OS temp dir and fails (non-zero exit) on any wrong result.
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { initWorkspace, NodeStorage, openWorkspace } from '../src/core/node-storage';
import { normalizeBoard } from '../src/core/board';

const root = path.join(os.tmpdir(), 'va-smoke-' + Date.now());
try {
  const ws = await initWorkspace(root, 'Smoke');
  const p = await ws.createProject({ name: 'Northwind', codebasePath: root });
  const p2 = await ws.createProject({ name: 'Side Project' });
  assert.deepEqual([p.id, p.key, p2.key], ['northwind', 'NOR', 'SP']);

  const { task } = await ws.createTask({ projectId: 'northwind', title: 'Implement order tracking', plannedDate: 'wednesday', priority: 'high' });
  assert.equal(task.id, 'NOR-1');
  assert.match(task.plannedDate ?? '', /^\d{4}-\d{2}-\d{2}$/);

  const dup = await ws.createTask({ projectId: 'NOR', title: 'implement order tracking!' }, { dedupe: true });
  assert.equal(dup.duplicate, true, 'a matching open task is returned instead of a duplicate');

  // Concurrent creates from separate handles must still get unique ids.
  const many = await Promise.all(Array.from({ length: 8 }, (_, i) => openWorkspace(root).createTask({ projectId: 'northwind', title: 'T' + i })));
  assert.equal(new Set(many.map((m) => m.task.id)).size, 8);

  await ws.updateTask(task.id, { status: 'done' });
  const moved = await ws.updateTask('NOR-3', { projectId: p2.id, deadline: 'tomorrow' });
  assert.equal(moved.projectId, p2.id);
  assert.match(moved.deadline ?? '', /^\d{4}-\d{2}-\d{2}$/);

  await ws.startTimer({ projectId: 'northwind', taskId: 'NOR-2' });
  await new Promise((r) => setTimeout(r, 1200));
  const stop = await ws.stopTimer();
  assert.ok((stop?.totalMs ?? 0) >= 1000, 'the timer recorded the elapsed time');
  assert.equal((await ws.listEntries()).length, 1);

  const plan = await ws.dailyPlan();
  assert.equal(plan.completed.length, 1);

  const found = await ws.findProjects(undefined, path.join(root, 'sub'));
  assert.equal(found[0]?.project.id, 'northwind', 'a folder inside a codebase finds its project');

  const file = await fsp.readFile(path.join(root, 'projects/northwind/tasks', task.id + '.md'), 'utf8');
  assert.match(file, /^status: done$/m);

  // Nothing may reach outside the workspace: not ids, not names, not board files.
  await fsp.writeFile(path.join(os.tmpdir(), 'va-smoke-outside.md'), '---\ntitle: outside\n---\n');
  assert.equal(await ws.getTask(`../../../va-smoke-outside`), null, 'a task id with ../ finds nothing');
  assert.equal(await ws.getProject('../..'), null, 'a project ref with ../ finds nothing');
  await assert.rejects(new NodeStorage(root).readText('../va-smoke-outside.md'), /outside the workspace/);
  const board = normalizeBoard({ items: [{ id: 'bad', type: 'file', file: '../../evil.bat' }, { id: 'ok', type: 'file', file: 'assets/spec.pdf' }] });
  assert.deepEqual(board.items.map((i) => i.id), ['ok'], 'board items pointing outside the board folder are dropped');
  await fsp.rm(path.join(os.tmpdir(), 'va-smoke-outside.md'), { force: true });
  console.log('core smoke test passed');
} finally {
  await fsp.rm(root, { recursive: true, force: true });
}
