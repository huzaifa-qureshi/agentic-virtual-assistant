import { execFile } from 'node:child_process';
import fsp from 'node:fs/promises';
import path from 'node:path';

export interface GitInfo {
  branch: string | null;
  commit: string | null;
  when: string | null;
}

/** Current branch (from .git/HEAD) and the last commit's subject, for codebase cards. */
export async function gitInfo(dir: string): Promise<GitInfo | null> {
  let branch: string | null = null;
  try {
    const head = (await fsp.readFile(path.join(dir, '.git', 'HEAD'), 'utf8')).trim();
    branch = head.startsWith('ref:') ? head.replace(/^ref:\s*refs\/heads\//, '') : head.slice(0, 7);
  } catch {
    return null; // not a git repository (or a worktree we don't need to follow)
  }
  const last = await new Promise<string | null>((resolve) =>
    // A repo's own config could name programs for git to run (signature checks, fsmonitor); switch those off.
    execFile('git', ['-c', 'log.showSignature=false', '-c', 'core.fsmonitor=false', '--no-pager', '-C', dir, 'log', '-1', '--format=%s%x09%cr'], { windowsHide: true, timeout: 3000 }, (err, out) => resolve(err ? null : out.trim())),
  );
  const [commit, when] = last ? last.split('\t') : [null, null];
  return { branch, commit: commit || null, when: when || null };
}
