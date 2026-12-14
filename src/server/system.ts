import { spawn, execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const isWin = process.platform === 'win32';

function launch(cmd: string, args: string[], opts: { cwd?: string; verbatim?: boolean } = {}): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: opts.cwd, detached: true, stdio: 'ignore', windowsHide: false, windowsVerbatimArguments: opts.verbatim });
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

/**
 * Files that are safe to hand to their default app: documents and media, nothing that runs code. Board files and
 * project links can come from a shared folder, and "opening" a .exe, .bat, .lnk or .hta would run it.
 */
const SAFE_TO_OPEN = /\.(pdf|png|jpe?g|gif|webp|avif|bmp|ico|heic|mp4|webm|mov|m4v|mkv|avi|mp3|wav|ogg|m4a|flac|txt|md|markdown|csv|tsv|json|ya?ml|log|rtf|docx|xlsx|pptx|odt|ods|odp|zip|psd|fig|sketch)$/i;

/** Open a folder, or a document with its default app. Any other file is only shown, selected, in its folder. */
export async function openFolder(target: string): Promise<string | undefined> {
  assertExists(target);
  if (fs.statSync(target).isDirectory() || SAFE_TO_OPEN.test(target)) {
    if (isWin) await launch('explorer.exe', [target]);
    else await launch(process.platform === 'darwin' ? 'open' : 'xdg-open', [target]);
    return undefined;
  }
  // Windows paths can't contain quotes, so this argument can't be broken out of.
  if (isWin) await launch('explorer.exe', [`/select,"${target}"`], { verbatim: true });
  else if (process.platform === 'darwin') await launch('open', ['-R', target]);
  else await launch('xdg-open', [path.dirname(target)]);
  return `Showing ${path.basename(target)} in its folder: this kind of file isn't opened directly.`;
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
      // wt treats ";" in its arguments as "start another command", so the folder goes in as the working
      // directory ("-d .") rather than on the command line.
      const args = ['-d', '.'];
      if (claudeArgs.length) args.push('cmd', '/k', ...claudeArgs);
      return launch('wt.exe', args, { cwd });
    }
    return launch('cmd.exe', ['/c', 'start', '', 'cmd', '/k', ...claudeArgs], { cwd });
  }
  if (process.platform === 'darwin') {
    const script = `tell application "Terminal" to do script "cd ${JSON.stringify(cwd).slice(1, -1)}${claudeArgs.length ? ' && ' + claudeArgs.join(' ') : ''}"`;
    return launch('osascript', ['-e', script]);
  }
  return launch('x-terminal-emulator', claudeArgs.length ? ['-e', ...claudeArgs] : [], { cwd });
}

/**
 * The modern Explorer-style folder picker (IFileOpenDialog with FOS_PICKFOLDERS): navigation pane,
 * Quick access, address bar. The old FolderBrowserDialog tree only shows "This PC" and drives.
 */
const PICKER_CS = `
using System;
using System.Runtime.InteropServices;
using System.Windows.Forms;

public static class VaFolderPicker {
  [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")] class FileOpenDialogCo {}

  [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IFileDialog {
    [PreserveSig] int Show(IntPtr parent);
    void SetFileTypes(uint c, IntPtr specs);
    void SetFileTypeIndex(uint i);
    void GetFileTypeIndex(out uint i);
    void Advise(IntPtr sink, out uint cookie);
    void Unadvise(uint cookie);
    void SetOptions(uint fos);
    void GetOptions(out uint fos);
    void SetDefaultFolder(IShellItem item);
    void SetFolder(IShellItem item);
    void GetFolder(out IShellItem item);
    void GetCurrentSelection(out IShellItem item);
    void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string name);
    void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string name);
    void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
    void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string label);
    void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string label);
    void GetResult(out IShellItem item);
  }

  [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItem {
    void BindToHandler(IntPtr pbc, ref Guid bhid, ref Guid riid, out IntPtr ppv);
    void GetParent(out IShellItem parent);
    void GetDisplayName(uint sigdn, [MarshalAs(UnmanagedType.LPWStr)] out string name);
    void GetAttributes(uint mask, out uint attrs);
    void Compare(IShellItem other, uint hint, out int order);
  }

  [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
  static extern void SHCreateItemFromParsingName(string path, IntPtr pbc, [MarshalAs(UnmanagedType.LPStruct)] Guid riid, out IShellItem item);

  public static string Pick(string title, string start) {
    // A tiny invisible topmost window so the dialog opens in front of the browser.
    var owner = new Form { TopMost = true, ShowInTaskbar = false, FormBorderStyle = FormBorderStyle.None,
      Opacity = 0, Width = 1, Height = 1, StartPosition = FormStartPosition.CenterScreen };
    owner.Show();
    owner.Activate();
    try {
      var dlg = (IFileDialog)new FileOpenDialogCo();
      dlg.SetOptions(0x20 | 0x40 | 0x800); // PICKFOLDERS | FORCEFILESYSTEM | PATHMUSTEXIST
      if (!string.IsNullOrEmpty(title)) dlg.SetTitle(title);
      if (!string.IsNullOrEmpty(start) && System.IO.Directory.Exists(start)) {
        try {
          IShellItem folder;
          SHCreateItemFromParsingName(start, IntPtr.Zero, typeof(IShellItem).GUID, out folder);
          dlg.SetFolder(folder);
        } catch {}
      }
      if (dlg.Show(owner.Handle) != 0) return null; // cancelled
      IShellItem result;
      dlg.GetResult(out result);
      string path;
      result.GetDisplayName(0x80058000, out path); // SIGDN_FILESYSPATH
      return path;
    } finally {
      owner.Close();
    }
  }
}`;

/** Native folder picker. Works for the browser too, because the runtime opens it. */
export function pickFolder(title = 'Choose a folder', startPath?: string | null): Promise<string | null> {
  return new Promise((resolve, reject) => {
    if (!isWin) return reject(new Error('Type the folder path instead (native picker is Windows-only in this build).'));
    const ps = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -ReferencedAssemblies System.Windows.Forms -TypeDefinition $env:VA_PICK_CS
$p = [VaFolderPicker]::Pick($env:VA_PICK_TITLE, $env:VA_PICK_START)
if ($p) { [Console]::Out.Write($p) }`;
    execFile(
      'powershell.exe',
      ['-NoProfile', '-STA', '-NonInteractive', '-Command', ps],
      {
        env: { ...process.env, VA_PICK_CS: PICKER_CS, VA_PICK_TITLE: title, VA_PICK_START: startPath || '' },
        windowsHide: true,
        timeout: 10 * 60_000,
      },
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
