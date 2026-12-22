# User guide

## Start

Open DevFlow and sign in with GitHub: copy the code, approve it on the page that opens, and come back. You can paste a
token instead (a classic token with the `repo` scope). DevFlow then creates a private repo, `devflow-backup`, on your
account and keeps everything in it. On another computer, sign in and it is all there.

## Workspaces

Keep work and personal projects apart, or one client from another: each workspace has its own projects, tasks, notes
and docs, its own GitHub and Google sign-ins, and its own backup repo. Click the name at the top of the sidebar to
switch, or choose **New workspace…**. A new workspace opens on its own sign-in screen. There you can sign in with
another GitHub account, or use the account of a workspace you already have.

If that account has no DevFlow backup repo yet, DevFlow creates one, `devflow-backup-<name>`, without asking. If it
already has one, DevFlow asks where the new workspace should back up: in that repo, on a branch of its own
(`workspace/<name>`), or in a new private repo. Sharing a repo changes nothing for the workspace already in it: its
backup stays on the repo's main branch, exactly as before, and the two never touch each other's files.

The same screen also offers the account's DevFlow backups that no workspace on this computer uses, to restore one
instead. That is how a workspace you made on another computer comes here too.

To move a workspace's backup later, use **Change** next to the repo in **Settings → Backup**. You can pick another of
your DevFlow backup repos, a new private repo, or any private repo you can write to. What is waiting is backed up to
the old repo first, and the old repo is left as it is.

**Settings → Workspace** sets its name, its logo (a picture, an emoji, or its first letter) and its colour. Renaming a
workspace renames its backup repo on GitHub (unless it shares the repo with another workspace), and its calendar, folder and labels in Google. **Delete** removes the
workspace from this computer only: its backup repo and what it made in Google stay, so you can restore it later.

Workspaces you aren't looking at keep working: each one backs up on its own timer and sends its notifications. AI
agents work in the workspace that is open.

The first workspace, Personal, keeps `devflow-backup` and the "DevFlow" calendar, folder and labels it always had.
Another workspace on the same Google account gets its own: a "DevFlow · Work" calendar, a "Work" folder inside the
DevFlow folder in Drive, and labels under `DevFlow/Work/`.

## Projects

**New project** asks where the code is: a repo you have, a new private repo, or none yet. The *key* (like `DF`) starts
every task's number. When the repo has open issues, you can turn the ones you want into tasks.

| Tab | What it is for |
|---|---|
| Overview | The goal, progress, what is next, the milestones ahead, pinned notes, and the repo in short |
| Roadmap | Phases and milestones, as a path or a timeline |
| Tasks | Everything to do, as a list or a board |
| Notes | What you learned and decided. Pinned notes are read by agents before they start |
| Docs | Plans, specs, decisions and attached files |
| GitHub | Code, pull requests, issues, Actions, releases, discussions, security alerts, insights and the repo's settings |
| Activity | Every change, with Undo |

## Tasks

Type in **Add a task…** and press Enter. `!high` sets the priority, `~s` the size, `due:fri` or `due:3d` the date.

A task can wait for others (*Waits for*), have subtasks, a list of what must be true when it is done, notes, and links to
issues, pull requests and branches. **Ready to start** on Home lists the tasks that wait for nothing.

Progress is never typed in. It is the finished work, weighted by size.

### Let GitHub move them

Put the task's key in the branch name or the pull request. The task's menu copies a branch name or creates the branch.

| On GitHub | The task |
|---|---|
| A branch appears | In Progress |
| A pull request opens | In Review |
| It is merged | Done |
| It is closed without merging | In Progress |
| The linked issue is closed as completed | Done |

Repos are checked every few minutes, and at once with the refresh button. Turn this off per project in the
⋯ menu of the repo’s card on the Overview: *Follow GitHub*.

## Docs

A doc is written where you read it, as in Notion. Type **/** for a block: headings, lists, to-dos, quotes, code, tables,
callouts, steps, toggles, tabs, cards, diagrams, pictures, and the project's live roadmap and task table. The handle
beside a block adds one under it (**+**), or moves it when you drag it (**⋮⋮**); click it to turn the block into another
kind, duplicate it or delete it. Select text for bold, italic, code and links. Markdown shortcuts work too (`## `, `- `,
`[ ] `, `> `, ` ``` `). While the cursor is in a table, a bar above it adds and removes rows and columns.

**Pictures, videos and embeds.** Drop or paste a picture or a video in, or type **/picture**, **/video** or
**/embed**. A picture or video from this computer goes to the GitHub backup, **Google Drive** or **Google Photos**, as you
choose; one you already have in Drive or Photos can be picked there, and a link works too. Google is connected the first
time you use it. What you pick is copied into the project; your own file stays as it is. In Google Photos or Drive the
file is kept there, and the backup only notes where it is. A video is made smaller on this computer first. An embed takes a link: YouTube, Vimeo, Loom, Figma, Google Docs, Sheets, Slides and
Maps, CodePen, or any https page. Drag the sides of a picture, video or embed to make it narrower or wider, and the
bottom of an embed to make it taller. YouTube asks once for permission to play inside DevFlow.

**Diagrams.** Type **/diagram** to draw boxes, arrows, text and sketches right in the page, with everything Excalidraw has.
Arrows attached to boxes follow them. It saves by itself; **Done**, or a click anywhere else, leaves it. Click a diagram to
go on with it. **Tidy up** lays the boxes out again. **Full screen** makes the same board as large as the window, and
**Back to the page** returns it. Agents can read and change the same diagram: what you placed or sketched stays where it is.
A diagram belongs to its doc and isn't listed beside it. It is kept as a picture (an SVG with the drawing inside it), so it shows everywhere a picture does, and
in the dark theme it turns light on dark. One that is still kept as text becomes a drawing the first time you click it.

A new doc starts from its template: its sections, and the blocks each is made of (a table with its columns named,
a to-do list, a callout, the live roadmap), as in the pictures you choose it from.

A doc saves by itself a moment after you stop typing. Each section of a template shows what goes in it until it is
written; if a section the template needs is removed, the doc waits to save until it is back. Underneath, every doc
is still Markdown, so agents and the backup read it as before. Web-page docs keep their HTML editor.

The list of docs beside an open doc can be hidden with the button at its top, to give the doc the room. The same button
brings it back, and DevFlow remembers which you chose.

From a doc's menu you can download it as one HTML file, print it or save it as PDF, bring back an earlier version, or
publish it to the project's repo as a pull request. Other files (images, PDF, CSV, text, up to 5 MB) can be attached.

## Search

⌘K (Ctrl+K), `/` or **Search** in the sidebar opens the search in a window. It looks through names and text: projects,
tasks (also by key, like `REL-7`), milestones, phases, folders, docs, notes, snippets, notifications, approvals, settings and
commands, and what DevFlow has of each project's issues, pull requests, branches, commits and releases. From three letters on it
also asks GitHub (your issues, pull requests and repos) and the Google services you connected: mail, files, the calendars
you show and contacts. Pick a kind at the top to see only that. It searches the open workspace; the text inside attached files
isn't searched.

## Notes

A note shows its headings and lists as you write them. Type `- ` for bullets, `1. ` for numbers, `[] ` for a checklist,
`# ` to `### ` for headings, `> ` for a quote, ` ``` ` for code and `---` for a line, or type `/` and pick, which also has
tables. Select some words to make them bold, a link, or turn the block into another kind. Checkboxes can be ticked
without opening the editor.

**Make tasks**, at the top of an open note and on the card of one that has a list, turns it into tasks. A note without a
list becomes one task, described by its text. A heading becomes a task and the list under it its
subtasks; a list before any heading belongs to the note's title; without either, each item is a task. A window shows
them first: rename, leave out or add some, set priority, size, due date and time, and drag the six dots to put them in
order. Dragging sideways makes a row a subtask or a task (the arrow keys do the same when the dots have the focus).
What is ticked in the note is made as done. One Undo takes them all away; the note stays as it is.

## Folders

A project's notes and docs can be kept in folders, and folders in folders. **New folder** is beside the line that adds a
note or a doc. The Notes and Docs tabs share the folders: open one on either tab and it stays open when you switch, each
tab showing its own notes or docs in it. **Move to folder…** in a note's or doc's menu puts it somewhere else, and a
folder's menu renames it, moves it or puts it in Trash with everything in it.

## Your GitHub account

**GitHub** in the sidebar, below your projects, is your own account, a page for each part: your
notifications, the pull requests and issues that involve you in every repo, a search of all of GitHub, your profile with its pins and
contributions, your repositories, stars, gists, project boards, packages, organizations, the people you follow, and
**Account** for your details, emails and status. Hide the ones you don't need from their ⋯ menu. Edit your profile, status and links, write
gists, change a repo's settings from its ⋯ menu, or turn a repo into a DevFlow project.

A project board opens in DevFlow: drag a card to another column, or add an issue, a pull request or a draft to it.

In a project's **GitHub** tab, **Security** lists vulnerable dependencies, code scanning and leaked secrets, **Discussions**
opens them with their answers, and **Settings** has who may work in the repo, the rules of a branch, and Actions variables. A
secret's value can only be set on GitHub. A pull request that still waits for checks can be set to merge when they pass.

Pins, keys, password, billing and github.com's own preferences can only be changed on GitHub; **Account** links
to each. If something says your sign-in doesn't allow it yet, sign in to GitHub again.

## Your sidebar

The pencil at the top of the sidebar turns on editing. Right-clicking something in it, Settings → Appearance and ⌘K get
you there too.

- Drag pages and projects by their dots, or focus the dots and press ↑ ↓. They can go in any group.
- Add, rename, move and remove groups. Click a group's name outside editing to fold it.
- Rename pages, and hide what you don't use. Hidden things wait at the bottom while editing.
- **Reset** brings back the original.

It is remembered in this browser only, like the sidebar's width.

## Notifications

The bell at the top of the sidebar lists what DevFlow told you, by day: agents asking for approval or handing a task over,
tasks and milestones coming due, reviews and mentions from your GitHub inbox, pull requests merged or failing in your
projects' repos, events about to start, new mail, comments on Drive files. Open one to go to it; it is then read. The
number on the toolbar icon counts what is unread.

Choose what you hear about under Settings → **Notifications**:

- One switch for everything, with popups, sound, the toolbar number and quiet hours beside it. Pick the popup's
  sound: your system's own, one of DevFlow's (Chime, Ping, Pop, Bell, Soft), or your own: **Add your own…** takes an
  audio file (MP3, WAV, OGG, M4A, up to 10 MB), and you drag the edges on its waveform to pick the part that plays (up to
  8 seconds) and set how loud. Press ▶ to hear it (in the list too, before you pick), ✎ to change it. Your own sounds go into the backup (`sounds/`), so
  every computer you sign in on has them.
- A card each for DevFlow, GitHub and Google, with its own switch.
- For each kind: **Off**, **Listed** (only behind the bell) or **Popup** (your system's notification too).
- **Quiet hours**: no popups then, on the days you pick. They are still listed.
- How early you hear about due dates and events, and which new mail counts, sit at the end of their card.
- Mute a project there, or with **Mute notifications** in its ⋯ menu.

These settings are in your backup, so every computer uses them. What was sent stays on each computer for 30 days.

With more than one workspace, the bell lists all of them. Each notification shows which workspace it is for, a filter
shows one workspace, and opening one from another workspace switches to it. The toolbar number counts every workspace,
and a dot on the workspace name in the sidebar means something unread is waiting in another one. Each workspace has
its own settings. When two workspaces use the same GitHub or Google account, you are told once, not twice.

## The toolbar popup

The popup is the whole app in a small window: open tasks, change them, work in a project, write notes and docs,
copy snippets, read your GitHub and Google pages, all without leaving the page you are on.

- It opens on the page you left it on; **Home** is the same dashboard as in the app.
- ☰ at the top left opens the menu with every page. ⤢ at the top right opens the page you are on in a tab.
- Picking a file and signing in to GitHub or Google move to a tab: the popup closes when another window takes the
  focus. Pasting or dropping a file works in the popup.

## Catch things anywhere

- In the app, the popup or the side panel: **New task** on Home, or ⌘K.
- Right-click a page, some selected text or a link → **Add to DevFlow**.
- On an issue, pull request, branch, commit or repo on github.com, the same command adds it as a task, a link or a project.

**Tasks**, **Docs** and **Notes** in the sidebar list everything, in a project or not. To see what still has no project, choose
**No project** at the top. Pick a project for it there and it moves.

## Databases

Open **Database** below Google in the Chrome extension. Choose **MySQL**, **PostgreSQL**, **MongoDB** or **SQLite**.
**All connections** also supports MariaDB. For a local build, run `npm ci --prefix packages/devflow-chrome-mcp` then
`node packages/devflow-chrome-mcp/bin/devflow-mcp.js install --no-claude` from the repository root and reload the extension.

For **SQLite**, use Node.js 22.13 or newer. Click **Select file**, choose an existing local database and click **Test**.
Open the file to browse tables, edit rows with primary keys or run one SQL statement at a time.

For **MongoDB**, enter a host and port (default 27017), plus credentials if needed. The authentication database
defaults to admin. Use a trusted local network connection. This form does not support TLS or SRV connection strings.
Pick a database and collection, filter with Extended JSON, add or edit documents, or confirm deletion.

The following server tools work with MySQL, MariaDB and PostgreSQL on your computer or network, wherever
they run: WampServer, XAMPP, a Docker container or a service. A browser can't connect to a database, so it uses the same
helper as your agents: if the page asks for it, run the command it shows once, then press **Check again**. After an
update of DevFlow that adds to the helper, run it again.

The page lists what it finds on the usual ports, in Docker (with the user and password the container was started with)
and in WampServer's settings. **Add** saves one, **Add all running** saves them all, and **Add server** takes any
address. A stopped container can be started from here. Servers and their passwords stay on this computer: they are never
in your backup.

Open a server to see its databases on the left and the open one on the right: its tables, a table's rows (100 a page,
sorted by any column on the server), its columns and indexes, and **SQL** to run statements: all of them, or only the
part you selected, with Ctrl+Enter, each result as a table you can download as CSV. Click a row to change it, set a
value to NULL, or delete it; **Add row** adds one, leaving the columns the server fills in to the server. Rows can be
changed only in tables with a primary key. A database's and a table's ⋯ menus make and drop databases, start a new table
in SQL, and empty or drop a table, each after asking. System databases are hidden until you show them.

## Agents

Run the command from Settings → AI agents once, then restart your agent. Ask it things like:

- "Plan this project in DevFlow."
- "Take the next task."
- "Hand this off" at the end of a session, and "continue DF-12" in the next one.
- "Write a spec for offline mode in DevFlow."

Agents change your plan, notes and docs freely; all of it is in Activity, with Undo. Before they change a project's
GitHub repo, they ask. Read the request under **Approvals** and choose **Allow once**, **Allow this kind for 1 hour** or
**Deny**. Merging, deleting and committing to the default branch ask every time.

This covers DevFlow's tools. An agent that can run `git` or `gh` itself doesn't need them.

## Keys

| Key | |
|---|---|
| ⌘K / Ctrl+K | Search, go anywhere, run a command |
| `[` | Collapse or expand the sidebar |
| Esc | Close the pane or dialog |
| ⌘↵ | Save a note |
| Alt+Shift+D | Open the popup from any page |

## Syncing and storage

DevFlow sends your changes to the backup together, once every 15 minutes, and only when something changed. Choose another
time in **Settings → Backup → Sync every**. It also syncs when Chrome opens, and sends what is waiting when you close
DevFlow or Chrome. If Chrome closes too fast, your changes are safe on this computer and go when you open it again.
At the bottom of the sidebar you see when it was last backed up, the time left until the next sync (brighter while
changes of yours are waiting), and a button that syncs now.

Files you just attached don't wait, nor do due dates when DevFlow keeps them in Google Calendar.

**Settings → Backup** lists what is waiting to be sent and the latest backups, also from your other computers. Each backup
names what changed in it; open it to see every change on GitHub.
**Settings → Storage** shows what is left on this computer, in the GitHub backup and in your Google account, what takes
the space, and your largest files.

## The desktop app and the extension together

With both on one computer, what you change in one shows up in the other right away: projects, tasks, notes, docs and files,
folders, snippets, statuses, notification settings and workspaces. It goes straight between them on your computer, not
through GitHub. One sign-in to GitHub or Google counts for both, and so does signing out.

If one is closed, it gets what it missed when it opens. If you changed the same text in both meanwhile, the later change is
used and the other waits under **Settings → Backup → Changed in two places**.

While both are open, the app does the GitHub backup for both, as often as you set under **Sync every**.

**Settings → Backup → On this computer** says whether they are connected. If not: open Chrome, and reload DevFlow on
`chrome://extensions` after an update. The sidebar's layout, the theme and undo belong to each one. Linux only for now.

## When something is wrong

- **"Changed in two places"** in Settings: the same field was edited on two computers. Pick the one to keep.
- **Backup paused**: the backup repo is public. Make it private again.
- **A repo is missing from the list**: for an organisation, an owner may have to approve DevFlow. You can also type its name.
