# User guide

## Start

Open DevFlow and sign in with GitHub: copy the code, approve it on the page that opens, and come back. You can paste a
token instead (a classic token with the `repo` scope). DevFlow then creates a private repo, `devflow-backup`, on your
account and keeps everything in it. On another computer, sign in and it is all there.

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

**Designed** docs are made of blocks: callouts, numbers, timelines, steps, comparisons, checklists, diagrams, and the
project's live roadmap. Pick a template, and use **Insert** while editing. Problems are named above the editor; a doc
saves once they are fixed. **Markdown** docs are plain text.

From a doc's menu you can download it as one HTML file, print it or save it as PDF, bring back an earlier version, or
publish it to the project's repo as a pull request. Other files (images, PDF, CSV, text, up to 5 MB) can be attached.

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

## Catch things anywhere

- The toolbar popup: type and press Enter. It can keep the address of the page you are on.
- Right-click a page, some selected text or a link → **Add to DevFlow**.
- On an issue, pull request, branch, commit or repo on github.com, the same command adds it as a task, a link or a project.

**Tasks**, **Docs** and **Notes** in the sidebar list everything, in a project or not. To see what still has no project, choose
**No project** at the top. Pick a project for it there and it moves.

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

## When something is wrong

- **"Changed in two places"** in Settings: the same field was edited on two computers. Pick the one to keep.
- **Backup paused**: the backup repo is public. Make it private again.
- **A repo is missing from the list**: for an organisation, an owner may have to approve DevFlow. You can also type its name.
