# CoreEx: portfolio screenshots

**CoreEx** is a personal knowledge base with a job-search tracker built in. Users write Markdown Notes, upload images and PDFs, organise everything with Folders and Tags, connect it with `[[Links]]`, and find it again by words or by meaning. AI agents such as Claude Code can work with it too, through a built-in MCP server.

- **Live:** https://core-ex.vercel.app (invite-only)
- **Source:** https://github.com/the-KW22/CoreEx
- **Stack:** Next.js 16, React 19, TypeScript, Tailwind CSS 4, shadcn/ui · Java 21, Spring Boot 4, Spring Security, Spring AI MCP, Flyway · Postgres on Supabase (row level security, pg_trgm, vector embeddings), Supabase Storage and Auth · JUnit + Testcontainers, Vitest, Playwright · GitHub Actions, Vercel, Render
- **Built as:** a learning project in how production software is made end to end: a typed REST API, a separate frontend, per-user data isolation, migrations, CI, staged releases and an operated deployment.

All screenshots are PNGs at 2× (Retina) resolution in dark mode. Most are 2880×1800, a 1440×900 viewport. They use demo data, not real user content.

## Screenshots

| File | Feature | Description |
|---|---|---|
| `01-marketing-home.png` | Marketing page | The public landing page: "Everything you know, connected." A scroll-driven story of the product with a Request access call to action. |
| `02-sign-in.png` | Sign in | Invite-only sign-in through Supabase Auth. New users can only create an account with an invited email. |
| `03-home-dashboard.png` | Home | The signed-in dashboard: quick actions (New Note, Upload, Import Markdown), item, Tag and storage-quota totals, a "Jump back in" row, recently edited Items and colour-coded Tags. |
| `04-items-library.png` | Knowledge Base | All Items in a grid, with Folders on top and filters for Notes, Assets and Applications. Each card previews the Note's text. |
| `05-note-editor.png` | Note editor | The live-preview Markdown editor with autosave, Tags and a formatting toolbar. `[[Links]]` to other Notes render inline. The side panel shows Backlinks, a mini Connections graph and outgoing links. |
| `06-graph-view.png` | Graph | An interactive force-directed graph of every Note, Asset and Application and the Links between them, with a Folder filter, Links/Tree modes and zoom controls. |
| `07-search.png` | Full-text search | Postgres full-text search with `or`, phrases and exclusions, filters by type, Folder and Tag, and highlighted snippets. Notes are also matched by meaning through vector embeddings. |
| `08-command-palette.png` | Quick find (Ctrl+K) | A typo-tolerant command palette (pg_trgm) that opens any Item, shows it in the Graph or runs a full search, all from the keyboard. |
| `09-tags.png` | Tags | Manage Tags: rename, recolour, delete, and see how many Items use each. |
| `10-applications-board.png` | Career: board | Job Applications on a Kanban board by stage: Saved, Applied, Screening, Interview, Offer, Closed. Each card shows what needs you next. |
| `11-applications-calendar.png` | Career: calendar | A month calendar of interviews and deadlines across all Applications. |
| `12-applications-list.png` | Career: list | Applications grouped by stage with bulk selection, "Needs you" hints and last-updated times. |
| `13-resume-editor.png` | Resume builder | A structured Resume editor (contact, summary, experience, education, skills) with a live page preview and download as PDF, Word or Markdown. It also has Design, Check (ATS-style checks) and History (versions) tabs. |
| `14-access-tokens-mcp.png` | Access tokens | Revocable, expiring Access tokens that let an AI agent (Claude Code, Codex) use the knowledge base as the user through MCP. |
| `15-mcp-docs.png` | MCP server docs | In-app docs for the built-in MCP server: what an agent can do (read, write, organise, never delete for good) and example prompts. |

## Suggested picks

- **Hero image:** `05-note-editor.png` or `06-graph-view.png`
- **Short gallery (4):** `05-note-editor`, `06-graph-view`, `10-applications-board`, `13-resume-editor`
- **Engineering story:** `07-search` (full-text and semantic search), `14-access-tokens-mcp` (AI agent integration), plus the architecture notes below.

## Engineering highlights (for the case-study text)

- Every read and write is scoped to the signed-in user, and another user's data returns 404, not 403. Postgres row level security is on for every table as defence in depth.
- Admins can't read user content: admin screens show account facts and totals only.
- One API, one contract: the frontend calls the REST API only through a client generated from the OpenAPI spec, and CI fails if the spec or the client drifts from the code.
- The MCP server runs inside the API and uses the same services as REST, so a rule is written once. Access tokens are stored hashed and rate-limited.
- AI costs are bounded with a daily budget per user, and Career AI works only from evidence the user wrote.
- Tested with real-Postgres API tests (Testcontainers), Vitest, and Playwright end-to-end tests. Released through semantic-versioned PRs from `staging` to `main`.
