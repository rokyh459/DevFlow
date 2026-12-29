# User guide

## Start

Open DevFlow and sign in with GitHub: copy the code, approve it on the page that opens, and come back. You can paste a
token instead (a classic token with the `repo` scope). DevFlow then creates a private repo, `devflow-backup`, on your
account and keeps everything in it. On another computer, sign in and it is all there.

## Workspaces

Keep work and personal projects apart, or one client from another: each workspace has its own projects, tasks, notes
and docs, its own GitHub and Google sign-ins, and its own backup repo. Click the name at the top of the sidebar to
switch, or choose **New workspace…** or **Connect existing workspace…**. A new workspace opens on its own sign-in screen. There you can sign in with
another GitHub account, or use the account of a workspace you already have.

If that account has no DevFlow backup repo yet, DevFlow creates one, `devflow-backup-<name>`, without asking. If it
already has one, DevFlow asks where the new workspace should back up: in that repo, on a branch of its own
(`workspace/<name>`), or in a new private repo. Sharing a repo changes nothing for the workspace already in it: its
backup stays on the repo's main branch, exactly as before, and the two never touch each other's files.

The same screen also offers the account's DevFlow backups that no workspace on this computer uses, to restore one
instead.

**Workspaces you already have** come to this computer in two ways:

- **When you sign in**, or sign in again, DevFlow looks for the account's other workspaces in its backup repos and
  brings them in by itself. One you deleted here stays away until you connect it.
- **Connect existing workspace…** brings in one from any GitHub account. Choose an account you use here already, or
  **Another GitHub account**: DevFlow then asks you to sign in to it, and lists its workspaces to pick from. They stay
  signed in with that account and back up there; your other workspaces keep their own sign-ins. When a name is taken,
  the account is added to it, as in "Personal (bob)".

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
every task's number. When the repo has open issues, you can turn the ones you want into tasks. To move a project to
another repo, choose **Connect a different repo…** in the ⋯ menu of the repo's card on the Overview.

A project can have a **logo**: choose or drop a picture in **New project**, or later in **Edit project…** in the page's
menu. It is made small and kept with the project, so it is in the backup too. Its colour shows behind a
see-through logo. Without a logo, the key is shown.

Right-click a project in the sidebar, or open the ⋯ menu on its card or page, to **pin** it or **change its status**.
Pinned projects stay at the top of the sidebar's projects and of the Projects page. A project that is Done leaves the
sidebar; it is on the Projects page under **All**.

| Tab | What it is for |
|---|---|
| Overview | The goal, progress, what is next, the milestones ahead, pinned notes, and the repo in short |
| Roadmap | Phases and milestones, as a path or a timeline |
| Tasks | Everything to do, as a list or a board |
| Notes | What you learned and decided. Pinned notes are read by agents before they start |
| Docs | Plans, specs, decisions and attached files |
| Folder | The project's folder on this computer: what has changed in it, a map of its code, your editor and terminal, branches and worktrees |
| GitHub | Code, pull requests, issues, Actions, releases, discussions, security alerts, insights and the repo's settings |
| Activity | Every change, with Undo |

## Tasks

Type in **Add a task…** and press Enter. Some words set more than the title, and DevFlow suggests them as you type:
`!high` the priority, `~s` the size, `#label` a label, `@KEY` or `@name` the project, `due:fri`, `due:3d` or a date the day,
`at:15:00` or `at:3pm` the time, and `every:week` or `every:2w` how often it comes back.

**Repeats** in an open task makes it come back: finishing it makes the next one, with its next date. Reopening it takes that
one away again. A finished task that is reopened goes back to the status it had.

**Phase** and **Milestone** say where a task is on the roadmap, when you add it and in the open task. A task is in a phase through
its milestone: choosing a phase puts it in the first milestone there that isn’t completed, which you can then change.

In a project, drag tasks to put them in order (or **Move up** and **Move down** in a task's menu), in the list and on the
board. In an open milestone, drag its tasks the same way, or click the six dots of one to move it. Every board column has its own **Add**. Tick the boxes of several tasks to change, move, download or
delete them together; Shift-click takes all in between. **Copy list** copies their titles as a numbered list. Every list has these boxes, in every view. The bookmark beside it keeps the
search and filters that are on under a name.

A task can wait for others (*Waits for*), have subtasks, a list of what must be true when it is done, notes, and links to
issues, pull requests and branches. **Ready to start** on Home lists the tasks that wait for nothing. **Before lunch** and **After lunch** beside
**Done today** each open a window: tick tasks of any project, the latest on top, and copy them as a numbered list. **Open**,
**Completed** and **All** say which tasks are listed. The round arrow in the list starts it over.

Progress is never typed in. It is the finished work, weighted by size.

### How long they take

DevFlow notes when a task first goes from Backlog or Todo to In Progress, or straight to In Review. An open task says when it
**Started**, a finished one what it **Took**, by the clock with nights and weekends. **Time taken** at the bottom of Home puts the
usual time of each size beside what that size is meant to be. For older tasks the start comes from Activity; without one there, they
show no time. There is no timer to start or stop.

### From a failed check

In a project's **GitHub → Actions**, open a failed run and press **Make a task** on the job that failed. The form has the links and the
end of the log, up to the error. Look it over: what is in it goes in your backup. Once made, the button opens that task.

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

**ER diagrams.** Type **/** in a doc and choose **ER diagram** to plan a data model: start from a small example, write it yourself, or
bring in the tables of a database you connected. A doc can hold several, between its words. In the doc you see the drawing; point at
it for **Edit here** or **Full screen**, or click it to open it as you last did. The arrow, **Done** or Esc returns to the doc, and **Minimize into the doc** keeps it open there, between your words; it opens that way next time. An ER diagram doc you made in 0.29 is now an ordinary doc with the diagram in it.
The text is on the left and the drawing on the right; **Code**, **Both** and
**Diagram** choose what you see, and the line between them can be dragged. So can the left edge of the panel that a table opens; a double click puts it back. Change either and the other follows, with one
undo (Ctrl or ⌘ Z in the text) for both.

```
users [color: blue] {
  id uuid pk
  email string unique
  name string null
}
posts.author_id > users.id
```

A column is a name, a type, then `pk`, `fk`, `unique` or `null`. Relations are `>` many to one, `<` one to many, `-` one to
one and `<>` many to many. It is the syntax of [Eraser](https://eraser.io), so text can be pasted between the two; `unique`,
`null` and `fk` are DevFlow's own additions. On the drawing, double-click empty space to add a table, drag tables where you
want them, pull a line from either end of a column to another table, or click a table to change its name, colour, columns and
relations. **From a database** brings in tables (their structure, never rows), **Make tasks** makes one task per table, and
**Export** gives SQL for PostgreSQL, MySQL or SQLite, a picture, or the text. Agents can read and change the same diagram.

A new doc starts from its template: its sections, and the blocks each is made of (a table with its columns named,
a to-do list, a callout, the live roadmap), as in the pictures you choose it from.

A doc saves by itself a moment after you stop typing. Each section of a template shows what goes in it until it is
written; if a section the template needs is removed, the doc waits to save until it is back. Underneath, every doc
is still Markdown, so agents and the backup read it as before. Web-page docs keep their HTML editor.

The list of docs beside an open doc can be hidden with the button at its top, to give the doc the room. The same button
brings it back, and DevFlow remembers which you chose.

From a doc's menu you can download it (Markdown, Word, PDF, web page, plain text), print it, bring back an earlier version, or
publish it to the project's repo as a pull request. Other files (images, PDF, CSV, text, up to 5 MB in the
GitHub backup, 20 MB in Google Drive) can be attached.

## Links between things

Type `[[` in a note or doc and pick a task, doc or note: the link keeps working when that moves to another project. A task's
key in a text, like `REL-7`, is a link to the task by itself.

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

**Earlier versions** in a note's menu lists the ones in your backup, to read or bring back, as for docs.

## Your routine

**Routine → Today** in the sidebar is where you check things off, by part of the day. Click the circle when something is
done. For an amount or a time, use − and + or click the number to type one; **Slipped** is for something you wanted to
avoid; a number is saved when you leave its field. The menu of a habit skips it for the day, with a reason if you like,
or adds a note. The arrows beside the title go to days gone by, to look or to correct them. **Home** and the toolbar
popup show what is left too.

**Day**, **Week** and **Month** beside the title show more at once. The arrows, or ← → on the keyboard, go a day, week or
month further; click the date to jump anywhere. Both look like
the calendar: Week has the hours, Month a day in each square, with your routines, planned tasks and Google events. A check means done.
Click anywhere in a day to open it.

**One day that is different.** Open the day, then the **⋯** menu of a routine:

- **Change only this day** gives the day its own copy to edit. **Leave out this day** skips it, and **Put back** undoes that.
- **+** on a day, or **Add a routine for this day only**, makes one for that day alone.

The flame is how many times in a row you did it. Click a habit for its history: streaks, how often you kept it up, a
month where you can open and correct any day, and the year. **Strength** grows each time and drops only a little for a
miss, so one bad day doesn't undo months.

**Routine → Routines** holds what you do every day. A routine is a few habits you do together, in order,
like your morning; without habits it is time you keep free, like lunch. A habit can also be on its own.

- **Templates** has routines to start from, for weekdays, for the weekend or for both, and for the morning, afternoon, evening or a
  **full day**. A full day has several blocks, and each becomes a routine of its own. Untick what you don't want; one Undo
  takes all of it back. If something is there at the same time, you can keep it only on the other days.
- **New template** makes your own, empty or from the weekdays or weekend you have now. **Save as template** in a routine's menu does
  it for one routine.
- A habit is **checked off**, or measured by an **amount** (8 glasses), by **time** (15 minutes), as something to **avoid**
  (at most 2 cups), or as a **number** you write down (your weight).
- **Repeats** says when: **Once, on a date** for something on the 13th of next month, every day, weekdays, the weekend, chosen days of
  the week, every few days, every month on a date or on a weekday, or a few times a week or month on any day. A habit in a
  routine has the routine's days unless you give it its own, so one step can be for a single date.
- **More options** has the rest: every how many weeks or months, when it starts and ends, days to leave out, and extra days. For a habit
  also its routine and what checks it.
- **Weekdays** and **Weekend** at the top of the page show the routines as they are on those days, and new ones are for the days you
  look at. The button **Weekend: Sat, Sun** changes which days are your weekend, and can move what you have along.
- A routine for every day can have **Other times at the weekend**. For different habits, make one for weekdays and one for the weekend.
- Everything has a **from** and a **to**. In a routine each habit starts when the one before it ends, so they all move along
  with the routine. Choose **Set time** for a habit that has to start at its own time.
- Changing a habit never changes the days gone by: they keep what was asked of them.
- **Checked by** lets a habit check itself: by **finished tasks**, by **focus time** or by **GitHub**. Give the habit a project
  to count only that project's tasks or focus time. What you set yourself always stays; the menu in Today hands
  it back. GitHub counts everything your profile shows, and decides which day a contribution belongs to.
- **Show in Google Calendar** in a routine's form keeps it as a repeating event in DevFlow's own calendar, so your phone has it too.
  It needs a time and fixed days. Changes go from DevFlow to Google only; a routine you move for one day stays put there.
  Settings → Routine shows how it went.
- The menu of a routine or a habit pauses it, until a day or until you resume it, moves it up or down, archives it or puts
  it in Trash. You can also drag it. Archived ones wait at the bottom, and time in the archive counts as a pause.

**The plan** is beside your habits in Today, or under **Plan** where there is no room for both. It shows the day's hours with your
routines, the blocks you plan, and your Google Calendar events when that is connected.

- Drag a task from **Worth doing** to a time, or press its + for the next free time. **Plan time** makes a block for anything;
  clicking an empty hour does too. Any task's menu has **Plan time for it**, also for another day.
- Drag a block to move it, or its bottom edge to make it longer. With the keyboard: ↑ ↓ move it, with Shift they change its
  length, Delete takes it off the plan. Click it to type a time, move it to another day or start the focus timer.
- Moving a routine changes that day only, and its reminder moves along.
- The line on top holds what you planned against the hours you have. An amber edge marks things at the same time.
- What you didn't finish is asked about the next day: today, another day, or drop it. Tasks stay in their project either way.
- Time you held in Google for a task shows once, as its block. Planning here doesn't write to Google.

The arrow beside the title goes to days to come, to plan them.

**Start** on a routine in Today takes you through it one habit at a time: do it, then **Done**, **Skip** (not today) or
**Not now** (leave it open and go on). A habit that takes time has a timer you can pause. The bars at the top go to any step. Leave whenever you
like: **Resume** goes on where you were.

**Reminders.** A routine or a habit with a time can remind you when it starts, or up to an hour before; choose it in its
form. A routine reminds you once, not for each habit in it. The popup has **Start** or **Done**, and **Later** to hear about it again in a
while (the desktop app's popups have no buttons). In the evening DevFlow also tells you about a streak of three days or more that still ends with today. Chrome or the
desktop app has to be running.

**The focus timer** counts down a round of work, then a break. Start it with **Focus** in Today, from the menu of a task,
or from the search. It stays in the corner of every page and in the popup, and goes on when you close DevFlow or Chrome. Work of a minute or more is written down for
its day, and for a habit measured by time it counts towards it. The timer belongs to the computer, and to the app or the
extension, that you started it in.

**Routine → Journal** has a page for each day and each week. Note your mood and energy, answer a few questions and write freely; it
saves as you write. On top is what you answered last time to the last question, like what was to matter today. Beside it are a month
that colours each day by its mood (click a day to go to it) and what happened: habits, finished tasks and focus time, and for a week
what slipped. On today's page you can also move what is still open to another day. Your other entries are below, with a search.
Reminders to look back are off until you turn them on in Settings → Routine, where you also change the questions.

Your journal is in your backup repo with the rest, so whoever can read that repo can read it. DevFlow never gives it to agents, but an
agent with its own access to the repo could open it there. That is also why the journal takes no pictures or files.

**Routine → Insights** shows how it goes over 4 weeks, 3 months or a year: how much you kept up, by habit and by weekday, focus
time by project, your numbers over time, and your mood beside what you did. **Export CSV** gives every habit on every day, for a
spreadsheet.

**Agents** can read your habits, routines, templates and plan for any day, record what you tell them you did, and add, change,
reorder, pause, archive, delete and restore any routine or habit. Each change can be undone. Showing a routine in Google Calendar is
yours to turn on.
They can't read your journal, and they can't put a routine in Google Calendar.

**Settings → Routine** says when your day ends (03:00 unless you change it), when the week and each part of the day start, which days are your weekend,
what a streak forgives, how long **Later** is, the lengths of the focus timer, the hours you plan, what happens with
unfinished work, and what the journal asks. Each workspace has its own routine and settings, and both are in its backup.

## Folders

A project's notes and docs can be kept in folders, and folders in folders. **New folder** is beside the line that adds a
note or a doc. The Notes and Docs tabs share the folders: open one on either tab and it stays open when you switch, each
tab showing its own notes or docs in it. **Move to folder…** in a note's or doc's menu puts it somewhere else, and a
folder's menu renames it, moves it or puts it in Trash with everything in it.

## Where a file is kept

Every attached file carries a tiny icon for where it is kept: the GitHub backup, Google Drive or Google Photos. It is in
the docs list, beside an open doc, in search and Trash, on a file in the text of a doc or note, and in the corner of a
picture or video. Point at the icon to read it in words; on a picture or video, click it to move the file somewhere else.

## Docs that follow a file on your computer

**Listen to files and folders** in Docs adds files and whole folders from your computer and remembers where they came from. Tick
as many as you like, also in different folders. This needs the helper
that also opens a project's folder. A doc or folder that is already there can listen too: **Listen to a file…** or **Listen to a folder…**
in its menu.

When something changes, a bar over the doc or folder says so, and nothing happens until you decide:

- **Apply** takes the change. If the doc was changed in DevFlow, the button is **Update file** and writes it to your computer.
- **Decline** leaves both as they are. DevFlow asks again at the next change.
- **Review** shows what is different. In a folder you can decide file by file.
- Changed on both sides: other lines are put together by themselves. For the same line you choose one, the other or both.

Each of your computers has its own link, so the file can be in another place on each. A file deleted on your computer only moves its doc to
the Trash, and DevFlow never deletes a file on your computer. **Source…** in the menu shows where it listens and has **Stop listening**.
There you also choose how often it is checked, from every 5 seconds to every hour, or only when you press **Check now**.
Files over 5 MB, hidden files and `node_modules` are left out, and a folder can have 500 files.

## Your GitHub account

**GitHub** in the sidebar, below your projects, is your own account, a page for each part: your
notifications, the pull requests and issues that involve you in every repo, a search of all of GitHub, your profile with its pins and
contributions, your repositories, stars, gists, project boards, packages, organizations, the people you follow, and
**Account** for your details, emails and status. Hide the ones you don't need from their ⋯ menu. Edit your profile, status and links, write
gists, change a repo's settings from its ⋯ menu, or turn a repo into a DevFlow project.

A project board opens in DevFlow: drag a card to another column, or add an issue, a pull request or a draft to it.

In a project's **GitHub** tab, **Security** lists vulnerable dependencies, code scanning and leaked secrets, **Discussions**
opens them with their answers, and **Settings** has the repo's description, features and visibility, who may work in it, the rules of a branch, and Actions variables. A
secret's value can only be set on GitHub. A pull request that still waits for checks can be set to merge when they pass.

Pins, keys, password, billing and github.com's own preferences can only be changed on GitHub; **Account** links
to each. If something says your sign-in doesn't allow it yet, sign in to GitHub again.

## Colours

Settings → Appearance has light, dark or your system's choice, and six **colour themes**: Blue, Violet, Emerald, Amber,
Crimson and Onyx (black and white). Each works in light and dark, and docs follow it too. It is remembered in this
browser only.

## Your sidebar

Drag a page, a project or a group's name to where you want it; Esc puts it back. Pinned projects stay above the others.
With more than five projects, the rest wait behind **Show more**; the open one and the pinned ones always show.

For everything else, the pencil at the top of the sidebar turns on editing. Right-clicking something in it, Settings → Appearance and ⌘K get
you there too.

- Move pages and projects by their dots (this is the way on a touch screen), or focus the dots and press ↑ ↓. They can go in any group.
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
  8 seconds) and set how loud. Press ▶ to hear it (in the list too, before you pick), ✎ to change it. **Add many or a folder…** takes
  any number of audio files, or a folder with the folders in it: each is named after its file and plays from its start,
  up to 8 seconds. Files you already added are skipped, and Undo takes the whole import back. Your own sounds go into the backup (`sounds/`), so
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

- It opens on the page you left it on; **Home** is the same dashboard as in the app. The buttons at the top right go to Home
  and to your projects.
- ☰ at the top left opens the menu with every page. ⤢ at the top right opens the page you are on in a tab.
- Picking a file and signing in to GitHub or Google move to a tab: the popup closes when another window takes the
  focus. Pasting or dropping a file works in the popup.

## Catch things anywhere

- In the app, the popup or the side panel: **New task** on Home, or ⌘K.
- Right-click a page, some selected text or a link → **Add to DevFlow**.
- On an issue, pull request, branch, commit or repo on github.com, the same command adds it as a task, a link or a project.

**Tasks**, **Docs** and **Notes** in the sidebar list everything, in a project or not. To see what still has no project, choose
**No project** at the top. Pick a project for it there and it moves.

### Look back on a week

**Weekly review** at the bottom of Home (or C then Shift+E) writes a doc for the week and projects you choose: what shipped, with the time
it took, what is stuck or late, and which pull requests wait. It is a doc like any other, with room for next week's plan. For an earlier
week, what is stuck and waiting is how it stands today, and the doc says so.

### Report a bug on a page

Right-click the page and choose **Report a bug on this page**. DevFlow takes a picture of it and notes its address, your browser and
the window's size. Give it a title, say what happened, and **Add task** makes a task labelled “bug”. Nothing is saved before that:
**Discard** drops it all.

Chrome can't tell what went wrong before you clicked. **Record the bug** loads the page again and collects its errors and failed
requests while you make the bug happen; press **Stop** on the page when it has. Untick what doesn't belong in the task.

- Chrome asks for access to that one site when you record, and DevFlow gives it back when you stop.
- Tokens and passwords in addresses are taken out. The picture and the error texts are saved as they are, so look them over.
- This needs the Chrome extension: the desktop and Android apps have no web pages to right-click.

## A project's folder

The **Folder** tab links a project to its folder on this computer. That is all it needs: no GitHub repo, and not even git. It uses
the same helper as Databases. Press **Choose folder**, open the project's own folder, and **Link** it. Type a
name or a path to find it: the list follows, and Enter opens the first match.

The branch under its name is a list: pick another to **switch** to it, or **New branch…**. Changes you haven't committed come
along. When they would be written over, nothing happens and DevFlow says which files are in the way.

- **Open in** your editor or a **Terminal**. With several installed, pick one under ⋯; it is remembered.
- With git you see the branch, what isn't committed (with the changes, new files too), what isn't pushed, and other worktrees.
  It is read again when you come back to DevFlow.
- **Services** lists the scripts in `package.json` (those of a workspace's packages too) and the containers of the Compose file.
  Start and stop them, open the port they are on, and follow their log, where you can also find lines, open links, clear, stop and restart. A script keeps running when you close the browser, and
  DevFlow stops only the scripts it started. Unlinking the folder stops them.
- **Start work** does it all in one click: starts the containers, waits until they are ready, runs `dev`, and opens the site and your
  editor. A line shows how far it is, and what went wrong with the log beside it. **Cancel** goes no further. Once everything runs the
  button is **Stop work**. With several scripts to choose from, pick one under **⋯ → Start work runs**.
- **Containers** come from a Compose file, in the folder or up to two folders down. **Start all** and **Stop all** are beside their
  heading under Services. Stopping keeps the containers and their data.
  The databases, caches and storage among them are connected and put in the project's **Data** tab by themselves, and **Open data**
  beside a container opens it. This also works for containers you started in a terminal.
- **.env** compares each `.env` (with `.env.local`) to its `.env.example` and names the keys that are missing from either. **Copy**
  gives you the missing lines to paste, without values. DevFlow never reads a value out of these files or changes them.
- **Map** draws how the code hangs together: folders, and arrows to what they import from. Press the arrow on a folder (or double-click it) to see its files,
  click a file for what it uses and what uses it, and press **Show what it affects** for all that a change could reach. **Find** goes
  to a file by name. It reads TypeScript, JavaScript, PHP (Laravel) and Rust (Laravel Rust), again whenever files changed.
  - **Expand all** and **Collapse all**, top right, do that for every folder at once.
  - The panel on the right shows the project's numbers, what is worth a look and the most used files, or the folder or file you
    picked. The last button at the top right hides and shows it.
  - **Problems** lists cycles, files nothing imports, exports nobody uses, and the most used files. Look before you delete: something may
    start a file by a name DevFlow can't see.
  - **Routes** (when there are any) shows each route's handler, its sign-in check, and where the project calls it.
  - **Compare** puts the folder beside another branch or commit: files, imports, routes and cycles that came or went.
  - The map stays on this computer. Nothing in the project is run, and your files and branch aren't touched.
- In a task's ⋯ menu, **Start its branch in the folder** makes the branch and goes to it; what you haven't committed comes along.
  **Start it in a worktree** makes a second folder beside the first (`shop.worktrees/…`), so the first stays as it is. The task
  is then In Progress.
- DevFlow never commits, pushes or throws anything away there. **Unlink the folder** only removes the link.

If the folder is from another GitHub repo than the project's, the page says so, and both keep working. The link is on
this computer only, not in your backup. Agents can ask for one thing: the map (`code_map`), which has names of files, routes and
exports but no code. They can't use anything else here.

## Skills

A skill is a folder with a `SKILL.md` that teaches an agent one kind of task. **Skills**, under Snippets, shows those in the GitHub
repos you connect, as many repos as you like. Agents follow what a skill says, so connect only repos you trust.

- **Connect repo** takes one of your repos or any `owner/name`. Every folder in it with a `SKILL.md` that starts with a `name` and a
  `description` is listed, as a list or as cards. Filter them by repo, project, how their copies stand or what is in them.
- The **branch** beside a repo's name, or a skill's, says where its skills come from. Pick another to see it there. The choice stays: agents
  read that branch, copies are compared with it, and edits are committed to it.
- **Add to project** opens a pull request in the project's repo. To add a skill to a folder on this computer, tell your agent
  “add the ui-design skill”, or use **Copy prompt for an agent**. It writes the files and commits nothing.
- A pull request DevFlow opened for a skill can be merged right there: **Merge…** on the Skills page or beside the skill. **See changes** opens it
  first.
- **In projects** shows how each copy stands: up to date, behind (**Update** opens a pull request), or edited. An edited copy is
  never overwritten: make the change in the skills repo, undo it in the project, then update. It shows what is on the repo's
  default branch, so a copy an agent added appears once you have pushed it.
- **Edit**, **New file** and **New skill** commit to the skills repo, when your account can write to it.

## API requests

**API**, under Data in the sidebar and on a project's Data tab, sends requests to your own server or any other and shows what comes
back. It uses the same helper as Databases, so a server's CORS rules don't get in the way.

It works the way Postman does, and reads and writes Postman's files.

- **Import** takes a Postman collection or environment, an **OpenAPI** or Swagger file or its address, a `.env` file, or a cURL command.
  Paste it, or drop one or more files; it says what it found before anything is saved. A cURL command can also be pasted into the address. In Postman, export a collection as v2.1. Files to send have to be chosen again.
- **Collections** hold folders and requests. ⋯ on one adds to it, runs it, duplicates it or exports it for Postman. Drag to move or
  reorder. **Edit** sets a sign-in, variables and scripts for everything in it.
- The page opens with a request to write in: type an address and press **Send**. **+** beside the open requests starts another.
- **Params** is the address's query as a table: a tick turns one off without losing it. `/:id` in the address gets its own field.
  Params, headers and form fields can be pasted several at once into an empty **Name**, and form data takes files dropped on it.
- **Headers** also lists what is added when it is sent: the sign-in, the kind of body, cookies and DevFlow's own.
- **Auth**: bearer token, basic, API key, OAuth 2.0 (client credentials, password, or a sign-in window with PKCE), JWT, digest and AWS
  Signature. The sign-in window opens only in the browser extension, not in the desktop app.
- **Body**: JSON, form data with files (30 MB together), URL-encoded form, GraphQL, text, XML, HTML or a file.
- Write `{{name}}` anywhere for a **variable**; typing `{{` suggests them. An environment (Local, Staging) has its own values, chosen at
  the top. They win over the collection's, and those win over the variables of every environment. `{{$guid}}`, `{{$timestamp}}`,
  `{{$randomEmail}}` and the like are made up each time.
- **Variables** opens them all: each environment is a tab, **Use for requests** picks the one that counts, and a pasted `.env` fills the
  rows. The lock hides a value and keeps it out of exports; the eye shows it for a moment.
- **Scripts** run before and after a request, in JavaScript with Postman's `pm`: `pm.test`, `pm.expect`, `pm.environment.set`,
  `pm.sendRequest` and so on. They run in a sandbox, apart from DevFlow. `require` isn't there, so neither are libraries like CryptoJS.
- **Send**, or Ctrl Enter from any field. The answer has its body (pretty, raw or as a page, with a search), cookies, headers, tests,
  and a console with what was really sent. Press the time to see where it went. An answer can be kept as an example.
- **Run** on a collection sends its requests in order, for a number of rounds or once for each row of a CSV or JSON file.
- A `ws://` or `wss://` address is a **WebSocket**: connect, send messages and read what comes back.
- ⋯ → **Show as code** writes the request in ten languages. **Cookies** are kept and sent back by themselves; a request's Settings show them. **History** keeps the
  last 100 requests. Requests stay open side by side, also after a reload, with what isn't saved yet.
- Saved requests and collections are in your backup. Tokens and passwords aren't: saving turns them into variables, which stay
  encrypted on this computer, and so do cookies, the history and what isn't saved. A body, a script and an example are saved as they
  are, so use a variable for a password there.
- Postman's team workspaces, mock servers, monitors, gRPC and Flows aren't here: they need a server of their own.
- Agents can't see or send them.

## Databases, caches and object storage

Under **Data** in the sidebar: **Databases** (PostgreSQL, MySQL, MariaDB, MongoDB, SQLite), **Caches**
(Redis, Valkey, KeyDB, Dragonfly) and **Object storage** (MinIO, RustFS, Amazon S3, Cloudflare R2 and others with the S3 API).
A browser can't connect to these, so a small helper does it, the same one your agents use. Chrome doesn't let an extension
install a program, so it is set up once per computer, in one of two ways. On Linux, install the DevFlow desktop app and open
it once: it brings the helper and everything it needs. Or, anywhere with Node.js, run the command the page shows, in any
folder: `npx -y devflow-chrome-mcp@<version> install`. The page notices by itself, and from then on the helper updates itself
whenever DevFlow does. The desktop app has these pages too. SQLite needs Node.js 22.13 or newer.

**Connecting.** What runs on this computer connects by itself: Docker and Podman containers with the sign-in they were started
with, WampServer, and servers on the usual ports that take the usual sign-in. Stopped containers are listed and can be
started. **⋯ → Stop connecting by itself** leaves the choice to you; what you remove isn't added again. For anything else press
**Add** and paste its URL, or fill in the form. **Read-only** refuses every change made through a connection. Connections and
passwords stay on this computer and are never in your GitHub backup. Passwords are stored encrypted, with a key kept outside the
browser (`~/.devflow/databases.key`), so other extensions, other browsers and a copy of your browser's profile can't read them.
Don't delete that file: without it, passwords you typed in have to be entered again. A program running as you could still read it,
and what you copy or paste into a note yourself is backed up like the rest of the note.

**In a project.** The **Data** tab of a project holds the connections it uses. **Pick from connected** ticks them from what you
already have. Under a ticked server, choose the database this project uses, or a few; only those are in the project, never the whole server. Each
gets its own card, which opens it straight away. A card that says **Choose a database** still needs that. **⋯ → Choose databases…** on a card changes them later. The same window connects a new database, Redis cache or S3 storage. **Connect new** adds a database, cache or object storage and puts it in the project. From the other side,
**⋯ → Projects…** on a connection picks its projects; one can be in several. **Take out of project** leaves the connection as
it is. Containers from the project's own Compose file are put here by themselves; one you take out isn't put back. This is kept with the connection, so on this computer only.

**Credentials**, on each connection's ⋯ menu and page, shows the host, user and password, and the whole of it as a URL,
`.env` lines and a terminal command. Secrets are hidden until you press **Show secrets**; **Copy** always copies the real ones.

**SQL databases.** Databases and tables are on the left, what is open on the right.

- **Data**: filter, sort and page through rows. Double-click a cell to change it, or open the row in a window. Follow a foreign
  key with its arrow. Import CSV or JSON; download CSV, JSON or SQL. Rows can be changed only in tables with a primary key.
- **Structure**: columns, indexes and foreign keys, and the table's definition. Every form shows the SQL it will run.
- **SQL**: Ctrl+Enter runs everything or what is selected. It suggests tables and columns, keeps a history, saves queries,
  explains and stops them.
- **Diagram**: every table and what ties them together. Scroll to move, Ctrl+scroll or pinch to zoom, drag a table to place
  it, click one for its details, double-click to open it. Show columns, keys or names; hide tables; save it as a picture.
- **Code**: functions, triggers, enums, sequences and extensions.
- The ⋯ menus make, rename, copy, empty and drop tables, and make views.
- **Back up…**, on a database's ⋯ menu, saves it to your Downloads folder: a .sql file, a copy of a SQLite file, or a
  MongoDB archive that `mongorestore` can read too. A table can be saved by itself.
- **Restore from a file…** takes those files at any size, compressed (.gz) ones, and those of `pg_dump`, `mysqldump` and
  `mongodump --archive`. **Keep it, and add the file** leaves what is there. **Replace everything with the file** saves what is
  there to Downloads first, then takes its place. If that fails, the database stays, or is put back, as it was. Adding a file
  to MySQL or MariaDB can't be undone: what ran before an error stays.
- Without a database open: **Activity** (connections, running statements, settings) and **Users** (add, passwords, access).

**MongoDB**: find documents with a filter, sort and fields, add, edit and delete them, run aggregations, manage indexes and
collections, back up and restore. **Caches**: browse keys by name and type, change any value, set when it expires, use a console, and see memory
and slow commands. A cache opens on db0, or on the database with the most keys when db0 is empty. **Object storage**: buckets and folders, what kind of
file each one is (also when its name doesn't say), pictures shown small in the list, every kind of file opened in place (PDF, Word, Excel, slides, archives, media, code; the beginning when it is very big), uploads by drag and drop, previews, downloads, share links that
expire, renaming, moving, and whether anyone may read a bucket.

## Agents

Run the command from Settings → AI agents once, then restart your agent. Ask it things like:

- "Plan this project in DevFlow."
- "Take the next task."
- "Hand this off" at the end of a session, and "continue DF-12" in the next one.
- "Write a spec for offline mode in DevFlow."

**Show agents** on that page lists the ones connected now: their name, the folder they were started in and what they used last.

Agents change your plan, notes and docs freely; all of it is in Activity, with Undo. Before they change a project's
GitHub repo, they ask. Read the request under **Approvals** and choose **Allow once**, **Allow this kind for 1 hour** or
**Deny**. Merging, deleting and committing to the default branch ask every time. The notification has **Deny** too, and
**Allow once** when it is one short change that the notification shows whole; a longer one has **Review**, which opens it.

This covers DevFlow's tools. An agent that can run `git` or `gh` itself doesn't need them.

## Keys

Everything has a shortcut. Two letters open or make almost anything, from any page:

- **C, then a letter, creates**: `C T` a task, `C N` a note, `C D` a doc, `C P` a project, `C M` a milestone, `C E` a calendar
  event. Its form opens over what you were doing. What belongs to a project goes in the open one, or DevFlow asks which.
- **G, then a letter, goes somewhere**: `G H` Home, `G P` Projects, `G T` all tasks. `,` then a letter opens a page of Settings.

Wait a moment after C or G and a list shows what can follow. While you type, letters are only text; **Alt+N** opens the Create
list even then, and what you were writing stays open. In a project `1` to `0` are its tabs. An open task has keys of its own:
`X` checks it off, `S` is its status, `P` its priority, `D` when it is due.

Most pages have keys too, and they mean the same everywhere: `J` and `K` go to the next and the one before (docs, emails, open
requests, days), numbers change the view, and `R` reads it again or replies to an email. Where the numbers are the project's
tabs, `V`, then a letter, changes the view: `V S` is Services in Folder, `V P` pull requests in GitHub, `V B` the body of an API
request. In Folder, `Shift+W` starts and stops work, `Shift+O` opens your editor and `Shift+T` a terminal. In API, `Alt+R` sends
the request and Ctrl+S (⌘S) saves it. Press `?` on a page: its own keys come first. Approving what an agent asks has no key, so it
can't happen by mistake.

**Settings → Shortcuts** has all of them. Click one and press the keys you want instead, one key or two in a row. When another
command has those keys, **Replace** takes them from it, **Swap** gives it your old ones and **Cancel** leaves both as they were.
Keys the browser keeps for itself (Ctrl+T, Ctrl+W) can't be used. The keyboard at the top shows what is taken: point at a key to
see what it does, click it to find it in the list. **Press keys** finds a shortcut by pressing it. Your shortcuts are the same
in every workspace and go with your backup.

Two keys work outside DevFlow: quick capture (Alt+Shift+D) and **New task**, which has no key until you give it one. In Chrome
you set both on the browser's own page (Settings → Shortcuts has a button to it), in the desktop app right there.

| Key | |
|---|---|
| ⌘K / Ctrl+K | Search, go anywhere, run a command |
| `/` | Search |
| N | New task |
| Alt+N | Create anything, also while typing |
| F | Search in the list on the page |
| T | Today's routine: ↑ ↓ for the habit, Space to check it off, ← → for the day |
| ⌘Z / Ctrl+Z | Undo your last change (in a text, the text's own undo) |
| ? | Show the keys |
| `[` | Collapse or expand the sidebar |
| Esc | Close the pane or dialog |
| ⌘↵ | Save a note |
| Alt+Shift+D | Open the popup from any page (in the desktop app, quick capture from any program) |

## Downloading

**Download** is in the ⋯ menu of whatever you want to keep: a note, a task, a handoff, a doc, a folder, a project, a snippet, a
file in Google Drive or in object storage, a skill. It asks which format you want. One thing gives one file; several give one .zip.

- **Everything in a list:** **Download all** above it. With a search or filter on, it takes only what is shown. In a project, notes
  and docs come in their folders; in Drive and storage, folders and pages not loaded yet come along.
- **Several at once:** tick their boxes, then **Download** in the bar at the bottom. Rows, cards, the board and the timeline all have
  boxes; the one above the list ticks everything, Shift-click takes all in between. The same bar moves them to Trash and does what
  else the list can.
- **Notes, tasks, handoffs and docs:** Markdown, Word, PDF, web page, plain text, or JSON with everything DevFlow keeps of them.
  Several can be *a file each* or *all in one file*, one after the other. Word files keep the headings, lists, tables, links,
  pictures and diagrams. In Markdown, pictures and files shown inside a text go along in `files/`.
- **PDF** opens the print window: choose *Save as PDF* there. The Android app has no print window, so it leaves PDF out.
- **Snippets** come as code files, or in the formats above.
- **Lists and tables** (tasks, activity, GitHub lists, database rows and more): Excel, CSV, JSON, or a Markdown table.
- **Pictures** as they were added, or as JPEG, PNG or WebP. Other attached files stay as they are.
- **A project** has its overview with the roadmap, its tasks (a file each, and a table of them), notes, docs and snippets, in their
  folders, with the texts in the format you pick.
- **Several projects:** **Download…** on the Projects page or in **Settings → Your data**. Choose the projects, what of them,
  and the formats; the journal is left out unless you add it.
- **Google Docs, Sheets and Slides** become Word, Excel and PowerPoint files, PDF, OpenDocument, or text and CSV. One file alone has
  every format Google offers for it.
- **Gmail:** **Download all** takes the open box, label or search, up to the newest 500 conversations; or tick several, or use one
  conversation's menu. As mail files (.eml, with attachments) or one mailbox file (.mbox), which mail apps open, or to read: Word, web
  page, plain text, and PDF for the ones you ticked.
- **Google Calendar:** **Download** gives the days shown, or all events, for the calendars that are ticked; an open event has its own
  button. They are .ics files for any calendar app, or a table (Excel, CSV, JSON).
- **Google Photos:** all, several or one of the photos you brought into DevFlow. Google lets no app see the others.
- **Google Contacts and Forms:** **Settings → Google**, ⋯ beside the service. Contacts come as cards for a phone or mail app
  (.vcf) or as a table; a form as a table of its answers, also from its menu in Drive.
- **All of Google at once:** **Settings → Google → Download from Google**. Choose the services and
  the formats; each service gets a folder in one .zip.
- **GitHub code:** the button beside “Open on GitHub” gives the whole branch, or the folder you are in (up to 1,000 files).

What takes longer shows in the bottom right corner, where you can stop it. If some files can't be read, you get the rest, and
`Not downloaded.txt` says which are missing and why. A .zip holds up to 1 GB, and from object storage files up to 50 MB each; a bigger
one downloads by itself.

## Your data

**Settings → Your data** exports everything to one file, and **Import** puts back what such a file has and this workspace
doesn't; what is here already never changes. Trash can be searched, one thing can be deleted for good, and it can clear
itself after 30 or 90 days. It doesn't unless you choose that.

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

## On your phone

DevFlow for Android shows your work and lets you check it off; you plan and write on the computer. Both keep in step through
your backup repo.

- **Install** the APK and open it. Android asks once whether your browser or file app may install apps.
- **Sign in** with the GitHub account you use on the computer. It shows a code to enter on github.com, then brings your workspace.
- **Overview** has your numbers, today, tasks and projects. Open a project or a task to read it, and check tasks off.
- **Routine** is your day, week and month. Check habits off, go through a routine step by step, and see the day's plan.
- **Notifications** lists what DevFlow told you.

Reminders of routines, habits and due dates ring at their time, also with the app closed or without internet. **Done** and
**Later** work right on the notification. Changes from the computer arrive when you open the app, and about every 15 minutes
while it is closed.

If something comes late, look in Settings, On this phone: allow notifications and work in the background. Some phones
(Xiaomi, Oppo, Vivo, Samsung and others) also have a battery list of their own; the page says what to change.

Google isn't on the phone yet, so there are no calendar events or mail there.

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
- **You’re signed in with another account**: the workspace's backup belongs to the account you used before. Go back to
  it, open the new account as a workspace of its own, or move this workspace to a new repo on the new account. Nothing
  is sent until you choose.
- **The backup repo is gone, or your account can't see it**: **Change repo** under **Settings → Backup** moves the
  workspace to another one. Everything on this computer is sent there. Change it on your other computers too.
- **A repo is missing from the list**: for an organisation, an owner may have to approve DevFlow. You can also type its name.
