# AGENTS.md

## Skills

Claude Code loads them from `.claude/skills/`, Codex from `.agents/skills/`; each `SKILL.md` there is a
pointer into `docs/ai/skills/`. **When a task matches a row, load the skill before starting.**

| Skill | Use when |
|---|---|
| [`ui-design`](docs/ai/skills/ui-design/SKILL.md) | Use when planning, designing or building any page, screen or component, when a UI looks messy, boring, generic or "AI-made", or when asked to improve or review a design, before writing the UI's code. |

## Where code goes

`packages/`, lowest layer first. Import another package as `@devflow/<name>/<path>`; inside a package, relative.

| Package | What it is | May import |
|---|---|---|
| `core` | records, actions, sync, GitHub, Google, agent tools: no screens | nothing of ours |
| `ui` | design tokens and shared components | `core` |
| `backend` | where everything is kept | `core` |
| `kit` | what screens share: layout, forms, editor, files, routing | `core`, `ui`, `backend` |
| `modules` | what can be turned off, a folder for each | the four above |
| `worker` | the background worker | `core`, `backend`, `modules` |
| `app` | the shell, the pages that are always there, sign-in | all but `worker` |

- `apps/<platform>/` has only what one platform needs. `site/` is the download page, on its own.
- **A module:** `packages/modules/src/<id>/`, then a line in `packages/core/src/modules/catalog.ts` and in the lists in `packages/modules/src/system/`.
- **A package:** also in `scripts/lib/packages.mjs`, `paths` in `tsconfig.json` and `workspaces` in `package.json`.
- Unit tests go in the package's `test/`, browser tests in `tests/e2e/specs/`. Nothing new in the root. Builds go to `build/`.

## Commands

```sh
npm run check:boundaries && npm run check:code && npm run typecheck && npm test    # after every change; one package: npx vitest run packages/core
npm run test:mcp && npm run test:map                         # the helper, the code map
npm run check:server                                         # all three apps build with a server behind them
npm run test:e2e                                             # builds, then the browser tests
npm run dev                                                  # hot reload, as a second extension in build/extension-dev/
npm run build:extension -- patch                             # raises the version in three files: patch, minor or major
```

Browser tests use port 4599, so two runs at once each need a network of their own (three at most on 12 cores):
`unshare -Un --map-current-user --keep-caps sh -c 'ip link set lo up && exec npx playwright test --shard=1/3 --output=/tmp/results-1'`

## Commits

One feature or fix is one commit.

- **All of it, and only it:** the code, its tests and its styles are in the same commit. Clean-ups, moved files, and version numbers go in
  commits of their own. Changed two things? Make two commits.
- **A later fix** to a feature is its own commit too, and its message names the feature.
- **Message:** `[add]`, `[fix]` or `[update]`, then what a person using the app notices. No `Co-Authored-By` line.

## Code rules

- **Files:** aim for under 200 lines, never over 300; tests and styles too. Split by what each part is for, never into `utils2`.
- **Where a part goes:** a folder named after the file it came from (`board.ts`, `sandbox/Inputs.tsx`), or beside it. One main component
  or job in a file, and the file is named after it.
- **No copies:** look in `ui`, `kit` and `core` first. Used twice, it moves down a layer. Delete what nothing uses.
- **Types:** no `any`; use the schemas in `core/src/model/schemas`. Check what comes from outside (GitHub, Google, files, agents) once,
  where it comes in.
- **Lines** under 200 characters, one statement each. A comment says why, not what.
- **Data:** read once and look up in a map, never a query in a loop. Lists that can grow have a limit or pages.
- **Text on screen:** as little as possible. A label, a value and a button say it. No sentence that repeats or explains them, no footnotes
  ("This computer only"), no directions to another page. A hint is only for what would surprise a person or lose them something, in a
  few words ("Except deleted files and conflicts"). This goes before what the `ui-design` skill says about lines of explanation.
- **Errors** say what happened and what to do. Never swallow one, and never log tokens, passwords or what a person wrote.
- **Tests:** every change in behaviour has one, in a file for its topic. Changing structure changes no behaviour.

`check:code` fails on long files, on any `any`, and when long lines grow past `scripts/checks/code-budget.json`. That only goes down
(`npm run check:code -- --lower`). `packages/code-map` is a copy of another repo and is left as it is there.

## Rules that no single file shows

- Every change to local data goes through `execute()` (`packages/core/src/actions/registry.ts`). What writes outside it has to use
  `logActivity` or the journal, or a server never hears of it.
- What agents change on GitHub or in Google waits for a person's approval. Never give agents a tool that approves.
- A module that is off is hidden, never deleted. Screens read with `useRecords` or `liveOf`; actions, backup and Trash read the
  tables, or turning something off would lose data.
- The service worker can't load code later and has no `DOMParser`.
- Another backend: change `packages/backend/src/index.ts` and `packages/app/src/backend/index.ts` together.
- Connections, passwords and tokens never go in the backup. The journal never goes to agents.
- What is in Passwords goes there only sealed by `core/src/secrets`, and never to agents, not even that it exists. Its screens are `data-private`.
  The one exception: a project's credentials, only what the person allowed (read, add, change, delete) in its Deployments tab, and only while Passwords is open.
- After changing a record's schema: `npm run contract`.
- A database that was opened by a newer version can't go back. Repair with a new version in `packages/core/src/database/db.ts`.

## Docs

Reasons belong in a comment beside the code, not in a page. `docs/` has only what the code can't say: building for
[Android](docs/android.md). What a person can do with DevFlow is in the [user guide](USER_GUIDE.md).
