import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SERVER_NAME = 'personal-va';
const isWin = process.platform === 'win32';
// cmd.exe treats these as syntax.
const CMD_UNSAFE = /["%^&|<>!\r\n]/;

/** The command that starts this install's MCP server: works from a source checkout and from the packaged app. */
function launchSpec() {
  const distDir = typeof __dirname !== 'undefined' ? __dirname : path.join(process.cwd(), 'dist');
  // Inside a packaged Electron app the script must be read from the unpacked copy.
  const script = path.join(distDir, 'mcp.cjs').replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
  const electron = !!process.versions.electron;
  const command = electron ? process.execPath : 'node';
  const env: Record<string, string> = electron ? { ELECTRON_RUN_AS_NODE: '1' } : {};
  return { script, command, env, electron };
}

export type ClientId = 'claude' | 'codex';
/** none: not registered; current: registered and pointing at this install; other: registered but pointing elsewhere (moved or older install). */
export type Registration = 'none' | 'current' | 'other';

export interface ClientStatus {
  id: ClientId;
  name: string;
  /** Whether the CLI is on PATH, so the app can register for you. */
  installed: boolean;
  registration: Registration;
}

function findOnPath(name: string): string | null {
  const exts = isWin ? (process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';').filter(Boolean) : [''];
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const p = path.join(dir, name + ext.toLowerCase());
      if (fs.existsSync(p)) return p;
    }
  }
  return null;
}

const samePath = (a: string, b: string) => (isWin ? a.toLowerCase() === b.toLowerCase() : a === b);

function matches(command: string | undefined, args: unknown, spec: ReturnType<typeof launchSpec>): boolean {
  if (!command || !Array.isArray(args)) return false;
  const commandOk = spec.electron ? samePath(command, spec.command) : /^node(\.exe)?$/i.test(path.basename(command));
  return commandOk && args.some((a) => typeof a === 'string' && samePath(path.resolve(a), path.resolve(spec.script)));
}

function claudeRegistration(spec: ReturnType<typeof launchSpec>): Registration {
  // User-scope servers live in .claude.json (inside CLAUDE_CONFIG_DIR when that is set).
  const file = process.env.CLAUDE_CONFIG_DIR ? path.join(process.env.CLAUDE_CONFIG_DIR, '.claude.json') : path.join(os.homedir(), '.claude.json');
  try {
    const entry = JSON.parse(fs.readFileSync(file, 'utf8'))?.mcpServers?.[SERVER_NAME];
    if (!entry) return 'none';
    return matches(entry.command, entry.args, spec) ? 'current' : 'other';
  } catch {
    return 'none';
  }
}

function codexRegistration(spec: ReturnType<typeof launchSpec>): Registration {
  const file = path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'config.toml');
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return 'none';
  }
  const m = text.match(/^\[mcp_servers\.(?:"personal-va"|personal-va)\][^\S\n]*\n([\s\S]*?)(?=^\[|(?![\s\S]))/m);
  if (!m) return 'none';
  const body = m[1];
  const command = body.match(/^\s*command\s*=\s*("(?:[^"\\]|\\.)*"|'[^']*')/m)?.[1];
  const args = body.match(/^\s*args\s*=\s*(\[[^\]]*\])/m)?.[1];
  const unq = (s: string) => (s.startsWith("'") ? s.slice(1, -1) : JSON.parse(s));
  let argList: string[] = [];
  try {
    argList = args ? JSON.parse(args.replace(/'([^']*)'/g, (_m, s) => JSON.stringify(s))) : [];
  } catch {}
  return matches(command ? unq(command) : undefined, argList, spec) ? 'current' : 'other';
}

export function clientStatus(): ClientStatus[] {
  const spec = launchSpec();
  return [
    { id: 'claude', name: 'Claude Code', installed: !!findOnPath('claude'), registration: claudeRegistration(spec) },
    { id: 'codex', name: 'Codex', installed: !!findOnPath('codex'), registration: codexRegistration(spec) },
  ];
}

function run(exe: string, args: string[]): Promise<{ ok: boolean; out: string }> {
  return new Promise((resolve) => {
    const viaCmd = isWin && /\.(cmd|bat)$/i.test(exe);
    if (viaCmd && [exe, ...args].some((a) => CMD_UNSAFE.test(a))) return resolve({ ok: false, out: 'A path has characters cmd.exe cannot take safely.' });
    // .cmd shims (npm installs) need cmd.exe. With /s, cmd strips only the outer quotes, so quoted paths with spaces survive.
    const quote = (a: string) => (/\s/.test(a) ? `"${a}"` : a);
    const [file, argv] = viaCmd ? ['cmd.exe', ['/d', '/s', '/c', `"${[exe, ...args].map(quote).join(' ')}"`]] : [exe, args];
    execFile(file, argv, { windowsHide: true, timeout: 60_000, windowsVerbatimArguments: viaCmd }, (err, stdout, stderr) => {
      resolve({ ok: !err, out: `${stdout}${stderr}`.trim() });
    });
  });
}

/** Register (or re-point) this install's MCP server with Claude Code or Codex, using their own CLIs. */
export async function registerClient(id: ClientId): Promise<ClientStatus> {
  const spec = launchSpec();
  if (!fs.existsSync(spec.script)) throw new Error(`The MCP server was not found at ${spec.script}. Build the app first.`);
  if (isWin && [spec.command, spec.script].some((p) => CMD_UNSAFE.test(p))) {
    throw new Error('The install path has characters that cannot be passed safely. Copy the command below instead.');
  }
  const exe = findOnPath(id);
  if (!exe) throw new Error(`${id === 'claude' ? 'Claude Code' : 'Codex'} was not found on PATH. Install it, or copy the command below.`);

  const envArgs = (flag: string) => Object.entries(spec.env).flatMap(([k, v]) => [flag, `${k}=${v}`]);
  if (id === 'claude') {
    await run(exe, ['mcp', 'remove', '--scope', 'user', SERVER_NAME]); // fine if it was not registered
    const r = await run(exe, ['mcp', 'add', '--scope', 'user', ...envArgs('-e'), SERVER_NAME, '--', spec.command, spec.script]);
    if (!r.ok) throw new Error(r.out || 'Claude Code could not add the server.');
  } else {
    await run(exe, ['mcp', 'remove', SERVER_NAME]);
    const r = await run(exe, ['mcp', 'add', SERVER_NAME, ...envArgs('--env'), '--', spec.command, spec.script]);
    if (!r.ok) throw new Error(r.out || 'Codex could not add the server.');
  }
  const status = clientStatus().find((c) => c.id === id)!;
  if (status.registration !== 'current') throw new Error('The server was added, but the client config does not show it yet. Try the command below.');
  return status;
}

/** How to register the stdio MCP server with Claude Code and Codex, for this install. */
export function mcpSetup(workspaceRoot: string) {
  const { script, command, env, electron } = launchSpec();
  const q = (s: string) => (/[\s"]/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s);
  const envFlags = Object.entries(env).map(([k, v]) => `-e ${k}=${v} `).join('');

  const claude = `claude mcp add --scope user ${envFlags}${SERVER_NAME} -- ${q(command)} ${q(script)}`;
  const codexCli = `codex mcp add ${SERVER_NAME} ${Object.entries(env).map(([k, v]) => `--env ${k}=${v} `).join('')}-- ${q(command)} ${q(script)}`;
  const tomlStr = (s: string) => JSON.stringify(s);
  const codexToml = [
    `[mcp_servers.${SERVER_NAME}]`,
    `command = ${tomlStr(command)}`,
    `args = [${tomlStr(script)}]`,
    ...(electron ? [`env = { ELECTRON_RUN_AS_NODE = "1" }`] : []),
  ].join('\n');
  const json = { mcpServers: { [SERVER_NAME]: { command, args: [script], ...(electron ? { env } : {}) } } };

  return {
    script,
    scriptExists: fs.existsSync(script),
    command,
    workspace: workspaceRoot,
    clients: clientStatus(),
    claude,
    codexCli,
    codexToml,
    json: JSON.stringify(json, null, 2),
  };
}
