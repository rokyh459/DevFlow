# Architecture

One React/Vite app serves the full tab, the side panel and the toolbar popup (`src/app/mount.tsx`; the popup is the same
app at 800×600 with its own header over the stage, `src/app/PopupFrame.tsx`, and hands file pickers and
sign-in windows to a tab, `src/app/surface.ts`). `popup.html` is only a frame holding the app (`popup-app.html`): Chrome
sizes a popup to its page and, whenever that page needs layout, measures it at its narrowest width and sets it back,
which with the app as the page relaid out all of it twice on every scrolled frame. The background service worker is a separate entry of the same build. All of them share one IndexedDB database (Dexie, `devflow-v3`). There is no server: the only
things DevFlow talks to are GitHub and, through the helper, AI agents and database servers on the same computer.

```
src/core/model       zod schemas (schemas.ts) are the source of truth for records, action inputs, files and tools;
                     plan.ts calculates progress, readiness and milestone states, and stats.ts the dashboard's numbers on
                     Home; none of them are stored
src/core/actions     registry.ts: every local write goes through execute(name, input): validated, logged, undoable
                     repoActions.ts: writes to a project's GitHub repo, and the approvals in front of them
src/core/sync        the backup: files.ts (record <-> file), merge.ts (three-way, per field), engine.ts (pull, merge,
                     push as one commit), message.ts (what that commit says), backup.ts (finding or creating the repo, one run at a time)
src/core/github      auth.ts (device flow), client.ts (REST), repo.ts (one GraphQL query per repo), details.ts (what only the
                     GitHub tab shows, read when it is open), safety.ts (alerts, discussions, who has access, branch rules,
                     Actions variables, visitors), work.ts (notifications, work in every repo, search, project boards),
                     automation.ts
                     (links tasks to branches and PRs, and moves them); contributions.ts (all the person did, year by
                     year), history.ts (a repo's commits by day) and feed.ts (what happened in the connected repos) feed the charts
src/core/docs        the doc format: parser, checker, templates and their examples, flowcharts, renderer and stylesheet
src/core/agent       the MCP tools, built from the actions, and the guides they serve
src/core/notify      notifications: the kinds, the settings, the gate, and a source per thing that can notify
src/background       service worker: backup triggers, repo checks, approvals, notifications, context menu, MCP bridge
src/app              shell, hash router, hooks, toasts
src/features/*       one folder per area
src/popup            the toolbar popup's entry and frame styles (the pages are the app's)
src/ui               design tokens (tokens.css) and shared components, all shown at #/design
packages/devflow-chrome-mcp   npm package: MCP server, native-messaging helper, installer, agent skill
```

### Workspaces

`src/core/workspace/`. A workspace is a database of its own (`devflow-ws-<id>`), its own GitHub and Google sign-ins, timers
and backup repo. The first one has the id `default` and keeps what DevFlow had before workspaces: the database
`devflow-v3` and the keys without a suffix. The others' keys in `chrome.storage` end in `@<id>` (`wsKey`). The list
and the active one are in `chrome.storage.local` (`registry.ts`). A workspace on another account's sign-in keeps
`{ sameAs }` and shares that sign-in, since a renewal makes the other copy's token stop working.

A page works in one workspace, the active one, for its whole life. `mountApp` enters it before rendering, and a switch
reloads every page (`app/workspace.ts`). The service worker works in all of them. `scope.ts` runs each piece of work in
one workspace by putting its database in place of `db` (`withWorkspace`). The active workspace's work runs as it comes;
work for another waits until none runs, runs alone, and puts the active one back. Code must not start work it doesn't
await inside such a piece: the worker's change listeners start what follows through `later()` timers, which come back
into the same workspace. Agents work in the active workspace. A long `approval_wait` holds up the other workspaces'
work until it ends, for at most 50 seconds.


Forms and details open in windows (`src/ui/Windows.tsx`), not over the page: several at once, dragged, resized from any edge, put at
the side, or minimized into the dock with what was typed in them. They live above the pages, so they stay while you go elsewhere.
`openWindow(close => <X onClose={close} />)` opens one, and X renders a `WindowForm` (a form) or a `WindowPanel` (details).
`openForm` (`src/app/FormDialog.tsx`) does this for a list of fields, and `confirmAction` for a yes or no. The search is a window too.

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
is never touched. `devflow.json` names the workspace it is the backup of (id, name, logo, colour). A workspace takes only
an empty private repo, or its own backup; a backup from before workspaces belongs to the first one. It also skips any
repo another workspace on this computer uses. It looks first for its own backup by the id in devflow.json among the
account's `devflow-backup*` repos, so a renamed one is found; then the first workspace tries `devflow-backup`, `-2` and so on, the others
`devflow-backup-<name>`. A repo can hold several workspaces' backups, one per branch: the first stays on the default
branch, and each that joins later (`joinBackup`, offered at sign-in when the account already has a backup repo, and
from **Change** in Settings → Backup) gets `workspace/<name>`, whose first commit has no parent (`orphanCommit` in the
client), so the branches share no history. A workspace's branch is in its backup config; "taken" means repo and branch.
`newBackupRepo` moves a workspace to a fresh repo. Renaming a workspace renames its repo (`renameBackupRepo`), but never
a repo with workspace branches. `findBackups` lists the account's backups, per branch, that no workspace here uses, to
restore one as a workspace with its own id (`restoreWorkspace`, given `owner/repo#branch`). Each run reads what changed, merges it field by field against the last common version, and pushes one
commit; if someone pushed meanwhile it starts over. When both sides changed the same field, this device's value stays
and the other waits as a conflict in Settings. Files that don't match the schema are set aside and listed, not applied.
If the repo becomes public, backup pauses.

`schedule.ts` decides when, per workspace: each has its own period, what waits and its own run. Changes wait until the period (`devflow_sync_minutes`, per computer, 15 minutes by default)
since the last push is over, then go together; after that, a change starts a 10 second countdown that each further change
restarts, for 2 minutes at most. Without changes the repo is only looked at, once per period. What waits is kept in
`chrome.storage.local`, so it survives the worker and Chrome stopping. The Sync button, Chrome opening, attached files,
agents' `backup_now` and a due date that has to change in Google Calendar don't wait; closing the last DevFlow page or
Chrome window sends what waits, as far as Chrome leaves the time.

`src/core/storage/usage.ts` measures the space used here, in the repo and in Google, for Settings → Storage.

What a workspace makes in Google is its own (`google/space.ts`). The first keeps "DevFlow", the DevFlow folder and
`DevFlow/<project>` labels. Another gets "DevFlow · <name>", a folder in DevFlow's marked `ws:<id>`, and
`DevFlow/<name>/<project>`. Folders and the calendar are found by their marks and ids, so two workspaces on one
account never adopt each other's, and a rename only renames them (`google/rename.ts`).

`google.json` holds the ids of what DevFlow made in Google (its calendar and Drive folders), per Google account under a
hash of the address, so every computer uses the same ones (`src/core/google/ids.ts`). When two computers made the same
thing, the one backed up first wins.

The token, the GitHub cache, approvals and grants stay on this computer (the desktop app shares the sign-in). A sign-in with a code gets a token that lasts 8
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
dragged onto the week to plan time. ⌘K searches the connected services after DevFlow's own records (`src/features/search`: `local.tsx` is what this device has, matched by `scoreOf` in `src/core/query.ts` as for agents; `github.tsx` and `features/google/search.tsx` are sources asked online, whose answers are added as they come), and Home shows
the rest of the day.

## Notifications

`src/core/notify/`. Everything that tells the person something calls `notify()` (`notify.ts`) with a kind from
`catalog.ts`, the one list of kinds with their defaults; Settings and the agents' `notifications` tool read it too.
`gate.ts` decides, purely, from the settings: off (all, the source, the kind, or the project muted) means nothing is kept;
popups off, a kind set to "listed" or quiet hours mean it is kept without a popup. A `dedupeKey` is never sent twice, and
two kinds about the same thing (`ref`, `owner/repo#12`) within 15 minutes make one popup. Rows are in
the shared database (`database/shared.ts`, `devflow-shared`), with those of every workspace, on this device only, for 30
days; the bell, the `#/notifications` page and the toolbar badge read them. Each row has `workspaceIds`. A
workspace's own notifications have keys of its own (`keyIn`), and each workspace's settings decide for it (`prefsOf`):
a row is kept for the workspaces that want it, and pops up if one of them wants a popup.

The sources run in the service worker each minute (`background/notifications.ts`), each at its own pace and from where
it stopped, and the first run of each only remembers where things stand. Those about a workspace (runs, due dates,
backup) run in each workspace, from its `kv`. Those about an account (the GitHub inbox, Google) run once per account,
in the first workspace that uses it and wants them, from the shared `kv` under the account (`sources/account.ts`). Their
rows go to every workspace on that account, and a repo's notification goes first to the workspace whose project has it:

- `sources/runs.ts`: the undo log, for handoffs, agents' changes and tasks GitHub moved. Runs pulled in from the backup
  made none, so another computer's work isn't told twice. Checked again a moment after any change.
- `sources/due.ts`: tasks and milestones coming due, only within 12 hours of the moment.
- `sources/backup.ts`: a failed or paused backup, once until it works again; new conflicts.
- `sources/github.ts`: the GitHub inbox, with `If-Modified-Since` and no more often than `X-Poll-Interval`.
- `sources/repoDiff.ts`: what changed between two reads of a project's repo, sent by `refreshRepo`.
- `sources/google.ts`: events about to start (read every 5 minutes, told each minute), Gmail's history since the last
  id, and Drive's changes since the last token, with the comments on the files that changed. With `drive.file`
  DevFlow only sees its own files.

Approvals are one kind too (`background/approvals.ts`): their popup stays until the request is decided.

The settings are `notify:prefs` in each workspace's `kv`, changed only through the `notify.prefs.update` action (so in
Activity, with Undo), and backed up as `notifications.json`, merged one setting at a time like `google.json`.

## Folders

A `folder` record (`projectId`, `parentId`, `name`) belongs to one project; notes and docs carry a `folderId`. One tree
serves both tabs (`features/folders/Folders.tsx`), and the open folder is the `?folder=` param. Trashing a folder takes the
folders, notes and docs below it along; a note or doc whose folder is gone shows at the top. Database version 6 added the
table and started notes (all but handoffs) and docs again: files kept in Google Drive or Photos were left there.

## Docs

Docs are Markdown, shown in one reader (`docs/reader.css`, ported from the loadbearing templates' Fumadocs-style
reader): title, description, the text, "On this page", previous and next. The line beside "On this page" is `docs/followToc.ts`, shared by the reader, the editor and exported docs. `docs/markdown.ts` adds GitHub alerts,
`:::steps`, `::::tabs`, `:::accordion`, `::::cards`, titled code, Mermaid flowcharts (drawn by `docs/diagram.ts`) and the
live `::roadmap` and `::tasks` blocks; raw HTML is shown as text and the result is sanitised. The app shows it in a shadow
root, and exports carry the same stylesheet, fonts and script. A web-page doc (`format: "page"`) is the author's own HTML,
run in the sandbox page; `<meta name="devflow-kit">` gives it the same reader look (`docs/pageKit.ts`).

A Markdown doc is written in place (`features/docs/editor/`): TipTap, in its own React root inside the shadow root so
the reader's stylesheet applies and React's events still reach it. `convert.ts` turns DevFlow's Markdown into the
editor's blocks and back, with the same lexer the reader uses, so what is saved is still plain Markdown for agents and
the backup. `::image`, `::video` and `::embed` carry a width (and an embed a height); `docs/embed.ts` turns a link into
the provider's player. YouTube refuses players with no Referer, which extension pages never send: once the user
allows `youtube-nocookie.com` (an optional host permission), a dynamic `declarativeNetRequest` rule
(`docs/youtube.ts`) sets DevFlow's site as the Referer, only on requests DevFlow's own pages make.

Notes are written in the same blocks (`features/notes/NoteEditor.tsx`, loaded when first needed), but in the page itself and
with only what a note's Markdown shows: `noteToDoc` and `docToNote` read and write it, where a new line is a new line and
pictures and `[!NOTE]` stay the text they are. `src/core/notes/tasks.ts` finds the tasks in a note and moves the rows of the
window that makes them (`NoteTasks.tsx`); `task.createMany` writes them in one go, so one undo removes them.

Drawings use Excalidraw (MIT; tldraw locks its editor in production builds without a paid key). It runs in its own
React root (`features/docs/drawing/`), loaded only when a diagram is opened, since its menus and styles can't work inside
the doc's shadow root. A drawing is saved as an attached SVG with the scene embedded (`*.excalidraw.svg`), so the reader,
exports and the backup treat it as a picture, and `doc.replaceFile` saves it again in place. Excalidraw's fonts ship
in `public/excalidraw/fonts` (without the 13 MB Chinese one); its font subsetting builds code from strings, which
extension pages may not run, so a drawing gets the whole fonts it uses, put in by `inlineFonts`. In the doc, the live board is a light-DOM
child of the shadow host shown through a `<slot>` (`mountBoard`), so Excalidraw's styles still reach it; full screen moves
that same element to the body.

A drawing has no file until something is drawn, so until then its block isn't in the doc's text. A change made somewhere
else is therefore put in block by block (`editor/takeIn.ts`: what changed between the text as it was and theirs, at the
same places here), never by setting the whole text: a board being drawn on stays open, and so does what is being typed.
Only when both changed the same block does the doc ask. The first save of a drawing saves the doc with it, also when the
doc was left meanwhile (`drawn` in `DocEditor.tsx`). A drawing made and taken out again before the doc is closed goes to
Trash. Lists of docs leave out the drawings that docs show.

Agents work on the same drawings as text (`core/drawing`). `agents.ts` writes each drawing in a doc out as a
```` ```mermaid drawing="<id>" rev="…" ```` block when an agent reads it, and draws the blocks of a doc it sends before saving.
`scene.ts` reads a drawing as boxes and arrows and finds what a new text changes (pure, for the service worker); `draw.ts`
puts that into the Excalidraw scene, where everything else keeps its place. Drawing needs a page, so for agents it runs in
the offscreen document, which also plays sounds. `rev` refuses a change made to a diagram that has moved on since.
`docs/diagram.ts` parses, lays out and writes the text, and shows a diagram that hasn't become a drawing yet.

`packages/devflow-chrome-mcp/skills/devflow` is the one source of the agent guides: the installer copies it for Claude
Code and the `guide` tool serves the same text to every other agent.

An agent uploads a file from its computer (`drive.upload`, `photos.add`, `doc_attach`) by naming a `localPath`: the
MCP server reads it (`localFiles.js`, up to 50 MB) and fills in `data`, `name` and `mime`, and the path stays in the
input so the approval shows where the file came from. Chrome refuses messages over 1 MB from the helper, so the helper
sends a bigger request as base64 parts (`toParts` in `framing.js`) that `background/mcpBridge.ts` joins. Once an
approval has run, the file's contents are dropped from it.

## Databases

`src/features/databases/`, `src/core/databases/client.ts`, `packages/devflow-chrome-mcp/src/db/`. An extension can't open a
TCP socket, so the native helper connects to MySQL, MariaDB and PostgreSQL for the page: page → `devflow:db` → the
service worker's port to the helper (`dbRequest` in `background/mcpBridge.ts`) → `handleDb` in the helper, answered as
`db-result`. The helper speaks both wire protocols itself, without packages (`mysql.js`: 4.1 protocol, native,
caching_sha2 with the server's RSA key, sha256; `pg.js`: protocol 3.0, MD5 and SCRAM-SHA-256, simple queries), no TLS.
It keeps a connection per server, user and database for two minutes, one request at a time on each. Every statement it
writes itself quotes names and values (`mysqlName`/`pgName`, `mysqlValue`/`pgValue`); a row is changed by its primary key.
`discover.js` finds servers: Docker containers of a known image (credentials from their environment), WampServer's
`wampmanager.conf`, and the usual ports, told apart by their greeting (MySQL speaks first, PostgreSQL answers an SSL
request). A helper from before databases never answers, so a ping waits 4 seconds and the page asks for the installer.

The saved servers, passwords included, are `devflow_db_servers` in `chrome.storage.local`: per computer, outside every
workspace, never backed up or linked to the desktop app. The desktop app has no native messaging, so the page says
databases need the extension.

## Desktop app

`desktop/`: Tauri 2 around the same app. `desktop/web/chrome.ts` stands in for the part of `chrome.*` DevFlow uses, so
the app's code is the extension's, unchanged. Three windows load from one build: `main` (the full page), `quick` (the
popup) and `background` (never shown: it runs `src/background`, as the service worker does). The Rust side
(`desktop/src-tauri/src`) keeps `chrome.storage`, shows notifications, the tray and the badge, and signs in to Google in
the person's browser with a client of its own (`desktop/google-client.env`, not in git). Closing a window hides it; Quit is
in the tray. `DEVFLOW_PROFILE=<name>` runs a separate copy with its own data. `npm run desktop:dev`, `desktop:build`,
`desktop:e2e`.

### One sign-in for both

`src/core/link/`. The GitHub and Google sign-ins of the extension and the app are kept the same, for the workspaces both
have. Each side sends all it has (`state`), with when the person signed in (`since`), when it last changed (`at`) and
the last sign-out (`out`); `share.ts` decides, purely. The newest of one account wins, a sign-out counts on both sides,
and two different accounts are left alone. Only the app renews the GitHub token while both run, since a refresh token
works once. Either side can ask the other for a Google token it can't renew itself: the extension renews through
Chrome's own Google sign-in, the app with a refresh token, which never leaves it.

Chrome starts the app's program as a native-messaging host (`com.devflow.desktop`, registered by the app each time it
starts, for DevFlow's extension ID only). Started that way it is a relay (`link.rs`) between Chrome and a socket in the
app's data folder. While the app is closed the relay keeps the extension's last state in a file for it, and gives the
extension the app's. Those files and the socket are only this user's. Linux only so far.

### The same records in both, without GitHub

`src/core/link/records.ts`, over the same link: projects, tasks, notes, docs and their files, folders, snippets, statuses,
activity, conflicts, notification settings and sounds, workspaces and their settings, and which repo the backup is in. Not:
undo history, approvals, notifications, and what only concerns a window (theme, sidebar).

The app decides. The extension keeps what the app last had of each record (`linkBase`), sends what differs from that, and
gets back what the app has now; the app sends on what changes there. Dexie's `storagemutated` says which tables were
written, by a page too. Records merge field by field as in the backup (`merge.ts`); of two edits of one field the later
is used and the other goes to "Changed in two places". Only something that was there before and is gone counts as
deleted: wiped data has another `link:id`, so that is a first meeting, where the newer version is used and nothing is
deleted. Two builds whose record schemas differ (`recordShape`) share only sign-ins until both are updated.
When a step fails halfway (WebKit can end a transaction too soon), the two go over what each has again (`startOver`).

While both run the app alone backs up and keeps the Google calendar in step (`appsBackup` in `background/index.ts`). What
the link brings never starts a backup in the extension. After a backup the app sends the git ids of what it sent
(`adoptBackup`), so the extension goes on from that commit when the app isn't there. Messages over 300,000 characters go
in parts: Chrome takes at most 1 MB from a program.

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
