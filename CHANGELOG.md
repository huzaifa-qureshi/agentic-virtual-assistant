# Changelog

Notable changes to Personal VA. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and
versions follow [Semantic Versioning](https://semver.org).

## Unreleased

## 0.4.0 - 2026-12-15

First open-source release.

### Added
- MIT license, contributor guide, security policy and issue templates.
- Windows installers are built and uploaded by GitHub Actions, with a `SHA256SUMS.txt` to check downloads.

### Changed
- New releases start as drafts, so nothing reaches installed apps until it's published.
- The GitHub repo is named in one place (`package.json` `repository`), so a fork's builds update from the fork.

### Security
- The local runtime only answers the app's own pages: every API request needs the app's header (except the live-update
  stream and board images), requests other sites start are refused, upper-case `/API/` paths no longer skip the checks,
  and other sites can't embed the app in a frame.
- Project ids, task ids and board file paths can no longer point outside the workspace (from the app, an MCP agent, or
  a hand-edited file).
- Files on a project board are served so they can't run script, and anything but images and video downloads instead
  of opening in the browser.
- Opening a board file or project link opens documents and media in their app; anything else (such as `.exe`, `.bat`,
  `.lnk`) is only shown in Explorer, never run.
- Windows Terminal is started in the project folder without putting the path on its command line, and git runs with
  repo-configured helper programs switched off.
- Updated dependencies with known vulnerabilities, including `zod` 4 in the MCP server.

## 0.3.2 - 2026-12-10

### Added
- Timer controls in the tray, and a pop-out mini timer that stays on top.
- Click a day in the timesheet to add time on it.
- Log overnight shifts and see total hours.
- Work inside a project from the top bar.
- Screens on the project canvas.

### Changed
- A simpler, wider task panel.

## 0.3.1 - 2026-11-30

### Fixed
- "New space" is a clear button in the space menu.

## 0.3.0 - 2026-11-27

### Added
- Project board (canvas), spaces, multiple codebases per project, and timer reports.
- Automatic updates for the installed desktop app.
- Web app mode using the browser's File System Access API.
- Modern Windows folder picker.

## 0.1.0 - 2026-11-27

### Added
- Projects, tasks, Kanban, Today, timer and project docs in a local workspace folder.
- MCP server for Claude Code and Codex.
- Windows desktop app and installable PWA.
