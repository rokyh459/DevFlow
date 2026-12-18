# Architecture

One React/Vite app serves the full tab and the side panel; the popup and the background service worker are separate
entries of the same build. All of them share one IndexedDB database (Dexie, `devflow-v3`). There is no server: the only
things DevFlow talks to are GitHub and, through the helper, AI agents on the same computer.

```
src/core/model       zod schemas (schemas.ts) are the source of truth for records, action inputs, files and tools;
                     plan.ts calculates progress, readiness and milestone states, and stats.ts the dashboard's numbers on
                     Home; none of them are stored
src/core/actions     registry.ts: every local write goes through execute(name, input): validated, logged, undoable
                     repoActions.ts: writes to a project's GitHub repo, and the approvals in front of them
src/core/sync        the backup: files.ts (record <-> file), merge.ts (three-way, per field), engine.ts (pull, merge,
                     push as one commit), backup.ts (finding or creating the repo, one run at a time)
src/core/github      auth.ts (device flow), client.ts (REST), repo.ts (one GraphQL query per repo), details.ts (what only the
                     GitHub tab shows, read when it is open), safety.ts (alerts, discussions, who has access, branch rules,
                     Actions variables, visitors), work.ts (notifications, work in every repo, search, project boards),
                     automation.ts
                     (links tasks to branches and PRs, and moves them); contributions.ts (all the person did, year by
                     year), history.ts (a repo's commits by day) and feed.ts (what happened in the connected repos) feed the charts
src/core/docs        the doc format: parser, checker, templates and their examples, flowcharts, renderer and stylesheet
src/core/agent       the MCP tools, built from the actions, and the guides they serve
src/background       service worker: backup triggers, repo checks, approvals, context menu, MCP bridge
src/app              shell, hash router, command palette, hooks, toasts
src/features/*       one folder per area
src/popup            the toolbar popup
src/ui               design tokens (tokens.css) and shared components, all shown at #/design
packages/devflow-chrome-mcp   npm package: MCP server, native-messaging helper, installer, agent skill
```

### Windows

Forms and details open in windows (`src/ui/Windows.tsx`), not over the page: several at once, dragged, resized from any edge, put at
the side, or minimized into the dock with what was typed in them. They live above the pages, so they stay while you go elsewhere.
`openWindow(close => <X onClose={close} />)` opens one, and X renders a `WindowForm` (a form) or a `WindowPanel` (details).
`openForm` (`src/app/FormDialog.tsx`) does this for a list of fields, and `confirmAction` for a yes or no. Only the command palette is still a `Modal`.

A task, milestone, issue, pull request, event, mail or note has an address (`?task=…`). `src/app/DetailWindows.tsx` keeps the address and
the windows in step: the address opens them, and closing or minimizing one takes it out.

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

`google.json` holds the ids of what DevFlow made in Google (its calendar and Drive folders), per Google account under a
hash of the address, so every computer uses the same ones (`src/core/google/ids.ts`). When two computers made the same
thing, the one backed up first wins.

The token, the GitHub cache, approvals and grants stay in the browser. A sign-in with a code gets a token that lasts 8
hours; `freshAuth` in `github/client.ts` renews it before it runs out, without a secret.

## GitHub automation

A branch, PR or commit that contains a task's key (`df-12-…`, `DF-12`) is linked to the task. Then: new branch → In
Progress, PR opened → In Review, PR merged → Done once no other linked PR is open, PR closed unmerged → In Progress,
issue closed as completed → Done. Each event is applied once, so a status set by hand afterwards stays. What happened
before a repo was connected is linked but moves nothing.

## Google services

`src/core/google/`. Drive, Docs (with Sheets and Slides), Calendar, Gmail, Photos, Contacts and Forms, connected one by one or all in one sign-in, in Settings →
Connections, so Google is asked only for that service's permission (`config.ts`). Sign-in is
`chrome.identity.launchWebAuthFlow` with a token that lasts an hour and is renewed silently from any part of the
extension (`auth.ts`); the token lives in session storage only. Drive, Docs and Sheets use `drive.file`: DevFlow sees
only the files it made, until the person chooses "Whole Drive", which asks for `drive`. Gmail uses `gmail.modify`. The
account keeps which scopes were allowed, so a service that needs a new one asks for it and the others keep working.
Photos come only from Google's picker, since apps can no longer browse a library; adding to Google Photos is a permission of its own (`PHOTOS_ADD`), asked for on first use. A photo added that way stays in Google Photos (`store: 'photos'`) and the backup only describes it.

Each connected service has a page (`src/features/google/`, `#/google/<service>`) that lists what Google has, read live
and never stored: `useGooglePages` and `useGoogleData` (`src/app/google.ts`) keep answers in memory only, and read again
when an agent's change went through. What the person does there runs the same actions agents ask for, without the gate.
Mail is other people's HTML: `mailHtml.ts` sanitises it to plain structure and loads no remote pictures; "Show as it was
sent" opens it in the sandboxed page frame.

Agents read through tools (`calendar_events`, `gmail_search`, `drive_read` …) and change things through
one `_write` tool per kind (`sheets_write`, `gmail_write` …; `google_write` is the older name for all of them and isn't listed), which go through the same gate as `repo_write` (`actions.ts` adds itself to it as a gate source).
Sending mail, deleting and inviting guests always ask. Contacts and Forms are read only (`readOnly` in `config.ts`) and
have no page: `PeopleInput` suggests contacts in mail and events, and agents use `contacts_search` and `form_read`.
Slides use the Docs service's permission.

Whatever a tool answers stays in an agent's context and is sent again with every step, so answers are kept small: JSON
without whitespace, long texts in parts (`offset`), no echo of long texts the agent just sent, and `sheets_read` with
`find` gives only the rows that matter with the headings (`src/core/agent/sheet.ts`). Writes say what is saved, so
nothing has to be read back. Tool schemas leave out what says nothing to an agent; input is still checked in full.

The list of tools is the part every session pays for. A write tool gets one line per action (`signature` in
`agent/tools.ts`) instead of a JSON schema each, and wrong input is answered with the line of that action. A test keeps
the whole list under 78,000 characters. New GitHub actions are added with `define` (`actions/github/kit.ts`, or
`actions/account.ts` for what belongs to no project), and are then in the app, in the tool and behind the approval at once.

Google's Sheets API refuses Excel files, so `src/core/docs/office.ts` reads and changes the .xlsx itself. Agents' tools
run in the service worker, which has no DOMParser: the XML is handled as text, and only the cells a change names are
rewritten, so looks, dropdowns and charts stay. `excelWrite` sends the file back whole: it checks that nobody saved since
it was read, and starts over when somebody did. A change made in the moment of the upload itself can still be lost, which
is why `excel.write` always asks. Word and PowerPoint files are only read.

Per service a person can limit agents to reading, or to nothing.

Attached files are kept in the GitHub backup or, when chosen, in `DevFlow/<project>` in Google Drive (`files.ts`).
A Drive file is only described in the backup; each computer fetches its contents from Drive when it is opened.

### DevFlow's own work in Google

Which projects, tasks and notes a conversation or event belongs to is kept in DevFlow, as `google` on the project, task
or note (the id and title of the conversation, event or file): that works for read-only calendars and lets one item be
in several projects. An event or a conversation shows all of them (`InDevflow`). Mail put in a project also gets the
Gmail label `DevFlow/<project>` (renamed with the project by the background worker), as a courtesy that may fail.
Marks that only DevFlow reads stay in Google: time planned for a task is an event marked `devflowTask`, and a Sheet
export or a Doc copied from DevFlow carries `appProperties` so a second export finds the same file. A Drive file put among a project's docs is a file doc with `linked: true`: the backup and
this computer keep its name only, and `LinkedFile` reads it from Drive each time.

Due dates can also go into a calendar of DevFlow's own ("DevFlow", made with `calendar.app.created`, asked for only
when the person turns it on). `deadlines.ts` keeps it in step from the background worker, a few seconds after a task or
milestone changes and every few minutes: each event carries `devflowItem` and the date last synced, so a date moved in
Google comes back into DevFlow, and when both moved the newer change wins (`planDeadlines`, pure and tested). All
computers share that calendar: each backs up first, so it has the others' changes, and leaves events for records it
doesn't know. The calendar and the Drive folders are looked up in Google before a new one is ever made.

The Calendar page always shows DevFlow's dates as a layer of its own read from this computer, and tasks can be
dragged onto the week to plan time. ⌘K searches the connected services after DevFlow's own records, and Home shows
the rest of the day.

## Docs

Docs are Markdown, shown in one reader (`docs/reader.css`, ported from the loadbearing templates' Fumadocs-style
reader): title, description, the text, "On this page", previous and next. `docs/markdown.ts` adds GitHub alerts,
`:::steps`, `::::tabs`, `:::accordion`, `::::cards`, titled code, Mermaid flowcharts (drawn by `docs/diagram.ts`) and the
live `::roadmap` and `::tasks` blocks; raw HTML is shown as text and the result is sanitised. The app shows it in a shadow
root, and exports carry the same stylesheet, fonts and script. A web-page doc (`format: "page"`) is the author's own HTML,
run in the sandbox page; `<meta name="devflow-kit">` gives it the same reader look (`docs/pageKit.ts`).

`packages/devflow-chrome-mcp/skills/devflow` is the one source of the agent guides: the installer copies it for Claude
Code and the `guide` tool serves the same text to every other agent.

An agent uploads a file from its computer (`drive.upload`, `photos.add`, `doc_attach`) by naming a `localPath`: the
MCP server reads it (`localFiles.js`, up to 50 MB) and fills in `data`, `name` and `mime`, and the path stays in the
input so the approval shows where the file came from. Chrome refuses messages over 1 MB from the helper, so the helper
sends a bigger request as base64 parts (`toParts` in `framing.js`) that `background/mcpBridge.ts` joins. Once an
approval has run, the file's contents are dropped from it.

## Hot reload

`npm run dev` (`scripts/dev-extension.mjs`) makes a second extension, "DevFlow (dev)", in `dist-dev-extension/`.
Its pages load from a Vite server on this computer, so edits show up in place. The service worker is rebuilt on change and
reloads the extension when it really differs, then opens its tabs again. It has its own database and sign-in, but the same
backup repo if you sign in with the same account.

## Extension IDs

Chrome ties an extension's data, its Google sign-in address and the agent helper's permission to its ID. The build adds a
public key to the manifest (`scripts/extension-keys.mjs`), so the ID is the same on every computer: one key for DevFlow, one
for DevFlow (dev). Each ID's `https://<id>.chromiumapp.org/` is a redirect URI on the Google OAuth client.

## Tests

`tests/fakeGitHub.ts` plays GitHub. Unit tests plug it into `fetch`; the end-to-end tests put a local server in front of
it and use a separate build (`npm run build:e2e`, into `dist-e2e-extension/`). `e2e/mcp.spec.ts` installs the real helper
into a throwaway profile. `SHOTS=1 OUT=<folder> npx playwright test screens` renders every screen in both themes.
