# DevFlow User Guide

DevFlow is a local-first developer workspace packaged as a Chrome extension. Use it to organize projects, tasks, notes, and workspace data. Information is stored in the browser on this device; there is no account or cloud sync.

## Open DevFlow

DevFlow has three entry points:

1. **Popup** — click the DevFlow extension icon. This is the compact view for quick tasks and project work. Popup navigation stays in the popup. Click **Open full page** when you intentionally want a separate browser tab, or **Side panel** to use Chrome's side panel.
2. **Full page** — click **Open full page** in the popup. This opens the complete dashboard in a browser tab.
3. **Side panel** — click **Side panel** in the popup. It opens the same full dashboard in Chrome's side panel.

The full dashboard and popup use the same local DevFlow database.

## Workspaces and data

- A **workspace** is a separate container for projects, tasks, notes, bugs, and time entries.
- Use the workspace selector in the full-page sidebar or popup to switch between workspaces.
- Use the **+** beside the full-page workspace selector to create a workspace.
- DevFlow creates a **Personal** workspace the first time it runs.
- Records are stored in the browser's IndexedDB database named `DevFlow`. The selected workspace is remembered using Chrome local storage.
- Data stays in this browser profile. Removing the extension or clearing its browser data can remove local records, so export a backup regularly.

## Menu guide

The full-page sidebar groups its menus into four sections. The status column describes what is currently implemented, not just what the menu name suggests.

### Workspace

| Menu | Responsibility | Current behavior |
| --- | --- | --- |
| **Dashboard** | A summary of project and task activity. | Shows project/task counts, completed and in-progress tasks, overdue tasks, recent tasks, project progress, and a daily-goals summary. Use **Quick task** or **New project** to go to the corresponding workflow. |
| **My Day** | A place intended for today's work. | Currently shows the same task list as **All Tasks**; it does not yet filter tasks by today's date. |
| **Inbox** | A place intended for incoming work. | Currently shows the same task list as **All Tasks**; there is no separate inbox queue yet. |
| **All Tasks** | Create and review workspace tasks. | Create tasks, search by title, click a task title/check to toggle it between Todo and Done, and delete it with the trash button. |
| **Projects** | Create and review projects. | Create projects and filter project cards by All, Active, Planning, or Completed. The full-page project cards are currently summaries; use the popup to open a project and manage its tasks. |
| **Calendar** | A calendar view for scheduled work. | Placeholder page; calendar functionality is not implemented yet. |
| **Kanban Board** | View tasks by workflow status. | Tasks appear in Backlog, Todo, In Progress, In Review, and Done columns. Change a task's status using the selector on its card. The top-level **Create** button creates a task. |

### Development

| Menu | Responsibility | Current behavior |
| --- | --- | --- |
| **Roadmap** | Plan longer-term development work. | Placeholder page. |
| **Milestones** | Track project milestones and dates. | Placeholder page. |
| **Bugs & Issues** | Record and review defects. | Placeholder page; bug creation and tracking are not connected to this screen yet. |
| **Git Repositories** | Keep repository information with a project. | Placeholder page; repository management/integration is not implemented yet. |
| **Git Activity** | Review repository activity. | Placeholder page; Git activity synchronization is not implemented yet. |
| **Developer Notes** | Capture technical notes and ideas. | Create a note with a title and content, then review it in the notes list. |
| **Documentation** | Keep project documentation notes. | Currently shares the same notes screen and storage as **Developer Notes**. |
| **Code Snippets** | Save reusable code snippets. | Placeholder page. |

### Productivity

| Menu | Responsibility | Current behavior |
| --- | --- | --- |
| **Time Tracking** | Record time spent on work. | Placeholder page; timer controls are not implemented yet. |
| **Focus Timer** | Run focused work sessions. | Placeholder page. |
| **Daily Goals** | Track daily productivity targets. | Placeholder page. The dashboard shows a summary-style goals panel, but goal editing/completion is not implemented yet. |
| **Analytics** | Review productivity trends. | Placeholder page. |
| **Reports** | Generate work summaries. | Placeholder page. |

### System

| Menu | Responsibility | Current behavior |
| --- | --- | --- |
| **Notifications** | Review reminders and alerts. | Placeholder page; notification management is not implemented yet. |
| **Archive** | Find archived records. | Placeholder page; archive actions are not implemented yet. |
| **Trash** | Review deleted records. | Placeholder page; deleted records are not retained in a trash view. |
| **Settings** | Appearance and local-data tools. | Toggle the theme and export or import a JSON backup. |

The **Search workspace** control in the full-page header is visual only at present. Task search is available on the **All Tasks** screen.

## Common workflows

### Create a project and manage its tasks

**In the full page**

1. Open **Projects** and click **New project**.
2. Enter a project name. Description, status, category, and priority can also be set.
3. The created project appears as a card. Full-page cards currently do not open a project detail screen.

**In the popup**

1. Click **+ Project** on the dashboard or open **Projects** and use its project list.
2. The popup asks for a project name and creates it with default values.
3. Click the project card to enter its task view.
4. Click **+ Add task** to create a task in that project.
5. Use the status selector to change a task's status, **Edit** to change its title, or **Delete** to remove it. Deletion asks for confirmation.
6. Use **← Projects** to return to the project list.

### Create and update a task

**In the full page**

1. Open **All Tasks**, **My Day**, or **Inbox** and click **Create** / **New task**.
2. Enter a title; optionally set a description, status, priority, and due date.
3. Search tasks by title. Click a task title/check to toggle it between Todo and Done. Use the trash icon to delete it.

The full-page task list does not currently have a general edit form. To edit a task title, use the popup's **Edit** action.

**In the popup**

- Add an independent task using the **Quick task** field.
- Use **View all** to see all workspace tasks without opening a new tab.
- Use the task status selector, **Edit**, and **Delete** controls to manage tasks.

### Use the Kanban board

Open **Kanban Board** in the full page. Tasks are grouped by their status. Select a different status on a card to move it to another column. The current board shows Backlog, Todo, In Progress, In Review, and Done.

### Create a note

Open **Developer Notes** or **Documentation**, click **New note**, and provide a title and content. Notes are saved locally in the active workspace. Editing and deleting notes are not available yet.

### Back up or restore data

1. Open **Settings** in the full page.
2. Under **Local data**, click **Export** to download a JSON snapshot of the local database tables.
3. To restore, click **Import** and choose a DevFlow JSON backup.

**Important:** importing replaces data in the tables included in the selected file. Export a fresh backup before importing. Keep backup files private because they may contain project and task details.

## How you can help

### Help improve the product

- Try the workflows above, especially creating a project, adding project tasks, changing task statuses, switching workspaces, and exporting a backup.
- Report a bug or suggest a feature at the repository's [GitHub Issues](https://github.com/rokyh459/dev-flow-chrome-extenction/issues).
- Include the menu/page, steps to reproduce, what you expected, what happened, your Chrome version, and a screenshot when useful.
- Do not attach a DevFlow backup or include credentials, private repository URLs, or other sensitive project data in an issue.
- Clearly mark when a report concerns a page listed as a placeholder above; that may be a feature request rather than a regression.

### Help with development

1. Clone the repository and run `npm install`.
2. Run `npm run dev` to work on the web application locally.
3. Run `npm run build` to build the web application.
4. Run `npm run build:extension` to build the Chrome extension package.
5. In Chrome, open `chrome://extensions`, enable **Developer mode**, choose **Load unpacked**, and select the `dist-extension` folder. After changes, rebuild and reload the extension from that page.

Keep pull requests focused, describe the behavior changed, and include the steps you used to test it.
