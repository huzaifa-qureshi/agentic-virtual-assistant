// Drives dist/mcp.cjs over stdio like an agent would (against the .sandbox config).
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import path from 'node:path';

const root = path.resolve('.');
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [path.join(root, 'dist', 'mcp.cjs')],
  env: { ...process.env, VA_CONFIG_DIR: path.join(root, '.sandbox', 'config') },
});
const client = new Client({ name: 'claude-code', version: 'test' });
await client.connect(transport);
const call = async (name, args = {}) => {
  const r = await client.callTool({ name, arguments: args });
  const text = r.content?.[0]?.text ?? '';
  if (r.isError) throw new Error(`${name}: ${text}`);
  try { return JSON.parse(text); } catch { return text; }
};
const tools = await client.listTools();
console.log('tools:', tools.tools.map((t) => t.name).join(', '));

const seed = process.argv.includes('--seed');
if (seed) {
  await call('create_project', { name: 'Microtech', summary: 'Logistics platform: China warehouse to Karachi port', codebasePath: root });
  await call('create_project', { name: 'Masters Research', summary: 'Thesis on agentic retrieval' });
  await call('create_project', { name: 'Personal', summary: 'Life admin and errands' });
}
const found = await call('find_project', { query: 'add shipment tracking', cwd: path.join(root, 'src') });
console.log('find_project ->', found.matches[0]);
const t = await call('create_task', { project: found.matches[0].id, title: 'Implement shipment tracking from China warehouse to Karachi port', plannedDate: 'wednesday', priority: 'high', description: 'Track containers from the Guangzhou warehouse to Karachi port.' });
console.log('create_task ->', t.task, t.duplicate);
const again = await call('create_task', { project: 'microtech', title: 'implement shipment tracking from china warehouse to karachi port' });
console.log('duplicate check ->', again.duplicate);
if (seed) {
  await call('create_task', { project: 'microtech', title: 'Customs document upload', plannedDate: 'today', deadline: 'friday', priority: 'urgent' });
  await call('create_task', { project: 'microtech', title: 'Fix invoice rounding bug', status: 'in_progress', priority: 'medium' });
  await call('create_task', { project: 'microtech', title: 'Carrier API rate limits', status: 'backlog' });
  await call('create_task', { project: 'masters-research', title: 'Draft literature review chapter', plannedDate: 'today', priority: 'high' });
  await call('create_task', { project: 'masters-research', title: 'Email supervisor progress update', plannedDate: 'yesterday' });
  await call('create_task', { project: 'masters-research', title: 'Run retrieval benchmark', deadline: 'monday', priority: 'medium' });
  await call('create_task', { project: 'personal', title: 'Renew car registration', plannedDate: 'tomorrow', deadline: '+5d' });
  const done = await call('create_task', { project: 'personal', title: 'Pay electricity bill', plannedDate: 'today' });
  await call('complete_task', { id: done.task.id });
  await call('log_time', { project: 'microtech', minutes: 95, date: 'today', note: 'API work' });
  await call('log_time', { project: 'masters-research', minutes: 70, date: 'yesterday' });
  await call('log_time', { project: 'microtech', minutes: 180, date: 'yesterday', task: 'MIC-3' });
  await call('log_time', { project: 'personal', minutes: 30, date: 'monday' });
  await call('log_time', { project: 'masters-research', minutes: 120, date: 'tuesday' });
  await call('write_doc', { project: 'microtech', name: 'architecture.md', content: '# Architecture\n\nShipments flow: warehouse → port → customs.\n' });
}
const plan = await call('get_daily_plan');
console.log('daily plan ->', { overdue: plan.overdue.length, today: plan.today.map((x) => x.id), dueSoon: plan.dueSoon.length });
console.log('summary ->', (await call('time_summary')).totalHours, 'h this week');
await client.close();
