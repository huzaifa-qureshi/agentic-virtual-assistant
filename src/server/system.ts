import { spawn, execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const isWin = process.platform === 'win32';

function launch(cmd: string, args: string[], opts: { cwd?: string } = {}): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: opts.cwd, detached: true, stdio: 'ignore', windowsHide: false });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

function assertExists(p: string) {
  if (!p || !fs.existsSync(p)) throw new Error(`Path not found: ${p}`);
}

// cmd.exe treats these as syntax; refuse them in anything we pass through it.
const CMD_UNSAFE = /["%^&|<>!\r\n]/;

function findVsCode(): string | null {
  if (!isWin) return null;
  const candidates = [
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Microsoft VS Code', 'Code.exe'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Microsoft VS Code', 'Code.exe'),
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft VS Code', 'Code.exe'),
  ];
  return candidates.find((c) => fs.existsSync(c)) ?? null;
}

export async function openInVsCode(target: string) {
  assertExists(target);
  const exe = findVsCode();
  if (exe) return launch(exe, [target]);
  if (isWin) {
    if (CMD_UNSAFE.test(target)) throw new Error('This path has characters that cannot be passed to VS Code safely.');
    return launch('cmd.exe', ['/d', '/c', 'code', target]);
  }
  return launch('code', [target]);
}

export async function openFolder(target: string) {
  assertExists(target);
  if (isWin) return launch('explorer.exe', [target]);
  return launch(process.platform === 'darwin' ? 'open' : 'xdg-open', [target]);
}

export async function openUrl(url: string) {
  if (!/^https?:\/\//i.test(url)) throw new Error('Only http(s) links can be opened.');
  if (isWin) return launch('rundll32.exe', ['url.dll,FileProtocolHandler', url]);
  return launch(process.platform === 'darwin' ? 'open' : 'xdg-open', [url]);
}

function hasWindowsTerminal(): boolean {
  const p = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WindowsApps', 'wt.exe');
  return fs.existsSync(p);
}

/** Open a terminal in `cwd`, optionally running Claude Code. */
export async function openTerminal(cwd: string, claude?: { sessionId?: string | null; mode: 'new' | 'continue' | 'resume' }) {
  assertExists(cwd);
  const claudeArgs: string[] = [];
  if (claude) {
    claudeArgs.push('claude');
    if (claude.mode === 'continue') claudeArgs.push('--continue');
    if (claude.mode === 'resume' && claude.sessionId) {
      if (!/^[\w-]+$/.test(claude.sessionId)) throw new Error('Invalid session id.');
      claudeArgs.push('--resume', claude.sessionId);
    }
  }
  if (isWin) {
    if (hasWindowsTerminal()) {
      const args = ['-d', cwd];
      if (claudeArgs.length) args.push('cmd', '/k', ...claudeArgs);
      return launch('wt.exe', args);
    }
    return launch('cmd.exe', ['/c', 'start', '', 'cmd', '/k', ...claudeArgs], { cwd });
  }
  if (process.platform === 'darwin') {
    const script = `tell application "Terminal" to do script "cd ${JSON.stringify(cwd).slice(1, -1)}${claudeArgs.length ? ' && ' + claudeArgs.join(' ') : ''}"`;
    return launch('osascript', ['-e', script]);
  }
  return launch('x-terminal-emulator', claudeArgs.length ? ['-e', ...claudeArgs] : [], { cwd });
}

/** Native folder picker. Works for the browser too, because the runtime opens it. */
export function pickFolder(title = 'Choose a folder'): Promise<string | null> {
  return new Promise((resolve, reject) => {
    if (!isWin) return reject(new Error('Type the folder path instead (native picker is Windows-only in this build).'));
    const ps = `
Add-Type -AssemblyName System.Windows.Forms
$owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false; WindowState = 'Minimized' }
$d = New-Object System.Windows.Forms.FolderBrowserDialog
$d.Description = $env:VA_PICK_TITLE
$d.UseDescriptionForTitle = $true
$d.ShowNewFolderButton = $true
if ($d.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($d.SelectedPath) }
$owner.Dispose()`;
    execFile(
      'powershell.exe',
      ['-NoProfile', '-STA', '-NonInteractive', '-Command', ps],
      { env: { ...process.env, VA_PICK_TITLE: title }, windowsHide: true, timeout: 10 * 60_000 },
      (err, stdout) => {
        if (err) return reject(err);
        const p = stdout.trim();
        resolve(p || null);
      },
    );
  });
}

export function homeDir() {
  return os.homedir();
}
