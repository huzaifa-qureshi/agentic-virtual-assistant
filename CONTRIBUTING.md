# Contributing

Thanks for helping. Bug reports and ideas go in [Issues](https://github.com/huzaifa-qureshi/agentic-virtual-assistant/issues);
for anything bigger than a small fix, open an issue first so we can agree on the approach.

## Set up

You need [Node.js](https://nodejs.org) 22.12 or newer and Windows (the desktop shell and some buttons are Windows-first).

```powershell
npm install
npm run build          # web UI + dist/server.cjs + dist/mcp.cjs
npm start              # runtime + UI on http://localhost:4777
npm run desktop        # the same inside the Electron shell
```

| Script | What it does |
|---|---|
| `npm run dev:server` + `npm run dev:web` | Hot reload: the runtime on :4777 and Vite on http://localhost:5177 |
| `npm run sandbox` | The built runtime on :4788 with a throwaway config in `.sandbox/`, so your real workspace is untouched |
| `npm run test:mcp -- --sandbox --seed` | Fills the sandbox workspace with demo projects, tasks and time |
| `npm run typecheck` | TypeScript, no emit |
| `npm test` | Core and MCP smoke tests against a temporary workspace |
| `npm run dist:win` | Windows installer and portable exe in `release/` |

Add `?mode=browser` to the URL to try the browser (File System Access) mode against a local folder.

## How it fits together

```
src/core/      workspace store: plain files, a cross-process lock, task ids, daily plan logic.
               Talks to files through a Storage interface: Node (node-storage.ts) or the browser (web/src/browser)
src/server/    the local runtime: HTTP API + live updates (SSE) + serves the UI, opens VS Code/folders/terminals
src/mcp/       stdio MCP server for Claude Code / Codex (uses src/core directly, so it works with the app closed)
web/           React UI (Vite): Railway-style layout, Material 3 color, pixel-art backdrop
electron/      desktop shell: starts the runtime in-process, tray, mini timer, native folder picker, auto-update
```

The page picks its mode by itself: served by the local runtime (`localhost`) it uses the runtime's API; hosted anywhere
else it edits a folder through the browser's File System Access API.

## Rules that keep data safe

- **Every write goes through `src/core`.** It takes the lock in `.va/lock` and writes atomically (temp file + rename), so
  the app, MCP agents and hand edits never clobber each other. Don't write workspace files any other way.
- **Task ids are allocated under the lock.** `create_task` returns the existing open task when the title matches.
- **`plannedDate` and `deadline` stay separate** everywhere. "Do X on Wednesday" sets `plannedDate` only.
- **Nothing is hard-coded to one machine.** Paths come from the user's choices or the OS, never from a developer's setup.

## Security

The runtime can open programs, so it only accepts requests from this machine: it listens on `127.0.0.1`, checks the
`Host` and `Origin` headers, rejects requests browsers mark as cross-site, and requires the `x-va-client: 1` header on
every request that changes something. New `/api` routes get these checks automatically. Don't add routes that run
arbitrary commands or read arbitrary files, and pass anything that reaches a shell through the existing escaping in
`src/server/system.ts`. See [SECURITY.md](SECURITY.md) to report a problem.

## Pull requests

- Keep them small and focused, and describe how you tested the change.
- `npm run typecheck` and `npm test` must pass; CI runs both plus a full build.
- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org): `feat: …`, `fix: …`, `docs: …`, `chore: …`.
- Keep screens minimal: the goal is a calm dashboard, not an admin panel.

Releases are covered in [RELEASING.md](RELEASING.md).

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
