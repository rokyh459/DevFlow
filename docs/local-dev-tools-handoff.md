# Handoff: local development tools

As of 23 December 2026, version 0.56.0, branch `local-dev-tools`: **all ten steps of the plan are built. The full browser suite has not finished on the final code, and two of its tests fail.** Not merged into `main`.

## What was asked

Everything on the list of ideas except running an agent from a task. A project must work from its folder alone, without a GitHub repo.

## What is there

| Step | Where | Main code |
|---|---|---|
| Built extension out of git | `npm run build:extension` makes it | `.gitignore` |
| CI | GitHub Actions | `.github/workflows/tests.yml`, `extension.yml` |
| Project folder: changes, editor, branches, worktrees | Project → Folder | `src/features/local/`, `packages/devflow-chrome-mcp/src/local/` |
| Services: scripts and Compose containers, with logs | Project → Folder → Services | `runs.js`, `runner.js`, `Services.tsx` |
| API requests | API page, and Project → Data | `src/core/api/`, `src/features/api/`, `http.js` |
| Report a bug | Right-click a web page | `src/background/bug.ts`, `src/core/bug/`, `src/features/bug/`, `public/record-*.js` |
| `.env` check | Project → Folder → .env | `env.js`, `Env.tsx` |
| Failed job to task | GitHub → Actions → a failed run | `src/core/github/ciTask.ts` |
| Weekly review | Bottom of Home, or C then Shift+E | `src/core/model/review.ts`, `WeekReview.tsx` |
| Time taken | Bottom of Home, and on a task | `src/core/model/cycle.ts`, `startedAt` in the registry |

How each works is in `ARCHITECTURE.md`, and how to use it in `USER_GUIDE.md`.

Bugs fixed on the way:

- Open windows whose code loads late were lost on a reload (in 0.55.0).
- The contributions chart had no tooltip: `SideScroll` dropped the pointer events.
- The "Open tasks" ring on Home left its card once Routine's CSS had loaded. Both used `.ring`; Home's is now `.status-ring`.

## Checked

- Typecheck is clean. 708 unit tests and 58 helper tests pass.
- The browser tests for the folder, services, API, bug report, `.env` and failed jobs passed when run by themselves.
- The last full browser run was still going when this was written: 76 of 172 passed, 2 failed.

## Open

1. **`e2e/skeleton.spec.ts:15`** fails on `overview-narrow-again`: the contributions card is 22 px taller or shorter than its skeleton at phone width. It did not fail in the earlier full run. Cause not looked into.
2. **`e2e/erd.spec.ts:327`** fails at line 346: two diagrams where one is expected after undo. It failed in an earlier full run too, then passed when rerun. Cause unknown.
3. **`e2e/review.spec.ts`** had a wrong check, fixed since. No pass seen yet, and nobody has looked at the finished review doc on screen.
4. **The rest of the full run.** Nothing is known about the tests after those 78.

Never tried for real:

- A bug report from a real right-click. Tests can't open Chrome's menu, so the picture and Chrome's question for site access were not seen working.
- Compose containers: only the parsing is tested, not a running project.
- The GitHub Actions workflows: they first run once this branch is pushed.
- The desktop app with these changes.

The helper's version is still 0.8.0. A helper that is already installed updates itself from the extension. A new install with `npx` gets what is on npm, so publish the helper before releasing.

## Running the browser tests

`npm run build:e2e`, then `npx playwright test`. The fake GitHub uses port 4599, so two runs at once need a network of their own:

```sh
unshare -Un --map-current-user --keep-caps sh -c \
  'ip link set lo up && exec npx playwright test --fully-parallel --shard=1/3 --output=/tmp/results-1'
```

Three shards suit a computer with 12 cores. With four and other work running, tests failed by timeout.

About 800 old test profiles (`/tmp/devflow-e2e-*`) are left from before the tests cleaned up after themselves. They take several GB of memory, as `/tmp` is in memory here. They were not deleted.
