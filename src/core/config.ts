import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { writeFileAtomic } from './node-storage';

/** Per-machine app config: which folder is the workspace. Data itself lives in the workspace. */
export interface AppConfig {
  workspacePath: string | null;
  recentWorkspaces: string[];
  port: number;
}

export const DEFAULT_PORT = 4777;

export function configDir(): string {
  if (process.env.VA_CONFIG_DIR) return process.env.VA_CONFIG_DIR;
  if (process.platform === 'win32') return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'PersonalVA');
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'PersonalVA');
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'personal-va');
}

const configFile = () => path.join(configDir(), 'config.json');

export async function readConfig(): Promise<AppConfig> {
  try {
    const raw = JSON.parse(await fsp.readFile(configFile(), 'utf8'));
    return {
      workspacePath: typeof raw.workspacePath === 'string' ? raw.workspacePath : null,
      recentWorkspaces: Array.isArray(raw.recentWorkspaces) ? raw.recentWorkspaces.filter((x: unknown) => typeof x === 'string') : [],
      port: Number.isInteger(raw.port) ? raw.port : DEFAULT_PORT,
    };
  } catch {
    return { workspacePath: null, recentWorkspaces: [], port: DEFAULT_PORT };
  }
}

export async function writeConfig(patch: Partial<AppConfig>): Promise<AppConfig> {
  const next = { ...(await readConfig()), ...patch };
  await writeFileAtomic(configFile(), JSON.stringify(next, null, 2));
  return next;
}
