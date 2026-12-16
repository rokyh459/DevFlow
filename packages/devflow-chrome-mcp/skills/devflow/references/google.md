# Google and DevFlow's own work

What ties a project, a task or a note to Google is kept in DevFlow as a link (the id and the title), so it
works for every calendar, read-only ones too, and one conversation or event can be in several projects:

| Tie | Where it lives | Made with |
|---|---|---|
| Mail of a project | A link on the project, and the Gmail label `DevFlow/<project>` | `google_write` → `gmail.project` (`remove: true` takes it out) |
| Meeting of a project | A link on the project | `project_google_link` / `project_google_unlink`, or `projectId` on `calendar.event.create` |
| Notes about a meeting or an email | `google` on the note | `google` on `note_create`, or `note_google_link` |
| Time planned for a task | An event in the main calendar, marked with the task | `calendar.block` |
| A Drive file among a project's docs | A doc that points at the file; the file stays in Drive | `doc_link` |
| A conversation, event or file a task came from | `task.google` (id and title only) | `task_google_link`, `task_google_unlink`, or `google` on `task_create` |

Reading: `project_google` gives a project's meetings, mail and Drive files in one call. `calendar_events` with
`projectId` gives only that project's meetings. `task_start` returns the task's `google` links.

Every change through `google_write` waits for the person. Linking, labels and exports follow the access they
gave for the service; time with guests always asks.

## Recipes

**Make tasks from a conversation.** `gmail_read` it. For each thing someone has to do, `task_create` with a
title in the imperative, the project, a due date only when the mail names one, and
`google: [{ kind: "mail", id: <threadId>, title: <subject> }]`. Quote the line it came from in the description.
Then `google_write` `gmail.project` with the thread and the project, so the conversation is filed there too.

**Plan the week.** `task_next` for each active project (or the tasks the person names). `calendar_events` from
Monday to Friday to see what is taken. Put each task into a free hour of working time, as long as its size
says (XS 30 min, S 1 h, M 2 h, L 3 h, XL 4 h; split XL first). Send every block in one `google_write` call
with `calendar.block` changes, and say in chat what you planned.

**What's on for a project.** `project_google`, then `roadmap_get`. Say what meetings are coming, which mail
is waiting for an answer (unread, or the last message not from the person), and what is due before the next
meeting.

**Notes from a meeting.** `calendar_events` with `projectId` to find it, then `note_create` in the project
with the date, who came, what was decided and the next steps, and `google: [{ kind: "event", id, calendarId, title }]`
so the event shows the note. Make tasks of the next steps.

**A plan for people without DevFlow.** `google_write` `sheets.export` writes the project's tasks and
milestones into a Google Sheet, the same one each time. `docs.fromDevflow` copies a Markdown doc into a
Google Doc (a second time replaces its text there).

Due dates can also be in a "DevFlow" calendar in Google, if the person turned it on in Settings →
Connections. Don't make events for due dates yourself: DevFlow keeps that calendar in step, both ways.
