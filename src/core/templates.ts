export const README_MD = `# Personal VA workspace

This folder is the single source of truth for Personal VA. Everything is plain
files, so you can back it up, sync it, or put it under git.

\`\`\`
.va/                     app metadata (workspace.json, settings.json, trash/, lock)
projects/<project-id>/
  project.md             project metadata (YAML frontmatter) + notes (Markdown body)
  tasks/<KEY-N>.md       one file per task: frontmatter fields + description body
  docs/*.md              project documentation, specs and notes
  board/board.json       the project board: notes, links, images, files, sections, pinned by the user
  board/BOARD.md         the board as readable Markdown (regenerated on every change; read this one)
  board/assets/          files pasted or dropped on the board (inspiration images, videos, PDFs…)
time/
  YYYY-MM.jsonl          time entries, one JSON object per line
  active.json            the running timer, if any
\`\`\`

See AGENTS.md for how coding agents should read and change this data.
`;

export const AGENTS_MD = `# Instructions for coding agents

This is a Personal VA workspace: projects, tasks, docs and time tracking stored as files.

## Prefer the MCP server for changes

If the \`personal-va\` MCP server is available, use its tools (\`find_project\`,
\`create_task\`, \`update_task\`, \`get_daily_plan\`, \`write_doc\`, ...) to change
tasks, projects and time. The tools take the workspace lock, allocate task ids
and avoid duplicate tasks, so several agents can work at the same time.

## Reading files directly is fine

- Projects: \`projects/<id>/project.md\` (frontmatter: name, key, summary, codebasePath, links).
- Tasks: \`projects/<id>/tasks/<KEY-N>.md\`. Frontmatter fields:
  - \`status\`: backlog | todo | in_progress | done
  - \`priority\`: none | low | medium | high | urgent
  - \`plannedDate\`: the day the work is planned for (YYYY-MM-DD). This is NOT a deadline.
  - \`deadline\`: the hard due date (YYYY-MM-DD), only when one was given.
- Docs: \`projects/<id>/docs/*.md\`.
- Board: \`projects/<id>/board/BOARD.md\` lists what the user pinned (inspiration, specs, links) with file paths
  under \`board/assets/\`. Treat it as context and reference material for the project. Use the MCP tools
  \`get_board\` / \`add_to_board\` rather than editing board.json by hand.

## If you must edit files by hand

Keep the frontmatter valid YAML, never reuse a task id, and do not create a
second file for a task that already exists. The app picks up changes instantly.
`;
