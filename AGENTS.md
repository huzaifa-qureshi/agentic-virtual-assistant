# Notes for coding agents working on this repo

Personal VA is a local-first work dashboard: a Node runtime (`src/server`), a React UI (`web/`), a stdio MCP server
(`src/mcp`), an Electron shell (`electron/`), and a shared workspace store (`src/core`). Read
[CONTRIBUTING.md](CONTRIBUTING.md) for the layout and the rules; the essentials are below.

## Commands

- `npm run typecheck`: run after every change.
- `npm test`: core and MCP smoke tests against a temporary workspace (needs `npm run build:node` first for the MCP one).
- `npm run build`: web UI plus `dist/server.cjs` and `dist/mcp.cjs`.
- `npm run sandbox`: runtime on :4788 with a throwaway config; never point experiments at the user's real workspace.

## Rules

- All workspace reads and writes go through `src/core` (lock + atomic writes). Never write workspace files directly.
- `plannedDate` (the day work is planned) and `deadline` (hard due date) are separate; don't merge them.
- Nothing may be hard-coded to one machine: no absolute paths, user names or folders.
- The runtime only serves this machine. Keep the checks in `src/server/app.ts` (Host, Origin, `Sec-Fetch-Site`,
  `x-va-client` header) in front of every `/api` route, and never add a route that runs arbitrary commands or reads
  arbitrary paths. Anything passed to a shell goes through the escaping in `src/server/system.ts`.
- The GitHub repo URL comes only from `package.json` `repository`.
- UI: keep screens minimal (Railway-style layout, Material 3 tonal colors). Prefer fewer, clearer controls.
- Commit messages use Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`).
