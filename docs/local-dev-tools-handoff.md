# Handoff: local development tools

As of 23 December 2026, version 0.56.0, branch `local-dev-tools`: **all ten steps of the plan are built. In the full browser suite 5 of 172 tests failed, and none of the five has passed since.** Not merged into `main`.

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
- Full browser run on the final code: 162 passed, 5 failed, 5 skipped. The tests of all the new features passed.

## Open

The five that failed. A rerun was stopped before any of them finished.

1. **`e2e/home.spec.ts:4`** opened the wrong one of DevFlow's local databases. The test was changed after the run; not run since.
2. **`e2e/shortcuts-all.spec.ts:54`** expected a window for "New API request", which opens a page. The test was changed after the run; not run since.
3. **`e2e/skeleton.spec.ts:15`** fails on `overview-narrow-again`: the contributions card and its skeleton differ by 22 px at phone width. Cause not looked into.
4. **`e2e/erd.spec.ts:327`** fails at line 346: two diagrams where one is expected after undo. It failed in an earlier full run too, then passed when rerun. Cause unknown.
5. **`e2e/downloads.spec.ts:133`** waited 10 seconds for a download that didn't come. It failed the same way in an earlier run on a busy computer. Cause unknown.

Never tried for real:

- A bug report from a real right-click. Tests can't open Chrome's menu, so the picture and Chrome's question for site access were not seen working.
- Compose containers: only the parsing is tested, not a running project.
- The browser tests on GitHub Actions: they run on a pull request to `main`. The first run of the other tests failed because the helper's test command named a folder; it now names the files (`packages/devflow-chrome-mcp/package.json`).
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
