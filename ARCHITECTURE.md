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
src/core/routine     the daily routine, worked out and never stored: day.ts (which day it is), schedule.ts (what is due),
                     streak.ts, today.ts (a day as it is shown), timer.ts (the focus timer), plan.ts (the plan of a day), insights.ts (sums over time and what a review shows), auto.ts (habits that check themselves), templates.ts; history.ts keeps what a habit asked for before it was changed
src/core/skills      skills repos: prefs.ts (which are connected), library.ts (what is in them), layout.ts (how a skill lies in a
                     project), copies.ts (how a project's copies stand, and what an add, update or removal writes)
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
   full text of the change is shown, or in its popup when that shows all of it (`wholeChange` in `background/approvals.ts`:
   one short change, never a kind that always asks). `decideApproval` checks again that what runs is what was shown. "For 1 hour" is remembered per project, repo and kind of change.
3. Merging, deleting and committing to the default branch ask every time. A merge is tied to the commit that was shown.

No tool can approve a request or change a grant. This covers DevFlow's tools only: an agent with its own `git`, `gh` or
browser control can go around it.

An action can have effects that follow it, added with `onUpdate`: a repeating task that becomes Done makes its next one
(`model/repeat.ts`) in the same run, so one Undo takes both back. `doneFrom` on a finished task remembers its status before,
for `task.reopen`. `data.import` (`actions/importData.ts`) only adds records whose id isn't here. `clearOldTrash`
(`storage/trash.ts`) runs from the worker's tick, and does nothing unless the person chose a number of days.

Links between texts are Markdown links to `#/open/<task|doc|note|key>/<id>` (`model/links.ts`), opened by `app/links.ts`
wherever the thing is now. Task keys are only shown as links, in the editor and in `Markdown`; the text isn't changed.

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
bring in as a workspace with its own id (`sync/bring.ts`): `bringIn` adds them with their backup config and sign-in, and `fill`
runs their first backup. `signIn` leaves `devflow_bring_in` for its workspace, and the app then brings in the account's others
(`bringInOthers`), except those deleted here (`devflow_workspaces_removed`). A first workspace's id is `default` on every account, so
another account's gets an id of its own here and keeps `default` in its repo (`Workspace.backupId`); `identityOf` tells them
apart by account. Each run reads what changed, merges it field by field against the last common version, and pushes one
commit; if someone pushed meanwhile it starts over. When both sides changed the same field, this device's value stays
and the other waits as a conflict in Settings. Files that don't match the schema are set aside and listed, not applied.
If the repo becomes public, backup pauses.

The config keeps the GitHub `account` it was set up with. With another one signed in (`accountChanged`), nothing is sent
or taken in and `AccountChanged.tsx` asks where the workspace goes. The first workspace's id is `default` on every
account, so its id alone never makes a backup its own: `isOwn` also wants a record in common when there is something here
already. A branch or `devflow.json` that is gone means the repo was made anew, not that everything was deleted: the
agreed state is dropped and all of it is sent again. A backup that ran while the repo was changed writes nothing down
and starts over at the new place.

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
Where a file is kept is read with `storeOf` and said with `keptIn` (`core/model/store.ts`); the app shows it with
`StoreMark`, the reader with the same marker as HTML. A page exported to stand alone carries its files, so it has none.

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

## Daily routine

`routine`, `habit`, `template`, `day` and `journal` are record types like any other, so the backup, the desktop link and Trash have them.
What is worked out from them (due days, streaks, strength) is pure code in `src/core/routine/`; the actions are in
`actions/routine.ts`.

- **A day is one record**, with what was done by habit (`log`), the plan (`blocks`) and timed work (`focus`). Its id is made
  from its date (`dayId`), so two computers write the same record. These fields are `KEYED`: `merge.ts` and `undoRun` treat
  each entry on its own, the one with the later `at` wins, and nothing is ever asked.
- **`day.log` is a quiet action**: it can be undone, but writes no activity and has its own limit of kept runs, so checking
  things off all day doesn't push out the undo of real work.
- **History:** changing a schedule, a measure or a target puts the old one in `past` with its last day. `ruleOn` reads what
  held on a day.
- **Days** are dates in local time that end at `dayEnds`; counting with them is done in UTC, so a change of clocks can't
  lose one.
- **The page** (`features/routine/Today.tsx`), Home's card and the habit window all draw `HabitRow` from an `Item` of
  `today.ts`. What a habit asks for comes from `Item.rule`, never from the habit, which may have changed since that day.
- **Settings** (`routine:prefs`) go in the backup as `routines.json`, merged one by one (`storage/settingsFile.ts`, shared
  with `notifications.json`).
- **The focus timer** (`routine:timer` in `kv`, on this computer only) is when it was started, never a count (`timer.ts`). Its
  actions are in `actions/timer.ts`; the time worked goes in the day's `focus` when a phase ends or is stopped.
  `finishTimer` ends it: called by the page on the second, by an alarm of its own (`armTimer`, one per workspace) and by the
  worker's tick. `timer.finish` runs in a transaction, so only the first of them finds something to end.
- **The guided run** (`features/routine/Run.tsx`) keeps only which step it is at (`routine:run`). A step's time is the focus timer
  without breaks.
- **Times** (`routine/times.ts`): `weekend` on a routine or habit holds its other time and length; which days are the weekend is a
  setting. `timed` gives a record its times for a kind of day and `stepsOf` lays a routine's habits one after another. `dayView` puts
  the result on each item as `at`, and leaves the habit as entered. Google gets two repeating events, the weekend one with key `:w`.
- **Schedules** (`routine/schedule.ts`): seven kinds, and on each of them `starts`, `ends`, `skip` and `also`. A routine's limits hold for
  habits in it with days of their own too. “After 10 times” is only in the form; the date is what is stored. Leaving out or
  adding a day to come writes nothing to `past`. `routine.onDay` leaves a routine out of a day or gives the day a copy (kind
  `once`), which takes the day's log and block along.
- **Templates** are the record type `template`: `blocks`, each a routine with its habits. The built-in ones (`routine/templates.ts`) have
  the same form. `routine.fromTemplate` makes all of them in one run, and narrows those `clashesWith` found when asked to.
- **Week and Month** (`features/routine/Dates.tsx`) are the calendar's own grids (`features/google/CalendarGrid.tsx`), given entries made
  from `planOf` and `dayView`, a day at a time. An entry's id is the day it belongs to, also after midnight; every click opens the day.
- **The plan** (`routine/plan.ts`, `features/routine/Plan.tsx`) puts blocks, timed routines and habits, and Google's events on
  one line, in minutes since the day began (`placeOf`), so what is after midnight comes last. A routine moved for one day is a
  block with the routine's id; `dayView` applies it, so Today and the reminders follow. `day.carry` moves unfinished blocks
  and keeps their ids, so two computers that move the same one make one.
- **The journal** is written by `journal.write` only, a quiet, internal action whose summary never says what was written. Its
  editor takes no files (`noFiles`): they would be kept with the workspace's files, where agents can find them.
- **Insights** (`routine/insights.ts`) counts what a habit was asked for (`askedIn`): days, or whole weeks and months for so many times
  in them, which are left out wherever single days are compared. Each chart has one series.
- **Reminders** are the source `notify/sources/routine.ts`, one notification a routine. The popup's buttons are answered in
  `background/notifications.ts`; **Later** is kept in `routine:later` with the time to tell again.
- **Habits that check themselves** (`routine/auto.ts`, `actions/autoHabits.ts`) are filled in by the worker, as entries marked `auto`:
  today's follow their source, days that are over only gain, and one set by hand is never touched, also when two computers'
  days are merged. `checkedFrom` keeps days from before out of it.
- **Google Calendar** (`google/routines.ts`): one repeating event a routine in the deadlines' calendar, one way. The event carries a
  hash of what it was made from, so only what differs is written. `eventsMarked` with `null` must not expand repeating events.
- **Agents** have two tools (`agent/routine.ts`): `routine_get` and `routine_write`. What each change takes is read with
  `what: "actions"`; lists come packed (`compact.ts`) and may be sent back that way (`unpacked`). It isn’t in the tool list, because the tool list goes with every request and has a tested limit. The actions stay `internal` and
  `AGENT_TYPES` still leaves these types out of the tools for records. `inCalendar` isn't theirs to set, as it writes to
  Google. The journal stays out for good.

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

What an agent is told costs tokens again on every later step, so `core/agent` says it once and briefly. `tools.ts` slims the
schemas and gives a write tool's actions as one line each (`terse.ts` holds the wording where a name says most of it).
Tools that were merged still answer under their old names (`hidden`). Every answer goes through `compact.ts`: no empty
fields, minutes instead of milliseconds, and a list of alike things as `{ cols, rows }`. A change answers with what the agent
doesn't know yet, tasks and projects go by key, and generated files in a diff are only named. The MCP server sends
`tools/list_changed` only when the tools are other ones, since a new list also empties the model's prompt cache.
`tests/github-more.test.ts` keeps the size of the list in check.

An agent uploads a file from its computer (`drive.upload`, `photos.add`, `doc_attach`) by naming a `localPath`: the
MCP server reads it (`localFiles.js`, up to 50 MB) and fills in `data`, `name` and `mime`, and the path stays in the
input so the approval shows where the file came from. Chrome refuses messages over 1 MB from the helper, so the helper
sends a bigger request as base64 parts (`toParts` in `framing.js`) that `background/mcpBridge.ts` joins. Once an
approval has run, the file's contents are dropped from it.

## Databases, caches and object storage

`src/features/databases/`, `src/core/databases/`, `packages/devflow-chrome-mcp/src/db/`. Three pages, one per kind of
service (`ServiceKind`, `ENGINES` in `client.ts`): `#/databases` (PostgreSQL, MySQL, MariaDB, MongoDB, SQLite), `#/caches`
(Redis and what speaks its protocol) and `#/storage` (anything with the S3 API). An extension can't open a TCP socket, so the
native helper does it for the page: page → `devflow:db` → the service worker's port to the helper (`dbRequest` in
`background/mcpBridge.ts`) → `handleDb` in the helper, answered as `db-result`. A page asks for the installer when the
helper's `ping` doesn't name `redis` and `s3` among its engines.

**In projects** (`links.tsx`, `ProjectData.tsx`). A connection carries the ids of its projects (`DbServer.projects`), not the other way round: it stays on
this computer, so the backup never names one. A project that uses only some of a server's databases has their names in `DbServer.only`; `usedBy` gives what a
project has of a connection (one with several databases and none chosen is `unchosen`: the project asks and shows none of it), and each is a card and one in the tab's count. `linkServers` writes both as stored, without the key, and saving a connection keeps them.
The tab's count reads `peekServers`, so opening a project doesn't start the helper.

**The helper.** `mysql.js`, `pg.js` and `redis.js` speak the wire protocols themselves; `s3.js` signs its requests (SigV4);
only MongoDB uses a package. All can use TLS (`Wire.secure`), checking the certificate or not. A connection is kept per
server, user and database for two minutes, one request at a time on each; a running statement is stopped over a second one
(`cancel`). Every statement it writes itself quotes names and values, and a row is changed by its primary key. `admin.js` has
the schema work: `changeSql` turns `{ action, … }` into statements, which the forms show before running (`preview`). A read-only connection is
refused every writing operation in the helper, not only in the page, and its SQL session is read-only.

**Backups** (`backup.js`, `mongoArchive.js`). SQL servers use their own tools, from the server's container when it has them (the
version always fits) or this computer; MongoDB is written and read here in `mongodump --archive --gzip`'s format; SQLite uses its
backup API. A backup is a `.part` file until it is whole. A file to restore comes in 8 MB pieces (`restoreStart`, `restorePart`)
into `~/.devflow/restore`, stays bytes the whole way, and is checked (kind, engine, its end) before anything is touched.
Replacing first saves what is there. PostgreSQL then empties and fills the database in one transaction and puts owners and
rights back, which the file doesn't have; MongoDB loads under other names and renames at the end; SQLite fills a new file and
copies it over; MySQL can't undo such changes, so on a failure the saved copy is put back. Both run as jobs (`startBackup`,
`startRestore`, then `job` until it ends), since Chrome stops a worker whose answer takes over five minutes. The tests in
`test/backup.test.js` compare a dump of what came back with the original (`DB_LIVE=1`, containers named in the file).

**Passwords** (`vault.ts`, `key.js`). `devflow_db_servers` in chrome.storage.local holds each password sealed with AES-GCM, bound to
the connection's id. The helper makes the key once, keeps it in `~/.devflow/databases.key` (0600) and answers `secretKey` only
to DevFlow's own id (`allowed_origins`); in the browser it is only in chrome.storage.session. Without the key nothing is
written in the clear: saving fails. Passwords from before are sealed on first read, and `flushStorage` makes LevelDB drop the
old text. Anything marked `data-secret` (password fields, a pasted URL, shown credentials) is left out of the reload picture and
the popup's drafts, and statements that set a password out of the SQL history. `externally_connectable` names only DevFlow itself, so no other extension or site can connect (empty does the same, but Chrome warns about it). The key is no
record type, so neither it nor a connection can reach the backup or the app link; `tests/credentials.test.ts` and
`e2e/credentials.spec.ts` look for marked passwords in the backup, in every file of the profile, and from another extension.

**Getting the helper there.** Chrome doesn't let an extension install a native helper, so something outside it has to, once:

- `npx -y devflow-chrome-mcp@<version> install`, from any folder. The pages name the version in the helper's package.json
  (`installCommand` in `client.ts`), so that version has to be on npm before a build that names it goes out.
- The desktop app (Linux so far). `npm run desktop:build` (`scripts/build-desktop.mjs`) puts the helper and a Node.js from
  nodejs.org, checked against its hash, into the installers. Each start of the app runs `install --from-app`
  (`src-tauri/src/helper.rs`), which leaves a newer helper alone and, for an AppImage, copies Node.js to `~/.devflow/runtime`.

From then on it updates itself. The extension's build carries the helper too, in `dist-extension/helper` (`packHelper` in
`scripts/helper.mjs`: its files, MongoDB's driver bundled in `vendor`, and `build.json` with a hash). When Chrome starts the
installed copy, `src/update.js` looks up the folder of the extension that started it in the browser's profile, and takes over
its helper when that is another build of the same or a newer version. It only reads that folder; nothing comes over the wire.

**In the desktop app** the same pages use a helper the app starts for itself when they ask (`chrome.runtime.connectHelper` in
`desktop/web/chrome.ts`), with `--no-agents`, so agents stay with Chrome's. `DATABASES=1` runs their e2e test
(`desktop/e2e/databases.test.ts`).

**The scan.** `discover.js` finds servers in Docker or Podman (known images, credentials from their environment),
WampServer's `wampmanager.conf`, and on the usual ports, told apart by how they answer. `scan.ts` asks every 20 seconds while
one of the pages is on screen; `connectFound` decides what changes: a running container is added, something on a port only
when the usual sign-in works, and a connection the scan made (`auto`) follows its container to a new port or password. One
edited by hand isn't touched. A running container whose Compose file is in a project's folder goes in that project (`linkFound`;
the Folder tab scans too while containers run), unless it was taken out by hand (`apart`). One removed by hand is
remembered in `devflow_db_scan` and not added again. The saved
connections, passwords included, are `devflow_db_servers` in `chrome.storage.local`: per computer, outside every workspace,
never backed up, and the extension and the desktop app each have their own.

**Skeletons.** A saved connection's page is drawn at once from `useKnownServers` (everything but the password); `Opening` keeps
`useLoad` from reading until the password is there. What is still read is a `Ghost` of the real component with stand-in data.
A page opened without a reload picture gives its empty frame up after 350 ms, so its skeletons show.

**Pictures in lists.** Every list of files (storage, docs, a repo's code, attachments) starts a row with `Thumb` (`app/Thumb.tsx`): the
picture itself, or its icon in the same room. `core/media/thumb.ts` makes the small copies in the page, four at a time and only of
what is about to be seen, up to 25 MB a file, and keeps them in `chrome.storage.session`, so in memory only. An `id` with the file's ETag,
hash or change date makes a new one when the picture changes. Drive's own thumbnails are used as they are.

**Showing a file.** Docs, Drive and storage share `FileContents` (`features/docs/DocView.tsx`). `core/docs/fileKinds.ts` decides what a file is
from its type, name and first bytes; what has no viewer shows as text or bytes, and one that is empty or looks encrypted says so.

**Fonts and styles come before the first paint.** The fonts are in `public/fonts/fonts.css`, linked by each page and not part of `ui.css`.
While developing, Vite adds styles from JavaScript, after the first paint; `scripts/dev-styles.mjs` links them in `<head>` too, or
the reload picture would show in the browser's own font.

**The reload picture** needs the page's own stylesheet with the first paint: `public/snapshot.js` adds it as a render-blocking link, after
the app's (`snapshotLast` in vite.config.ts), and styles made by scripts go with the picture. `e2e/database-reload.spec.ts` (DB_LIVE=1)
compares every frame of a reload with the page before it.

**No flicker.** `useLoad` holds the reload picture (`app/snapshot.ts`, canvases included) until the first answers are in, and
keeps the last 60 answers in memory, so going back to a page shows it at once. `e2e/reload.spec.ts` checks it frame by frame.

**The diagram** (`diagram/`) follows [Liam ERD](https://github.com/liam-hq/liam) (© ROUTE06, Inc., Apache-2.0) in its model of
relationships, its three amounts of detail, its notation and its ELK options. Liam draws every table as DOM nodes, which is
what makes it slow on a big schema, so the drawing is DevFlow's own and works like a map: `paint.worker.ts` paints 512-pixel
tiles away from the page's thread, `board.ts` only puts the ones in view in place each frame, and once the view is still
the worker paints exactly what is on screen. ELK takes seconds from a few hundred tables on, so above 120 tied tables
`layout.ts` uses its own `spread`. Places are kept per database and detail in localStorage, until the schema changes.
What is on screen stays until all of what replaces it is painted, so nothing flickers. Tables too small for words are drawn in
miniature, with their name on hover.
`SHOTS=1 npx playwright test databases -g diagram` measures it on 1,500 tables; `GPU=1` uses the graphics card.

## Project folders

`src/core/local/`, `src/features/local/`, `packages/devflow-chrome-mcp/src/local/`. A project's folder on this computer, on its
Folder tab. It needs neither a GitHub repo nor git: `FolderStatus.git` is null without git, and a different GitHub `origin` is
only pointed out (`otherRepo`). Requests are `local.…` ops on the databases' channel to the helper (`host.js` sends them to
`handleLocal`).

- **Linked folders only.** The helper keeps the list itself (`folders.js`, `~/.devflow/folders.json`) and refuses any other
  folder, besides the worktrees of a linked repo. The home folder and a whole disk can't be linked.
- **Fixed work.** Each op is a fixed piece of work; none takes a command. Programs are found from a list (`apps.js`) and
  started without a shell. Git runs with `--no-optional-locks`, and changes two things only: a new branch, a new worktree.
- **What it runs** (`runs.js`, Services). `start` takes the folder and name of a script that is in a `package.json` right now, and
  runs it with the project's package manager in a process of its own (`runner.js`), which outlives the helper. Its state is in
  `~/.devflow/runs/<hash>`: `job.json`, `log` (the end of it, `cut` counts what went), `beat` (touched twice a second) and
  `end.json`. To stop it the helper makes a file called `stop` and the runner ends its own process group, so nothing is ever
  ended by a number that may be another process by now. The environment is never written down. Unlinking a folder stops its runs.
  Containers are matched by Compose's `working_dir` label, and only services of the project's own Compose file are touched. That file is in the folder or the nearest
  one inside it, two down at most. `compose` starts all of them as a run like a script's (`up` in the answer of `containers`), since
  fetching images takes longer than a request may. **Start work** (`features/local/work.ts`, choices in `core/local/work.ts`) is made of these
  same requests, one after the other, and lives in a store, so it goes on when the person looks at another page of DevFlow.
- **.env files** (`env.js`): the helper answers with names of keys only. A value may take several lines and hold what looks like
  `NAME=…` (a private key does), so quotes and key blocks are followed to their end, and an unclosed quote ends the reading.
- **The map** (`map.js`, `mapScan.js`). A process of its own reads the code (it is started and then asked how it is, since a big repo
  takes longer than a request may), and writes `~/.devflow/maps/<hash>/now/map.json` whole or not at all. `stamp` is a hash of every read file's path, size and
  time: when it differs, opening Map reads again. `mapAt` reads another branch or commit with `git cat-file` into a folder of ours and
  removes it, so the person's files, branch and worktrees are never touched. Maps hold paths, names and line numbers, never source, and
  nothing of the project is run (no `artisan route:list`). Unlinking a folder removes its maps.
- **Only DevFlow's pages ask**, but for one tool: `code_map` (`src/core/agent/codeMap.ts`) asks for `local.map` and `local.mapScan` of a
  project's linked folder, and answers from the graph. Agents have no way to the other ops.
- **On this computer only.** Which folder a project has is in `chrome.storage.local` (`devflow_folders`), never in the backup.

## Code map

`packages/code-map/`, bundled by `scripts/code-map.mjs` into the helper's `map/` (never in git): `scan.mjs`, a small `stamp.mjs` for whether
files changed, and the grammars. It has a `package.json` of its own, since it needs TypeScript 5's compiler API. It came from wiremap
(`UPSTREAM.md`). `src/graph` is plain and runs anywhere (pages, service worker); `src/analyzer` is for Node only.

- **What reads what:** TypeScript's own parser and resolver; tree-sitter for PHP and Rust. Each framework is a file in `plugin/`.
- **What starts a file** (`entry-finder.ts`): a page's `<script>`, an extension's manifest, `package.json` scripts, a crate's targets,
  Composer's `autoload.files`, tests, configs, views. What none of these reaches is listed as "Nothing imports these".
- **`lazy` edges** (types, `import()`, a path in a string) count as use but never as a cycle; so do Rust's `mod x;` (`declare`).
- **A route that can't be read is counted** (`unreadRoutes`) and said on the page, never dropped.
- **The page** (`src/features/local/map/`) draws with the database diagram's `Board`: a folder is a card, an open one's files are its
  rows. `foldersOf` takes the biggest folder apart until about 36 show.

## API page

`src/core/api/`, `src/features/api/`, `packages/devflow-chrome-mcp/src/local/http.js`. Requests to any HTTP server, saved per project.
They go out from the helper (`local.http`), so CORS doesn't decide what can be read. It follows redirects itself and drops sign-ins
when one leads to another site, trusts a self-signed certificate only from this computer unless the request says otherwise, and stops at 5 MB or the request's time
(30 seconds) with what came until then.

- **Saved requests** are records (`request`), and so are collections and the folders in them (`collection`, by `parentId`). Both are in the
  backup, Trash and Undo, and `AGENT_TYPES` leaves both out. They share one `order`: a run goes through them as they are listed.
- **One way out.** `run.ts` does a whole request for the page and the runner: scripts, sign-in, `toWire`, sending, tests. `toWire` is a
  plain calculation; OAuth 2 and JWT are a bearer token before it (`auth.ts`). Digest and AWS need the finished bytes, so the helper
  does them (`local/sign.js`), and it takes cookies along on every redirect (`local/cookies.js`), from a jar the page keeps.
- **The address is what counts** for the query and `/:id`; the tables are read from it and written to it (`params.ts`).
- **Scripts** are text an extension page may not run. `scriptRuntime.js` runs them in a worker inside `sandbox.html`, on another origin,
  and talks in messages (`script.ts`). It is plain JavaScript, read as text, so it has no imports.
- **No secret is saved in a record.** `hideSecrets` and `hideFolderSecrets` run on every save and import: a token, a password, and the
  value of a header, field, parameter or variable whose name says it is secret become variables, `{{name}}`. Bodies, scripts and
  examples can't be judged, so the page says they are backed up.
- **Environments, variables, cookies, tokens, history and what is open** are in `chrome.storage.local` (`devflow_api`,
  `devflow_api_history`, `devflow_api_open`), each sealed whole with the vault's key. Files to send are in the browser's Cache storage.
- Somebody else's page is drawn in a frame with an empty `sandbox`: no scripts, another origin.

## Looking back

`core/model/cycle.ts` and `core/model/review.ts`, both plain calculations. `startedAt` is set in one place, `ctx.update` and `ctx.create`
in the registry, whoever changes the status: only when a task leaves Backlog or Todo and has no start yet, so one that was already in
progress gets no made-up date. For those `startsIn` finds the first move in Activity by its wording (“Moved “…” to In Progress”), so
keep `tests/cycle.test.ts` in step when that changes. The weekly review reads `repoCache` for pull requests and asks GitHub nothing.

`core/github/ciTask.ts` makes a task of a failed job: its links and the log up to the last `##[error]`. The person sees the text in a
form before it is saved.

## Reporting a bug

`src/background/bug.ts`, `src/core/bug/report.ts`, `src/features/bug/`, `public/record-*.js`. The right-click item puts a `BugReport` in
`chrome.storage.session`, and `#/bug` shows it. Only **Add task** writes anything: the picture with `doc.attach`, then `task.create`.

- **Recording** registers two content scripts for that site and reloads the tab. `record-page.js` runs in the page's own world and
  wraps `console.error`, `fetch` and `XMLHttpRequest`; `record-bar.js` runs in ours, passes problems on and shows the Stop bar.
- **The page is not trusted.** The worker answers a content script only on `devflow:record`, and only for the top frame of the
  recorded tab; every other message must come from a page of DevFlow's own (`isOurPage`). `problemOf` checks and cuts what comes in.
- **Site access** is an optional host permission, asked for on the click. The site is kept in `devflow_bug_site` until it is given
  back, so a worker that starts after Chrome was closed can still do it. A site that was allowed before is left alone.

## Skills

`src/core/skills/`, `src/features/skills/`. The person connects GitHub repos that hold skills (`skills:repos` in kv, `skills.json` in
the backup). A disconnected one stays with `connected: false`, since `settingsFile` never carries a missing key to another
computer. Agents can't connect one: a skill is instructions they will follow.

A skill is a folder with a `SKILL.md` that says its name and description (`skillFolders`). Its address is `owner/repo:name`, with
`@<commit>` when a preview pins it. A repo is read again only when its branch has moved.

In a project it has the layout of the `copy-skill` script: the copy in `docs/ai/skills/<skill>/`, pointers in `.claude/skills` and
`.agents/skills`, and rows in `UPSTREAM.md`, `index.md` and `AGENTS.md`. `layout.ts` is the only place that knows it: texts and git ids
in, files to write and delete out. How a copy stands comes from comparing git ids with the commit it was copied from:
`current`, `behind`, `edited` (never overwritten or removed) or `gone`.

Two ways lead there. **A pull request**: `skill.add`, `skill.update` and `skill.remove` in `actions/github/skills.ts`, through the gate like
every repo change. **This computer**: the `skill_project` tool. DevFlow can't touch files, so the MCP server (`projectSkills.js`)
sends what the project has, gets the list of writes, fetches the files in parts with the hidden tool `skill_files`, checks each
against its git id, and writes them. It checks the paths itself too: only where skills are kept, inside the git repo, never
through a link. The agent sees only what was done.

Changes to a skills repo itself (`skill.edit`, `skill.create`, in `actions/skillsRepo.ts`) are commits to the connected branch, and always ask when
an agent makes them.

## Shortcuts

`src/core/shortcuts/` is plain data and rules; `src/app/shortcuts.tsx` listens. `commands.ts` is the one list of what can be done
by key, with its default keys and its scope (anywhere, or only while a page or a task is open). Search, the `?` window, tooltips
and Settings read it, so a new command is a line there and a line in `src/app/commands.tsx`, or in the page's own `useCommands` (`PageCommands` where a
page returns early). Pages inside a project are in `IN_PROJECT`: the project's keys work there too, so theirs must differ.

Keys are written `Mod+Shift+K`, two strokes as `C T` (`keys.ts`; Mod is ⌘ or Ctrl). `strokeOf` reads letters by where they are
when Alt or another alphabet changes what they type. One listener on the window takes the first stroke, after everything else had
its chance (`defaultPrevented`); while a second one is awaited, a listener in the capture phase takes it whatever has the focus.

Two shortcuts conflict when they are the same or one starts the other, in scopes that can be open together (`conflicts` in
`bindings.ts`). A page's key may equal one that works anywhere: the page wins. Settings never saves a conflict; one that comes with
a sync or an update is settled by `resolve`: the person's choice beats a default, and Settings says who lost.

Only what the person changed is kept: `shortcuts:keys` in kv, `shortcuts.json` in the backup, merged command by command. One put
back to its default stays as `null`, since the merge can't see a missing key. Every workspace has a copy; the newest is given to
the others (`shareShortcuts`, `newerShortcuts`).

Keys outside DevFlow are `chrome.commands`. Chrome lets only the person change those, on its own page. The desktop app has them in
`desktop/src-tauri/src/keys.rs`, kept per computer. `new-task` leaves a note in `storage.session` (`outside.ts`) that the popup,
or a tab where no popup can open, picks up.

## ER diagrams

A block of a Markdown doc: a ```` ```erd ```` fence. Its text is the only source of truth, in
[Eraser](https://github.com/eraserlabs/eraser-io)'s ER syntax (MIT docs; the code here is DevFlow's own) with `fk`, `unique` and
`null` added. Where tables stand is `places="users:0,20 …"` in the fence's first line, never in the text, so text can be pasted
to and from Eraser (`core/erd/block.ts`: finds, writes and replaces the blocks). `core/erd/svg.ts` draws one as a picture for the
doc, the reader, earlier versions, print and HTML exports. In 0.29.0 and 0.29.1 a diagram was a doc with `format: 'erd'`:
`fromErdDoc` turns those into Markdown docs, in the database (version 8) and in every backup file read.
`core/erd/` has no DOM and also runs in the service worker:
`parse.ts` (text to tables and relations, each with its place in the text; a bad line never stops the rest), `edit.ts` (every
change as the smallest edit of the text, so comments stay), `sql.ts`, `fromSchema.ts` (a database's structure as text) and
`outline.ts` (short forms, and `rev`, a fingerprint of the text). `icon`, `styleMode`, `typeface` and Chen notation are kept, not drawn.

`docs/editor/erdBlock.tsx` is the block in the editor: the picture, and the planner when it is clicked: over the page, or in
the doc through a slot, as drawings are. The planner hands
every change to the block, and the doc saves it. `features/erd/ErdEditor.tsx` puts CodeMirror beside the Databases canvas: `Stage` takes a `planner`, which gives it `places`,
edit hooks and a side panel. What is done on the canvas goes into CodeMirror as a transaction, so there is one undo history.
While typing, tables keep their places and new ones get a free spot (`diagram/place.ts`); ELK runs only for the first layout and
**Arrange again**, or when an import brings more tables than there are (`crowded`). From 40 tied tables on, `layout.ts` puts the ones
that belong together, by ties and names, in areas around the hubs (a `users` that nearly everything points at). Opening a diagram never saves it. Text and places change together.

Agents get the text of each diagram with the doc and a `rev`, without places; what they send back gets its places again
(`erdForAgent`, `erdFromAgent`), and a large one is an outline that can't overwrite the whole. They also have `erd_read`, `erd_edit` and `erd_import` (`core/agent/erd.ts`). They send and get only what changes: a large diagram
answers with an outline, an edit with counts and the new `rev`. `erd_import` reads a schema through the helper straight into the
doc, and says only connection, database and table names: no address, user, password or row.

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

## Android app

`mobile/`: Tauri 2 around the same app, as a surface of its own (`mountApp('phone')`, `src/app/Phone.tsx`): three tabs, to look
and check off. `mobile/web/chrome.ts` stands in for `chrome.*`, over a bridge to Kotlin (`Bridge.kt`) that only this app's
origin and top page get. A second, hidden web view plays the service worker (`mobile/web/background.ts`, `Background.kt`); it
has the page's origin, so its database and messages, and WorkManager starts it with the app closed. The phone doesn't move
tasks for what happens on GitHub or write calendars: a computer does. Where it stands: `docs/mobile-app-handoff.md`.

**Reminders** ring from Android's exact alarms, without a web view. `mobile/web/reminders.ts` asks the same functions the
extension asks each minute what they will say in the coming 7 days (`core/notify/ahead.ts`), and gives `Reminders.kt` finished
notifications. It keeps them, arms the next one, and arms again after a restart. What rang is put in the list afterwards
(`told` in `notify()`).

## Downloads

`src/core/export/` turns records into files (`OutFile`: a path, and a `read` called when its turn comes): `records.ts` writes the
texts in each `RecordFormat` (`+`: all in one file) and brings the files a text shows, `bundle.ts` gives names every system takes and keeps two of one name apart.
`src/core/google/save.ts` says what a Drive file is saved as; `src/core/export/google.ts` does mail (.eml), calendars and contacts
(`src/core/google/ics.ts`) and whole services. A `DataTable` whose bulk actions have one called `download` shows **Download all** by itself. Every screen saves through `downloadFiles` (`src/app/downloads.ts`):
one file as it is, several as a .zip, with the progress, stopping, and what couldn't be read. Something new to download only has to
say what its files are.

**Formats.** `texts.ts` makes the reader's HTML of a text; `blocks.ts` takes that apart into `Block`s, from which `docx.ts` writes Word
and `toPlain` plain text, so whatever the reader can show goes into both. Pictures and diagrams are drawn first (`pictures.ts`).
`table.ts` writes any table as Excel, CSV, JSON or Markdown; both writers make the files themselves, with jszip. PDF is the web page
in the browser's print window (`downloadPdf`), because Chrome gives an extension no other way. `src/app/formats.tsx` is the one place that says
which formats are offered, with their names and order; menus take their items from it (`recordFormats`, `downloadItem`) and read the
pick with `pickedFormat`.

**Boxes.** A `DataTable` with `bulkActions` shows a box on every row in every view; a view of its own gets it as `tick` and has to
place it. Lists that aren't a `DataTable` use `useTicks` (`src/ui/ticks.tsx`): the box of a row, the one for all, the bar and the
table formats. The box goes in the header of a card, or in a `TickRow` around a row that is a button.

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

On GitHub, `.github/workflows/tests.yml` runs the types, the unit tests and the helper's tests on every push, and the
browser tests on pull requests to `main` or by hand. The built extension isn't in git: `extension.yml` builds a published
release from its tag and attaches it as a .zip.
