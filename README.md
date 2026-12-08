# DevFlow

A developer workspace in a Chrome extension: projects, tasks, a board, bugs, milestones, notes, snippets and
time tracking. Everything runs inside the extension. Data lives in the browser (IndexedDB) and is backed up
to a GitHub repo you connect, as readable JSON/Markdown files. Teams share a workspace by sharing that repo,
and **any AI agent can do anything** DevFlow can, either live in the browser or by editing the repo.

## Install

```sh
npm install
npm run build:extension
```

Then `chrome://extensions` → Developer mode → **Load unpacked** → choose `dist-extension/`.

## Back up to GitHub (and share with a team)

1. Settings → **GitHub account**: paste a fine-grained token with *Contents: Read and write* on your data repo
   (add *Issues* and *Pull requests: Read* on code repos you want to link).
2. Settings → **Backup & sync**: enter an empty private repo, e.g. `you/devflow-data`.
3. To share: add teammates as collaborators on that repo and as members in Settings → Team. They connect
   the same repo in their own DevFlow and get the same workspace.

Sync is two-way: a few seconds after each change, on a schedule, and with **Sync now**. Edits to different
fields merge; the same field changed on both sides goes to **Sync → Conflicts**. Repo files that don't
match the schema are refused and listed under **Sync → Rejected changes**.

## AI agents

- **DevFlow MCP** (recommended): run `npx devflow-chrome-mcp install` once, or `npm run mcp:install` from this
  repo. Reload DevFlow and restart your agent. Claude Code, Codex, Cursor or any MCP client then gets DevFlow's
  tools (`overview`, `query`, `task_create`, `undo`, …), the way Claude in Chrome gets browser tools. It uses
  Chrome native messaging, so there's no remote debugging and no open port. Settings → AI agents shows the
  status. See [packages/devflow-chrome-mcp](packages/devflow-chrome-mcp/README.md).
- **In the browser** (Chrome DevTools MCP, Playwright MCP, Claude in Chrome…): open the extension page and run
  `await devflow.help()`. It lists every action with a JSON Schema; `devflow.call("task.create", {...})`,
  `devflow.query({...})`, `devflow.sync()`. Browsers with WebMCP (`navigator.modelContext`) also get every
  action as a native tool.
- **Through the repo**: the repo's generated `AGENTS.md` explains the file layout and rules; agents edit files
  and commit, and DevFlow validates and pulls the change.

Every agent action is logged under **Activity → Agents** with Undo. Settings → AI agents can require your
approval before an agent deletes anything.

## Develop

```sh
npm run dev            # the app in a normal tab (sync needs the extension)
npm run typecheck
npm test               # unit tests: model, actions, undo, migration, sync engine against a fake GitHub
npm run test:e2e       # builds, loads the extension in Chromium, drives UI + agent API + MCP
npm run test:mcp       # the MCP helper's own tests (framing, server ⇄ helper ⇄ extension)
SHOTS=1 OUT=/tmp/shots npx playwright test   # screenshots of every screen, light/dark, wide/narrow
```

See [ARCHITECTURE.md](./ARCHITECTURE.md) for how it fits together, and [USER_GUIDE.md](./USER_GUIDE.md).
