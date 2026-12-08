# Development log

## v0.2 (current)
- Rebuilt in TypeScript around one action registry: every write (UI, palette, popup, agents, repo imports) is
  validated, permission-checked, logged in Activity and undoable.
- New database `devflow-v2` with ULID ids; v0.1 data is migrated once on first open.
- Two-way GitHub sync to readable files: field-level merge, conflict inbox, rejected changes, role checks on repo
  edits with admin accept.
- Agent access through `window.devflow`, WebMCP (when the browser supports it) and the data repo's `AGENTS.md`.
- DevFlow MCP: the `devflow-chrome-mcp` package (MCP server, native-messaging helper, one-command installer)
  and the Settings → AI agents connect panel.
- Teams: members and roles, assignees, comments and @mentions, notifications (in app and desktop).
- Redesigned UI: Today, Inbox, My work, Projects (Tasks, Board, Bugs, Milestones, Docs, Repo), Roadmap, Notes with
  Markdown preview, Snippets, Time with focus sessions, Reports, Notifications, Activity, Sync, Trash, Settings.
- JSON export and import (v2 exports and v0.1 backups).

## Not yet verified
- The MCP installer on macOS and Windows (registry). It is tested on Linux only.
- `devflow-chrome-mcp` is not published to npm yet; `npx devflow-chrome-mcp` works once it is.
- WebMCP registration in a browser that ships `navigator.modelContext`.

## Testing
- `npm test`: model, actions, undo, roles, migration, import, notifications, sync engine.
- `npm run test:e2e`: loads the built extension in Chromium and drives the UI and agent API. `e2e/mcp.spec.ts`
  installs the helper into a throwaway profile and creates and undoes a task through a real MCP server.
- `npm run test:mcp`: the package's own tests (framing, and server ⇄ helper ⇄ a fake extension, two agents).
- `SHOTS=1 OUT=<dir> npx playwright test`: screenshots of every screen for design review.
