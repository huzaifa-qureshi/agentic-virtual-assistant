import fs from 'node:fs';
import path from 'node:path';

/** How to register the stdio MCP server with Claude Code and Codex, for this install. */
export function mcpSetup(workspaceRoot: string) {
  const distDir = typeof __dirname !== 'undefined' ? __dirname : path.join(process.cwd(), 'dist');
  // Inside a packaged Electron app the script must be read from the unpacked copy.
  const script = path.join(distDir, 'mcp.cjs').replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
  const electron = !!process.versions.electron;
  const command = electron ? process.execPath : 'node';
  const env: Record<string, string> = electron ? { ELECTRON_RUN_AS_NODE: '1' } : {};
  const q = (s: string) => (/[\s"]/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s);
  const envFlags = Object.entries(env).map(([k, v]) => `-e ${k}=${v} `).join('');

  const claude = `claude mcp add --scope user ${envFlags}personal-va -- ${q(command)} ${q(script)}`;
  const codexCli = `codex mcp add personal-va ${Object.entries(env).map(([k, v]) => `--env ${k}=${v} `).join('')}-- ${q(command)} ${q(script)}`;
  const tomlStr = (s: string) => JSON.stringify(s);
  const codexToml = [
    '[mcp_servers.personal-va]',
    `command = ${tomlStr(command)}`,
    `args = [${tomlStr(script)}]`,
    ...(electron ? [`env = { ELECTRON_RUN_AS_NODE = "1" }`] : []),
  ].join('\n');
  const json = { mcpServers: { 'personal-va': { command, args: [script], ...(electron ? { env } : {}) } } };

  return {
    script,
    scriptExists: fs.existsSync(script),
    command,
    workspace: workspaceRoot,
    claude,
    codexCli,
    codexToml,
    json: JSON.stringify(json, null, 2),
  };
}
