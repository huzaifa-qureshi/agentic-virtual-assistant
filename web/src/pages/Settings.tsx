import { useEffect, useState } from 'react';
import { Check, ChevronRight, Copy, Download, FolderOpen, LogOut, Plug } from 'lucide-react';
import { api, MODE, type McpClientStatus, type McpInfo } from '../api';
import { DOWNLOAD_URL, REPO_URL } from '../links';
import { updates, useUpdates, type UpdateState } from '../updates';
import { useStore } from '../store';
import { ACCENTS } from '../theme';
import { cx } from '../util';
import { Segmented } from '../components/ui';

function CopyBlock({ label, text }: { label: string; text: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="copyblock">
      <div className="copyblock-head">
        <span className="field-label">{label}</span>
        <button
          className="btn text small"
          onClick={async () => {
            await navigator.clipboard.writeText(text);
            setDone(true);
            setTimeout(() => setDone(false), 1500);
          }}
        >
          {done ? <Check size={13} /> : <Copy size={13} />} {done ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="mono">{text}</pre>
    </div>
  );
}

function AgentRow({ client, onDone }: { client: McpClientStatus; onDone: (c: McpClientStatus) => void }) {
  const { toast } = useStore();
  const [busy, setBusy] = useState(false);
  const state =
    client.registration === 'current'
      ? { text: 'Connected', tone: 'ok' }
      : client.registration === 'other'
        ? { text: 'Points to another install', tone: 'warn' }
        : client.installed
          ? { text: 'Not connected', tone: 'off' }
          : { text: 'Not installed on this computer', tone: 'off' };
  return (
    <div className="agent-row">
      <span className={cx('agent-dot', state.tone)} />
      <div className="agent-text">
        <strong>{client.name}</strong>
        <span className="muted small">{state.text}</span>
      </div>
      {client.installed && client.registration !== 'current' && (
        <button
          className="btn tonal small"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const c = await api.mcpRegister(client.id);
              onDone(c);
              toast(`${client.name} is connected. Start a new ${client.name} session to use it.`);
            } catch (e) {
              toast(e instanceof Error ? e.message : String(e), 'error');
            } finally {
              setBusy(false);
            }
          }}
        >
          <Plug size={13} /> {busy ? 'Connecting…' : client.registration === 'other' ? 'Reconnect' : 'Connect'}
        </button>
      )}
    </div>
  );
}

function updateText(u: UpdateState): string {
  switch (u.status) {
    case 'checking':
      return 'Checking for updates…';
    case 'none':
      return 'You have the latest version.';
    case 'downloading':
      return `Downloading v${u.version}… ${u.progress}%`;
    case 'ready':
      return `Version ${u.version} is ready. Restart to finish updating.`;
    case 'error':
      return "Couldn't check for updates. It tries again automatically.";
    case 'dev':
      return 'Running from source: updates come from git, not from releases.';
    case 'unsupported':
      return 'The portable version does not update itself. Download the installer to get automatic updates.';
    default:
      return 'Updates are checked automatically and installed when you restart.';
  }
}

function UpdatesSection() {
  const u = useUpdates();
  if (!u) return null;
  return (
    <section className="card-section">
      <h3 className="card-title">About & updates</h3>
      <div className="kv">
        <span>Version</span>
        <b>{u.current}</b>
      </div>
      <p className={cx('muted small', u.status === 'error' && 'error-text')} title={u.error ?? undefined}>
        {updateText(u)}
      </p>
      <div className="dialog-actions start">
        {u.status === 'ready' ? (
          <button className="btn filled" onClick={() => updates.install()}>
            Restart and update
          </button>
        ) : u.status === 'dev' ? null : u.status === 'unsupported' ? (
          <button className="btn tonal" onClick={() => updates.openDownloadPage()}>
            <Download size={14} /> Download installer
          </button>
        ) : (
          <button className="btn tonal" disabled={u.status === 'checking' || u.status === 'downloading'} onClick={() => updates.check()}>
            Check for updates
          </button>
        )}
      </div>
    </section>
  );
}

export function Settings() {
  const s = useStore();
  const [mcp, setMcp] = useState<McpInfo | null>(null);
  const browser = MODE === 'browser';
  useEffect(() => {
    if (!browser) api.mcpInfo().then(setMcp, () => {});
  }, [browser]);

  return (
    <div className="stage scroll dotgrid">
      <div className="page settings-col">
        <h1 className="display">Settings</h1>

        <section className="card-section">
          <h3 className="card-title">Appearance</h3>
          <div className="field-label">Mode</div>
          <Segmented
            value={s.settings.themeMode}
            onChange={(v) => s.saveSettings({ themeMode: v })}
            options={[
              { value: 'dark', label: 'Dark' },
              { value: 'light', label: 'Light' },
              { value: 'system', label: 'System' },
            ]}
          />
          <div className="field-label" style={{ marginTop: 18 }}>
            Accent palette
          </div>
          <div className="accents">
            {ACCENTS.map((a) => (
              <button key={a.hex} className={cx('accent', s.settings.accent === a.hex && 'on')} onClick={() => s.saveSettings({ accent: a.hex })}>
                <span className="accent-sw" style={{ background: a.hex }} />
                {a.name}
              </button>
            ))}
            <label className="accent custom">
              <input type="color" value={s.settings.accent} onChange={(e) => s.saveSettings({ accent: e.target.value })} />
              Custom
            </label>
          </div>
          <p className="muted small">The whole interface derives its Material 3 color scheme from this accent.</p>
        </section>

        <section className="card-section">
          <h3 className="card-title">Workspace</h3>
          <div className="kv">
            <span>Name</span>
            <b>{s.app?.workspace?.name}</b>
            <span>Folder</span>
            <span className="mono">{s.app?.workspace?.path}</span>
          </div>
          {browser && (
            <p className="muted small">
              Running in the browser: Chrome edits this folder directly. Browsers don't reveal a folder's full location, so open it from Explorer yourself when
              you need to.
            </p>
          )}
          <div className="dialog-actions start">
            {!browser && (
              <button className="btn tonal" onClick={() => api.open('workspace').catch((e) => s.toast(e.message, 'error'))}>
                <FolderOpen size={14} /> Open folder
              </button>
            )}
            <button
              className="btn outline"
              onClick={async () => {
                await api.closeWorkspace();
                await s.reloadAll();
              }}
            >
              <LogOut size={14} /> Switch workspace
            </button>
          </div>
        </section>

        <section className="card-section">
          <h3 className="card-title">Coding agents (MCP)</h3>
          <p className="muted">
            {browser
              ? 'Claude Code and Codex can find your projects, add and update tasks, read docs and log time through the Personal VA MCP server.'
              : 'Register the Personal VA MCP server once and Claude Code or Codex can find your projects, add and update tasks, read docs and log time. Changes show up here instantly. The server works even when this window is closed.'}
          </p>
          {browser && (
            <>
              <p className="muted small">
                Agents run on your computer, so they connect through the MCP server that comes with the desktop app. Install it, open this same workspace folder
                there once, and connect Claude Code or Codex from its Settings. Tasks they add show up here too, since both read the same folder.
              </p>
              <div className="dialog-actions start">
                <a className="btn tonal" href={DOWNLOAD_URL} target="_blank" rel="noopener">
                  <Download size={14} /> Get the Windows app
                </a>
                <a className="btn text" href={REPO_URL} target="_blank" rel="noopener">
                  Run from source
                </a>
              </div>
            </>
          )}
          {mcp && (
            <>
              {!mcp.scriptExists && <p className="error-text">The MCP script was not found at {mcp.script}. Run "npm run build" first.</p>}
              <div className="agent-list">
                {mcp.clients.map((c) => (
                  <AgentRow
                    key={c.id}
                    client={c}
                    onDone={(nc) =>
                      setMcp({
                        ...mcp,
                        clients: mcp.clients.map((x) => (x.id === nc.id ? nc : x)),
                      })
                    }
                  />
                ))}
              </div>
              <p className="muted small">
                Try it: in Claude Code, say “Add a task
                {s.projects[0] ? ` to ${s.projects[0].name}` : ''} for Wednesday: write the release notes”. Run from a project's codebase folder, the agent
                picks that project by itself.
              </p>
              <details className="manual-setup">
                <summary>
                  <ChevronRight size={14} /> Set up manually or with another MCP client
                </summary>
                <CopyBlock label="Claude Code (run in a terminal)" text={mcp.claude} />
                <CopyBlock label="Codex CLI" text={mcp.codexCli} />
                <CopyBlock label="Codex config (~/.codex/config.toml)" text={mcp.codexToml} />
                <CopyBlock label="Other MCP clients (JSON)" text={mcp.json} />
              </details>
            </>
          )}
        </section>

        <UpdatesSection />

        <section className="card-section">
          <h3 className="card-title">Install</h3>
          <p className="muted small">
            {browser
              ? 'Install Personal VA as an app from the install icon in Chrome’s address bar. It opens in its own window and remembers your workspace folder.'
              : s.app?.desktop
                ? 'You are using the desktop app. The same workspace is also available in Chrome at http://localhost:4777 while the app runs, and can be installed from there as a PWA.'
                : 'In Chrome, use the install icon in the address bar to add Personal VA as an app. The desktop build bundles this runtime so nothing needs starting by hand.'}
          </p>
        </section>
      </div>
    </div>
  );
}
