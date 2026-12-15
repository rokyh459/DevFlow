# Architecture

One React/Vite app serves the full tab and the side panel; the popup and the background service worker are separate
entries of the same build. All of them share one IndexedDB database (Dexie, `devflow-v3`). There is no server: the only
things DevFlow talks to are GitHub and, through the helper, AI agents on the same computer.

```
src/core/model       zod schemas (schemas.ts) are the source of truth for records, action inputs, files and tools;
                     plan.ts calculates progress, readiness and milestone states, which are never stored
src/core/actions     registry.ts: every local write goes through execute(name, input): validated, logged, undoable
                     repoActions.ts: writes to a project's GitHub repo, and the approvals in front of them
src/core/sync        the backup: files.ts (record <-> file), merge.ts (three-way, per field), engine.ts (pull, merge,
                     push as one commit), backup.ts (finding or creating the repo, one run at a time)
src/core/github      auth.ts (device flow), client.ts (REST), repo.ts (one GraphQL query per repo), automation.ts
                     (links tasks to branches and PRs, and moves them)
src/core/docs        the doc format: parser, checker, templates, flowcharts, renderer and stylesheet
src/core/agent       the MCP tools, built from the actions, and the guides they serve
src/background       service worker: backup triggers, repo checks, approvals, context menu, MCP bridge
src/app              shell, hash router, command palette, hooks, toasts
src/features/*       one folder per area
src/popup            the toolbar popup
src/ui               design tokens (tokens.css) and shared components, all shown at #/design
packages/devflow-chrome-mcp   npm package: MCP server, native-messaging helper, installer, agent skill
```

## Writes

**Local writes** are actions in the registry. `execute` runs one in a database transaction, writes an activity entry and
stores what is needed to undo it. The app, the popup, the agents and the GitHub automation all use it, so they all get
the same checks, the same history and the same undo.

**Writes to a project's repo** can't run in a transaction, because they wait for the network. Each repo action has a
`preview` that says exactly what will happen, and a `run`:

1. A person's click runs it directly (merging shows a confirmation first).
2. An agent's request becomes an approval. Nothing happens until a person allows it on the approvals page, where the
   full text of the change is shown. "For 1 hour" is remembered per project, repo and kind of change.
3. Merging, deleting and committing to the default branch ask every time. A merge is tied to the commit that was shown.

No tool can approve a request or change a grant. This covers DevFlow's tools only: an agent with its own `git`, `gh` or
browser control can go around it.

## Backup

One file per record in a private repo, found or created at sign-in. A repo of the same name that isn't a DevFlow backup
is never touched. Each run reads what changed, merges it field by field against the last common version, and pushes one
commit; if someone pushed meanwhile it starts over. When both sides changed the same field, this device's value stays
and the other waits as a conflict in Settings. Files that don't match the schema are set aside and listed, not applied.
If the repo becomes public, backup pauses.

The token, the GitHub cache, approvals and grants stay in the browser. A sign-in with a code gets a token that lasts 8
hours; `freshAuth` in `github/client.ts` renews it before it runs out, without a secret.

## GitHub automation

A branch, PR or commit that contains a task's key (`df-12-…`, `DF-12`) is linked to the task. Then: new branch → In
Progress, PR opened → In Review, PR merged → Done once no other linked PR is open, PR closed unmerged → In Progress,
issue closed as completed → Done. Each event is applied once, so a status set by hand afterwards stays. What happened
before a repo was connected is linked but moves nothing.

## Docs

An HTML doc is a fixed set of `df-*` blocks plus plain text tags. It is parsed and written out again by DevFlow, with
everything escaped, so nothing the format doesn't know reaches the page, and it is shown in a shadow root. The same check
runs for people and agents. Diagrams are a subset of Mermaid's flowcharts, drawn by `docs/diagram.ts`.

`packages/devflow-chrome-mcp/skills/devflow` is the one source of the agent guides: the installer copies it for Claude
Code and the `guide` tool serves the same text to every other agent.

## Tests

`tests/fakeGitHub.ts` plays GitHub. Unit tests plug it into `fetch`; the end-to-end tests put a local server in front of
it and use a separate build (`npm run build:e2e`, into `dist-e2e-extension/`). `e2e/mcp.spec.ts` installs the real helper
into a throwaway profile. `SHOTS=1 OUT=<folder> npx playwright test screens` renders every screen in both themes.
