// Drives dist/mcp.cjs over stdio like a coding agent would. Run `npm run build:node` first.
//   npm run test:mcp                      throwaway workspace in the OS temp dir, seeded and checked (what CI runs)
//   npm run test:mcp -- --sandbox         the .sandbox workspace that `npm run sandbox` serves
//   npm run test:mcp -- --sandbox --seed  same, and fill it with demo projects, tasks and time
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { initWorkspace } from '../src/core/node-storage';

const root = path.resolve('.');
const sandbox = process.argv.includes('--sandbox');
const seed = !sandbox || process.argv.includes('--seed');
const temp = sandbox ? null : path.join(os.tmpdir(), 'va-mcp-smoke-' + Date.now());
if (temp) await initWorkspace(temp, 'MCP smoke');

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [path.join(root, 'dist', 'mcp.cjs')],
  env: { ...process.env, ...(temp ? { VA_WORKSPACE: temp } : { VA_CONFIG_DIR: path.join(root, '.sandbox', 'config') }) },
});
const client = new Client({ name: 'claude-code', version: 'test' });

try {
  await client.connect(transport);
  const call = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args });
    const text = r.content?.[0]?.text ?? '';
    if (r.isError) throw new Error(`${name}: ${text}`);
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  };
  const tools = (await client.listTools()).tools.map((t) => t.name);
  console.log('tools:', tools.join(', '));
  for (const t of ['find_project', 'create_task', 'get_daily_plan', 'start_timer', 'log_time', 'write_doc']) assert.ok(tools.includes(t), `tool ${t} is listed`);

  if (seed) {
    await call('create_project', { name: 'Northwind', summary: 'Online store: orders, payments and delivery tracking', codebasePath: root });
    await call('create_project', { name: 'Side Project', summary: 'Weekend app idea' });
    await call('create_project', { name: 'Personal', summary: 'Life admin and errands' });
  }
  const found = await call('find_project', { query: 'add order tracking', cwd: path.join(root, 'src') });
  console.log('find_project ->', found.matches[0]);
  if (temp) assert.equal(found.matches[0]?.id, 'northwind', 'cwd inside the codebase finds the project');

  const t = await call('create_task', { project: found.matches[0].id, title: 'Implement order tracking for customers', plannedDate: 'wednesday', priority: 'high', description: "Show each order's status from checkout to delivery." });
  console.log('create_task ->', t.task.id, t.duplicate);
  const again = await call('create_task', { project: found.matches[0].id, title: 'implement order tracking for customers' });
  console.log('duplicate check ->', again.duplicate);
  assert.equal(again.duplicate, true, 'creating the same open task twice returns the existing one');
  assert.equal(again.task.id, t.task.id);

  if (seed) {
    await call('create_task', { project: 'northwind', title: 'Upload product photos', plannedDate: 'today', deadline: 'friday', priority: 'urgent' });
    await call('create_task', { project: 'northwind', title: 'Fix invoice rounding bug', status: 'in_progress', priority: 'medium' });
    await call('create_task', { project: 'northwind', title: 'Payment API rate limits', status: 'backlog' });
    await call('create_task', { project: 'side-project', title: 'Draft landing page copy', plannedDate: 'today', priority: 'high' });
    await call('create_task', { project: 'side-project', title: 'Email beta testers an update', plannedDate: 'yesterday' });
    await call('create_task', { project: 'side-project', title: 'Run load test', deadline: 'monday', priority: 'medium' });
    await call('create_task', { project: 'personal', title: 'Renew car registration', plannedDate: 'tomorrow', deadline: '+5d' });
    const done = await call('create_task', { project: 'personal', title: 'Pay electricity bill', plannedDate: 'today' });
    await call('complete_task', { id: done.task.id });
    await call('log_time', { project: 'northwind', minutes: 95, date: 'today', note: 'API work' });
    await call('log_time', { project: 'side-project', minutes: 70, date: 'yesterday' });
    await call('log_time', { project: 'northwind', minutes: 180, date: 'yesterday', task: 'NOR-3' });
    await call('log_time', { project: 'personal', minutes: 30, date: 'monday' });
    await call('log_time', { project: 'side-project', minutes: 120, date: 'tuesday' });
    await call('write_doc', { project: 'northwind', name: 'architecture.md', content: '# Architecture\n\nOrders flow: checkout → payment → delivery.\n' });
  }
  const plan = await call('get_daily_plan');
  console.log('daily plan ->', { overdue: plan.overdue.length, today: plan.today.map((x) => x.id), dueSoon: plan.dueSoon.length });
  const summary = await call('time_summary');
  console.log('summary ->', summary.totalHours, 'h this week');
  if (temp) {
    assert.ok(plan.today.length > 0, "today's plan lists the tasks planned for today");
    assert.ok(summary.totalHours > 0, 'logged time shows up in the summary');
  }
  console.log('MCP smoke test passed');
} finally {
  await client.close();
  if (temp) await fsp.rm(temp, { recursive: true, force: true });
}
