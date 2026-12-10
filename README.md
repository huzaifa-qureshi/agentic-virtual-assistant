# Personal VA

A local-first personal assistant, second brain and work dashboard. One app, three ways in:

- **Windows desktop app**: double-click `Personal VA.exe`. It runs the local runtime itself and sits in the tray.
  Right-click the tray icon to start, pause, stop or switch the timer (the icon gets a green dot while it runs, amber when
  paused), or to open the **mini timer**: a small always-on-top window you can drag anywhere, also opened from the pop-out
  button on the Timer page.
- **Chrome PWA**: while the runtime runs, open <http://localhost:4777> and install it from the address bar.
- **Coding agents**: Claude Code and Codex talk to the same data through the bundled MCP server.

- **Web app (hosted, e.g. Vercel)**: in Chrome or Edge on a computer, the page asks for a folder and edits it directly through
  the File System Access API. Nothing to install. Firefox, Safari and phones see an "Open in Chrome or Edge" page.

All of them read and write the same workspace folder. There is no cloud database.

| | Web app (hosted) | Desktop app / local runtime |
|---|---|---|
| Projects, Kanban, Today, Timer, docs | ✅ | ✅ |
| Live updates when an agent or editor changes a file | ✅ (Chrome's folder watcher, polling fallback) | ✅ |
| Open in VS Code | ✅ (`vscode://` link) | ✅ |
| Open Explorer / terminal / resume Claude Code | Copies the path or command | ✅ one click |
| Recent Claude Code sessions | — | ✅ |
| MCP for Claude Code / Codex | Through the desktop app's MCP server, on the same folder | ✅ bundled |
| Browsers | Chrome, Edge (desktop) | Any |

The page picks its mode by itself: served by the local runtime (`localhost`) it uses the runtime; hosted anywhere else
it uses the browser. Add `?mode=browser` to try browser mode locally.

## Architecture

```
src/core/      workspace store: plain files, a cross-process lock, task ids, daily plan logic.
               Talks to files through a Storage interface: Node (node-storage.ts) or the browser (web/src/browser)
src/server/    the local runtime: HTTP API + live updates (SSE) + serves the UI, opens VS Code/folders/terminals
src/mcp/       stdio MCP server for Claude Code / Codex (uses src/core directly, so it works with the app closed)
web/           React UI (Vite): Railway-style layout, Material 3 color, pixel-art backdrop
electron/      desktop shell: starts the runtime in-process, tray, native folder picker
```

- **Source of truth** is the workspace folder you pick on first launch: `projects/<id>/project.md`,
  `projects/<id>/tasks/<KEY-N>.md`, `projects/<id>/docs/*.md`, `time/YYYY-MM.jsonl`, `time/active.json`.
  See the `README.md` and `AGENTS.md` written into the workspace.
- **No duplicates, no clobbering**: every write takes a lock in `.va/lock` and is atomic (temp file + rename).
  Task ids (`MIC-12`) are allocated under the lock; `create_task` returns the existing open task when the
  title matches. One file per task means agents editing different tasks never conflict.
- **Instant updates**: the runtime watches the folder and pushes changes to every open window, whoever made
  them (the UI, an MCP agent, or a hand edit).
- **Planned date vs deadline** are separate fields everywhere. "Do X on Wednesday" sets `plannedDate` only.
- **Browser limits**: the browser never touches the disk or launches programs. The runtime does that
  (folder picker, VS Code, Explorer, Windows Terminal + Claude Code), and only accepts requests from
  `localhost` pages with the app's client header.

## Develop

```powershell
npm install
npm run build          # web UI + dist/server.cjs + dist/mcp.cjs
npm start              # runtime + UI on http://localhost:4777
npm run desktop        # same, inside the Electron shell
npm run dist:win       # Windows installer + portable exe in release/
```

**Release a new desktop version** (installed apps update themselves):

1. Bump `"version"` in `package.json` (e.g. `0.2.0` → `0.3.0`). Updates only go to higher versions.
2. Create a GitHub token with **Contents: read and write** on this repo, and set it for the terminal session:
   `$env:GH_TOKEN = "<token>"`
3. `npm run release:win` builds the installer and portable exe and uploads them, with `latest.yml`, to a GitHub release
   `v<version>`.

Installed apps check GitHub Releases 15 seconds after starting and every 4 hours, download the update in the background,
and show **Update ready · Restart** (top bar and tray). If you don't restart, it installs the next time the app quits.
The portable exe doesn't update itself; it links to the latest release instead. The repo (or at least its releases)
must be public for installed apps to download updates.

**Deploy the web app** (Vercel): `vercel.json` builds only the UI (`npm run build:web` → `dist/web`) and serves it as a
single-page app. Push to the connected repo and Vercel redeploys.

For UI work with hot reload: `npm run dev:server` and `npm run dev:web` (http://localhost:5177).

## Connect Claude Code and Codex

Open **Settings → Coding agents** in the app for commands with the right paths. For a source checkout:

```powershell
claude mcp add --scope user personal-va -- node "<repo>\dist\mcp.cjs"
codex mcp add personal-va -- node "<repo>\dist\mcp.cjs"
```

Tools: `get_workspace_overview`, `find_project` (pass `cwd`), `list_projects`, `get_project`, `create_project`,
`update_project`, `list_tasks`, `get_task`, `create_task`, `update_task`, `complete_task`, `delete_task`,
`get_daily_plan`, `list_docs`, `read_doc`, `write_doc`, `timer_status`, `start_timer`, `pause_timer`,
`resume_timer`, `stop_timer`, `log_time`, `time_summary`.

## Quick-add syntax

In the command box (Ctrl K or the home screen): `Ship invoices @microtech ^wed due:fri !high #billing`
→ project, planned date, deadline, priority, tag.
