# Personal VA

A local-first work dashboard: projects, a Kanban board, a daily plan, a time tracker and project docs, all stored as
plain files in a folder you choose. Coding agents (Claude Code, Codex) can read and update the same data through a
built-in MCP server.

No account, no cloud database, no telemetry.

![Personal VA: the Projects screen](docs/screenshot.jpg)

## What it does

- **Today**: what's planned for today, what's overdue, what's due soon. A planned day and a hard deadline are separate fields.
- **Projects**: each project gets a Kanban board, task list, docs, links to its code folders, and recent Claude Code sessions.
- **Project canvas**: an infinite board for notes, links, images, videos and files, split into screens.
- **Timer and timesheet**: start, pause and switch the timer from the app, the tray or a small always-on-top mini timer. Add hours to any day, including overnight shifts.
- **Command box** (`Ctrl K`): search, jump anywhere, or add a task in one line (see [Quick-add](#quick-add)).
- **Coding agents**: Claude Code and Codex create tasks, log time and write docs in the same workspace through MCP.

## Get started

There are three ways to use it. They all read and write the same kind of workspace folder.

| | Desktop app (recommended) | Web app | From source |
|---|---|---|---|
| For | Windows 10 and 11 | Trying it out, or no install rights | Developers |
| Install | Download the installer | Nothing; open the site in Chrome or Edge | `npm install` |
| MCP for Claude Code and Codex | ✅ one click in Settings | ❌ (use the desktop app's) | ✅ |
| Tray timer, mini timer, start with Windows | ✅ | ❌ | ✅ (`npm run desktop`) |
| Open VS Code, Explorer, a terminal or Claude Code in one click | ✅ | Copies the path or command | ✅ |
| Updates | Automatic | Reload the page | `git pull` |

### Desktop app (Windows)

1. Download `PersonalVA-Setup-<version>.exe` from the [latest release](https://github.com/huzaifa-qureshi/agentic-virtual-assistant/releases/latest).
2. Run it. The installer isn't code-signed yet, so Windows may show **"Windows protected your PC"**: click
   **More info → Run anyway**. Your browser may also say the file "isn't commonly downloaded"; choose **Keep**.
3. Choose a workspace folder: an empty folder for a fresh start, or an existing Personal VA workspace.

The app sits in the tray when you close the window, so the timer keeps running. Right-click the tray icon to control the
timer, open the mini timer, or turn on **Start with Windows**.

**Updates** download in the background. The app checks shortly after it starts and then every 4 hours, and shows
**Update ready · Restart** when one is ready. If you don't restart, it installs the next time you quit.

**Portable version**: `PersonalVA-portable-<version>.exe` runs without installing, but it can't update itself. Download the
new version from the releases page instead.

**Checking a download** (optional): each release has a `SHA256SUMS.txt`. In PowerShell, run
`Get-FileHash .\PersonalVA-Setup-<version>.exe` and compare the hash with the one in that file.

### Web app (Chrome or Edge)

Open <https://agentic-virtual-assistant.vercel.app> in Chrome or Edge on a computer, choose a folder, and allow access when
the browser asks. The site only delivers the app's files: your workspace is read and written on your own disk through the
browser's File System Access API, and it never leaves your machine. Firefox, Safari and phones don't support that API,
so they see an "Open in Chrome or Edge" page.

Want your own copy of the web app? Fork this repo and import it into [Vercel](https://vercel.com/new). `vercel.json` already
has the settings. Any static host works too: `npm run build:web` and serve `dist/web` over **HTTPS**, because browsers
only allow folder access on secure sites.

### From source

You need [Node.js](https://nodejs.org) 22.12 or newer.

```powershell
git clone https://github.com/huzaifa-qureshi/agentic-virtual-assistant.git
cd agentic-virtual-assistant
npm install
npm run build
npm start              # runtime + UI on http://localhost:4777
npm run desktop        # or the same inside the desktop shell
```

While the runtime is running you can also install <http://localhost:4777> as an app from Chrome's address bar.

## Connect Claude Code and Codex

In the desktop app, open **Settings → Coding agents (MCP)** and click **Connect** next to Claude Code or Codex. If a CLI
isn't on your PATH, the same page shows the exact command to copy, with the right paths for your install.

For a source checkout:

```powershell
claude mcp add --scope user personal-va -- node "<repo>\dist\mcp.cjs"
codex mcp add personal-va -- node "<repo>\dist\mcp.cjs"
```

The MCP server reads the workspace straight from disk, so agents work even when the app is closed. Tools:
`get_workspace_overview`, `find_project` (pass `cwd`), `list_projects`, `get_project`, `create_project`,
`update_project`, `list_tasks`, `get_task`, `create_task`, `update_task`, `complete_task`, `delete_task`,
`get_daily_plan`, `list_docs`, `read_doc`, `write_doc`, `get_board`, `add_to_board`, `timer_status`, `start_timer`,
`pause_timer`, `resume_timer`, `stop_timer`, `log_time`, `time_summary`.

Try asking your agent: *"add a task to fix the login redirect on Wednesday"* or *"how much time did I log this week?"*

## Quick-add

In the command box (`Ctrl K`, or on the home screen):

```
Ship invoices @northwind ^wed due:fri !high #billing
```

`@project` · `^planned day` · `due:deadline` · `!priority` · `#tag`. Days can be `today`, `tomorrow`, weekday names, or
`YYYY-MM-DD`.

## Your data

Everything lives in the workspace folder you picked, as Markdown and JSON you can open in any editor:

```
.va/                     app metadata (settings, trash, the write lock)
projects/<id>/
  project.md             project details and notes
  tasks/<KEY-N>.md       one file per task
  docs/*.md              project docs
  board/                 the project canvas and the files on it
time/
  YYYY-MM.jsonl          time entries
  active.json            the running timer
```

Outside the workspace, the app keeps only `%APPDATA%\PersonalVA\config.json` (which folder is your workspace) and the
desktop window's browser cache in `%APPDATA%\Personal VA`.

Back the workspace up like any folder: put it in git, copy it to a drive, or keep it in a folder you already back up.
Edits made by the app, by agents and by hand are all safe together: every write takes a lock and replaces files
atomically, and open windows update straight away when a file changes.

## Privacy

Personal VA has no accounts, analytics or telemetry. Your workspace is only ever read and written on your own computer.

These are the only times it goes online:

- **Update checks** (desktop app): it asks GitHub Releases for a newer version.
- **Link previews**: when you add a link to a project canvas, the app fetches that page to show its title and image.
- **YouTube links** on a canvas load their thumbnail and player from YouTube (`youtube-nocookie.com`).
- **The web app** is downloaded from its host (Vercel), which keeps normal web server logs like any website.

## Uninstall

Remove **Personal VA** from **Settings → Apps** in Windows. Your workspace folder is left alone; delete it yourself if you
want your data gone. To remove the app's remembered settings and cache too, delete `%APPDATA%\PersonalVA` and
`%APPDATA%\Personal VA`.

## FAQ

**Does it work on macOS or Linux?** The desktop build is Windows-only for now. The web app works in Chrome or Edge on
any desktop OS, and the runtime runs from source on any OS with Node.js, but only Windows is tested.

**Why the SmartScreen warning?** Windows warns about apps that aren't signed with a paid certificate and that few people
have downloaded yet. The installer is built from this repo's source by GitHub Actions (see
[`.github/workflows/release.yml`](.github/workflows/release.yml)), and you can check it against `SHA256SUMS.txt`.

**Can two people share a workspace?** It's designed for one person on one machine. Several agents and windows on that
machine can safely edit it at once.

## Contributing

Bug reports and ideas are welcome in [Issues](https://github.com/huzaifa-qureshi/agentic-virtual-assistant/issues).
To work on the code, see [CONTRIBUTING.md](CONTRIBUTING.md). To report a security problem, see [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
