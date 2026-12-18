# Google and DevFlow's own work

What ties a project, a task or a note to Google is kept in DevFlow as a link (the id and the title), so it
works for every calendar, read-only ones too, and one conversation or event can be in several projects:

| Tie | Where it lives | Made with |
|---|---|---|
| Mail of a project | A link on the project, and the Gmail label `DevFlow/<project>` | `gmail_write` → `gmail.project` (`remove: true` takes it out) |
| Meeting of a project | A link on the project | `project_google_link` / `project_google_unlink`, or `projectId` on `calendar.event.create` |
| Notes about a meeting or an email | `google` on the note | `google` on `note_create`, or `note_google_link` |
| Time planned for a task | An event in the main calendar, marked with the task | `calendar.block` |
| A Drive file among a project's docs | A doc that points at the file; the file stays in Drive | `doc_link` |
| A conversation, event or file a task came from | `task.google` (id and title only) | `task_google_link`, `task_google_unlink`, or `google` on `task_create` |

Reading: `project_google` gives a project's meetings, mail and Drive files in one call. `calendar_events` with
`projectId` gives only that project's meetings. `task_start` returns the task's `google` links.

Every change (`calendar_write`, `gmail_write`, `drive_write`, `docs_write`, `sheets_write`, `slides_write`, `photos_write`) waits for the person. Linking, labels and exports follow the access they
gave for the service; time with guests always asks.

## Kinds of files

| File | Read | Change |
|---|---|---|
| Google Sheet | `sheets_read` | `sheets_write` → `sheets.write` |
| Excel file (.xlsx) | `sheets_read` with the file's id | `sheets_write` → `excel.write` |
| Google Doc | `drive_read` | `docs_write` → `docs.replace`, `docs.append`, `docs.write` |
| Word or PowerPoint file | `drive_read` | Not from here: the person edits it in Google's editor |
| Google Slides | `slides_read` | `slides_write` → `slides.add`, `slides.write`, `slides.replace`, `slides.delete` |
| Google Form | `form_read` | Not possible: DevFlow only reads forms |
| Any file from this computer | | `drive_write` → `drive.upload` with `localPath` (up to 50 MB) |
| Photo or video from this computer | Not possible: only the person picks photos | `photos_write` → `photos.add` with `localPath` (up to 50 MB). Works once the person has added one photo in DevFlow, which lets Google allow it |
| A file among a project's docs | `get` | `doc_attach` with `localPath` (5 MB, audio and video 20 MB) |

Changing a few cells takes two calls. `sheets_read` with `find` (a name, a day, an item) gives only its rows and the
headings at the top, so the text lands in the right column. Then one `sheets_write` with every cell in it: "done" means
it is saved, and for an Excel file the answer says what each cell holds now, so don't read it again. Don't read a
whole sheet to find one row. In a merged block only the first cell can be written. If the sheet has a tab or a block for each
day or person, use the one the person means and ask when it isn't clear.

## Recipes

**Invite someone by name.** `contacts_search` for the address; with more than one match, ask which. Then
`calendar.event.create` with `attendees`, and `meet: true` for a video call.

**Make tasks from a conversation.** `gmail_read` it. For each thing someone has to do, `task_create` with a
title in the imperative, the project, a due date only when the mail names one, and
`google: [{ kind: "mail", id: <threadId>, title: <subject> }]`. Quote the line it came from in the description.
Then `gmail_write` `gmail.project` with the thread and the project, so the conversation is filed there too.

**Plan the week.** `task_next` for each active project (or the tasks the person names). `calendar_events` from
Monday to Friday to see what is taken. Put each task into a free hour of working time, as long as its size
says (XS 30 min, S 1 h, M 2 h, L 3 h, XL 4 h; split XL first). Send every block in one `calendar_write` call
with `calendar.block` changes, and say in chat what you planned.

**What's on for a project.** `project_google`, then `roadmap_get`. Say what meetings are coming, which mail
is waiting for an answer (unread, or the last message not from the person), and what is due before the next
meeting.

**Notes from a meeting.** `calendar_events` with `projectId` to find it, then `note_create` in the project
with the date, who came, what was decided and the next steps, and `google: [{ kind: "event", id, calendarId, title }]`
so the event shows the note. Make tasks of the next steps.

**A plan for people without DevFlow.** `sheets_write` `sheets.export` writes the project's tasks and
milestones into a Google Sheet, the same one each time. `docs_write` `docs.fromDevflow` copies a Markdown doc into a
Google Doc (a second time replaces its text there).

Due dates can also be in a "DevFlow" calendar in Google, if the person turned it on in Settings →
Connections. Don't make events for due dates yourself: DevFlow keeps that calendar in step, both ways.
