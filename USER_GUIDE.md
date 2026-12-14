# DevFlow user guide

DevFlow is a workspace for developers that lives in Chrome: tasks, projects, bugs, milestones, notes, snippets and
time tracking. Your data is stored in the browser first. Connect a GitHub repo to back it up, use it on other
computers, share it with a team, and let AI agents work in it.

## Open DevFlow

- **Toolbar popup** (click the DevFlow icon, or press **Alt+Shift+D**): a small app of its own, so day-to-day work never
  needs the full page. Capture a task to Inbox, Today or any project (with the current page linked); five tabs along
  the bottom: **Today** (overdue, today, next 7 days), **Inbox** (sort into Today or a project, mark sorted, trash),
  **Projects** (progress, tasks and bugs of each, status, linked repo), **Code** (linked GitHub repos, their issues,
  PRs and commits; turn an issue into a task) and **Notes** (search, write, autosave). Open any task to change its
  status, priority, due date, project, notes and subtasks, or start a timer / 25-minute focus. The header switches
  workspace, searches everything (**/**), syncs with GitHub now, and opens the side panel or the full page.
  Keys: **Alt+1…5** switch tabs, **Backspace** goes back.
- **Full page and side panel**: the whole app. In the narrow side panel the sidebar becomes a menu (☰).
- **Right-click** any page, selection or link → *Add to DevFlow Inbox*.

## Find your way around

| Sidebar | What it's for |
|---|---|
| **Today** | Overdue, due today, marked "On Today", and the next 7 days. |
| **Inbox** | Quick captures waiting to be sorted: give each a project, put it on Today, or delete it. |
| **My work** | Everything assigned to you, by status. |
| **Projects** | Each project has Tasks, Board, Bugs, Milestones, Docs and Repo tabs. |
| **Roadmap** | Milestones across all projects, by month. |
| **Bugs** | Every open bug, by severity. |
| **Repositories** | GitHub repos linked to the workspace: open issues and PRs per repo, and recent commits across all of them. **Link repo** adds one (optionally to a project). |
| **Issues & PRs** | One tracker for open issues and pull requests from every linked repo. Filter by kind, repo, "Mine" or text; each shows the task it's linked to, or **+ Task** to create one. |
| **Notes & docs**, **Snippets** | Markdown notes and docs (Write/Preview), and reusable code. |
| **Time**, **Reports** | Timer, 25-minute focus sessions, logged time; weekly progress. |
| **Notifications** | Assignments, @mentions, finished focus sessions, and repo changes waiting for an admin. |
| **Activity** | Every change, by you, teammates, AI agents or the repo. The **Agents** tab lists agent actions with Undo. |
| **Trash**, **Settings** | Restore deleted items; GitHub, sync, team, agents, appearance, data. |

### Keyboard

- **⌘K / Ctrl+K** or **/**: search everything and run commands ("Sync now", "Go to Roadmap", "Create task …").
- In any "Add a task" field: `!high` or `!urgent` sets priority, `@login` assigns, `due:fri`, `due:tomorrow` or
  `due:2026-12-24` sets the due date.
- **Esc** closes the detail pane, dialogs and the palette.

## Tasks

- Click a task to open its detail pane: status, priority, due date, **On Today**, project, milestone, assignees,
  links, description, subtasks, time, comments and history.
- **Links**: choose **+ Link**. If the task's project is linked to a GitHub repo, type to search its open issues and
  pull requests (by title or `#number`). You can also paste `owner/repo#12` or any URL.
- On a project's **Repo** tab, turn an issue into a task in one click.
- **Comments**: type `@` to mention a teammate; they get a notification after their next sync.
- Every change shows a toast with **Undo**. Deleted items go to **Trash**.

## Time and focus

Start a timer from a task's detail pane (▶), the popup, or the Time page. In the popup a task's timer works like a
stopwatch: **Pause** and **Resume** keep adding to the same counter, and only **Reset** (↺) sets it back to 0:00 (the
time already tracked stays in your reports). **Focus…** runs a focus session of 15, 25, 45, 60 or any number of minutes:
it counts down, ends by itself, logs exactly that long and sends a notification, even when DevFlow isn't open. The
notification offers **Focus on next** (the most pressing task on Today) or **+5 minutes**.

## Back up to GitHub

1. **Settings → GitHub account**: create a
   [fine-grained token](https://github.com/settings/personal-access-tokens/new) that can access your data repo,
   with *Contents: Read and write*. Add *Issues* and *Pull requests: Read* on any code repos you want to link to
   projects. Paste it and choose **Connect GitHub**. The token stays on this computer and is never synced.
2. **Settings → Backup & sync**: create an empty **private** repo on GitHub (for example `you/devflow-data`) and
   connect it.

From then on DevFlow syncs a few seconds after each change, on the schedule you pick, and when you choose
**Sync now** (sidebar status, ⌘K, or the Sync page). The repo holds readable files: one per task, note or project.

### When sync needs you

Open **Sync** from the status line at the bottom of the sidebar.

- **Conflicts**: you and someone else changed the *same field* of the same item before syncing. Pick "Keep yours" or
  "Use theirs". Changes to *different* fields merge on their own.
- **Rejected changes**: edits made directly in the repo that DevFlow didn't apply. Either the file didn't match the
  format (its content is shown so nothing is lost), or the person who made it isn't allowed to (see roles below).
  An admin can **Accept** a held-back change.

## Work as a team

1. Connect the workspace to a repo (above), then add teammates as **collaborators** on that repo in GitHub.
2. **Settings → Team**: add them by GitHub username (or import the repo's collaborators) and choose a role:
   - **Viewer** reads everything.
   - **Member** creates and edits.
   - **Admin** also manages the team and workspace settings.
3. Each teammate installs DevFlow, connects their own GitHub token, and connects the same repo. They get the same
   workspace.

Roles are enforced by DevFlow, including for edits made directly in the repo: a viewer's change is held back for
an admin. GitHub's own repo access is the hard limit, so only give write access to people you trust with the data.

## Use AI agents

An agent can do anything you can.

- **Connect it (recommended).** Open **Settings → AI agents** and copy the command shown there. It looks like
  `npx devflow-chrome-mcp install --extension-id …`. Run it once in a terminal; it needs Node.js. Then choose
  **Check again** and restart your agent. Claude Code is set up automatically; for Codex, Cursor and others
  the command prints the line to add. Your agent now has DevFlow tools, so you can just ask: "add a DevFlow
  task to review the login PR, due Friday". The panel shows **Connected** while an agent is using DevFlow.
  Chrome has to be open, but DevFlow's tab doesn't.
- **In the browser.** Agents with a browser tool (for example Chrome DevTools MCP) can open DevFlow's page and
  call `await devflow.help()`.
- **Through the repo.** Any coding agent can edit the data repo. The repo's `AGENTS.md` explains the files, and
  `schema/` has the exact format. DevFlow checks and pulls the change on the next sync.

Every agent action appears under **Activity → Agents** with **Undo**. In **Settings → AI agents** you can require
your approval before an agent deletes anything.

## Your data

- **Settings → Data → Export JSON** downloads this workspace as one file.
- **Import JSON** adds records from an export, or from an old v0.1 backup. Items that already exist are only
  replaced when the imported copy is newer. Nothing is deleted, and the import can be undone.
- The first time you open this version, data from v0.1 is copied over automatically. The old data is left in
  place as a safety net.
- Keep exports private: they contain your projects and tasks.

## Report a problem or help out

- Report bugs and ideas in the repository's
  [GitHub Issues](https://github.com/rokyh459/dev-flow-chrome-extenction/issues). Include the page, the steps,
  what you expected and what happened, and your Chrome version. Never attach exports, tokens or private repo
  names.
- To build DevFlow yourself, follow the README: `npm install`, `npm run build:extension`, then load
  `dist-extension/` from `chrome://extensions` with Developer mode on.
