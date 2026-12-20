import { z } from 'zod'
import { db } from '../../database/db'
import { emitChange } from '../events'
import { newId, nowIso } from '../model/ids'
import { ActionError, execute, formatIssues } from '../actions/registry'
import { addGateSource, type GateItem } from '../actions/repoActions'
import { addsPhotos, agentAccess, getGoogle } from './auth'
import { base64Size, fileFields, fileOf, sizeText } from '../actions/localFile'
import { base64ToBytes } from '../github/client'
import { SERVICES, type GoogleService } from './config'
import * as api from './api'
import { BLOCK_MINUTES, EVENT_TASK, exportRows, projectLabel, projectLabelName } from './links'
import { isClosed, isLive, taskKey } from '../model/plan'

/*
 * Changes in a connected Google service. Like repo changes they can't be undone from DevFlow, so an agent's
 * go through the gate: what will happen is shown word for word, a person allows it (once, or this kind for
 * an hour), then it runs. Sending mail, deleting and inviting people always ask.
 */

type Detail = { label: string; text: string; code?: boolean }
interface GoogleActionDef<I = any> {
  name: string
  service: GoogleService
  title: string
  description: string
  input: z.ZodType<I>
  always?: (i: I) => boolean
  /** Small and frequent (a star, a cell): not kept in the log when the person does it. */
  minor?: boolean
  /** Works on a Doc or Sheet like on any file, so having only Docs connected is enough. */
  anyFile?: boolean
  preview(i: I): Promise<{ title: string; details: Detail[] }> | { title: string; details: Detail[] }
  run(i: I): Promise<{ result: unknown; summary: string }>
}
const defs = new Map<string, GoogleActionDef>()
const define = <I>(d: GoogleActionDef<I>) => { defs.set(d.name, d as GoogleActionDef) }
export const listGoogleActions = () => [...defs.values()]
const text = (label: string, value?: string | null): Detail[] => (value ? [{ label, text: value }] : [])

/* ── Calendar ── */

const when = z.string().describe('ISO date-time with offset (2026-12-20T15:00:00+06:00), or a date (2026-12-20) for an all-day event')
const at = (v: string, timeZone?: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? { date: v } : { dateTime: v, ...(timeZone ? { timeZone } : {}) })
/** Google keeps what a change doesn't name, so going between all day and a time has to empty the other one. */
const instead = (v: { date?: string; dateTime?: string; timeZone?: string }) => ({ date: null, dateTime: null, ...v }) as unknown as { date?: string; dateTime?: string }
const show = (e: { start: { date?: string; dateTime?: string }; end: { date?: string; dateTime?: string } }) => {
  const f = (x: { date?: string; dateTime?: string }) => x.dateTime ? new Date(x.dateTime).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : x.date ?? ''
  return `${f(e.start)} – ${f(e.end)}`
}
const eventFields = {
  title: z.string().trim().min(1), start: when, end: when,
  description: z.string().optional(), location: z.string().optional(), timeZone: z.string().optional().describe('IANA name, e.g. Asia/Dhaka'),
  attendees: z.array(z.string().email()).default([]).describe('Guests; Google emails each one an invitation'),
  meet: z.boolean().default(false).describe('Add a Google Meet link'),
}
define({
  name: 'calendar.event.create', service: 'calendar', title: 'Add a calendar event',
  description: 'Add an event to a calendar (calendarId "primary" for the main one). Guests get an email invitation, so adding any always asks.',
  input: z.object({ calendarId: z.string().default('primary'), ...eventFields, projectId: z.string().optional().describe('A DevFlow project this meeting is about: it shows on the project') }).strict(),
  always: i => i.attendees.length > 0,
  preview: async i => ({
    title: `Add “${i.title}” to ${i.calendarId === 'primary' ? 'your calendar' : i.calendarId}`,
    details: [{ label: 'When', text: show({ start: at(i.start), end: at(i.end) }) }, ...text('Project', i.projectId && (await projectNamed(i.projectId))), ...text('Where', i.location), ...(i.meet ? text('Video call', 'A new Google Meet link') : []), ...text('Guests (they get an email)', i.attendees.join(', ')), ...text('Details', i.description)],
  }),
  async run(i) {
    if (i.projectId) await projectNamed(i.projectId)
    const e = await api.eventCreate(i.calendarId, { summary: i.title, description: i.description, location: i.location, start: at(i.start, i.timeZone), end: at(i.end, i.timeZone), ...(i.attendees.length ? { attendees: i.attendees.map(email => ({ email })) } : {}), ...(i.meet ? api.newMeet() : {}) })
    if (i.projectId) await execute('project.google.link', { id: i.projectId, ref: { kind: 'event', id: e.id, calendarId: i.calendarId, title: i.title } }, { via: 'system', actor: 'Google Calendar' })
    return { result: { eventId: e.id, url: e.htmlLink, ...(e.hangoutLink ? { meet: e.hangoutLink } : {}) }, summary: `Added “${i.title}” to Google Calendar` }
  },
})
define({
  name: 'calendar.event.update', service: 'calendar', title: 'Change a calendar event',
  description: 'Change an event: pass only what changes. Adding guests always asks (they get an email).',
  input: z.object({ calendarId: z.string().default('primary'), eventId: z.string(), title: z.string().trim().min(1).optional(), start: when.optional(), end: when.optional(), description: z.string().optional(), location: z.string().optional(), timeZone: z.string().optional(), attendees: z.array(z.string().email()).optional().describe('All guests after the change, not only new ones'), meet: z.boolean().optional().describe('true adds a Google Meet link, false takes it away'), notifyGuests: z.boolean().default(false).describe('Email the guests about the change') }).strict(),
  always: i => !!i.attendees || i.notifyGuests,
  async preview(i) {
    const e = await api.eventGet(i.calendarId, i.eventId)
    const next = { start: i.start ? at(i.start) : e.start, end: i.end ? at(i.end) : e.end }
    return {
      title: `Change “${e.summary ?? 'an event'}”`,
      details: [
        ...(i.title ? [{ label: 'New title', text: i.title }] : []),
        ...(i.start || i.end ? [{ label: 'When', text: `${show(e)} → ${show(next)}` }] : []),
        ...text('Where', i.location), ...(i.meet === undefined ? [] : text('Video call', i.meet ? e.hangoutLink ? 'Keeps its Google Meet link' : 'A new Google Meet link' : 'Takes its video link away')), ...text('Details', i.description), ...(i.attendees ? [{ label: 'Guests (they get an email)', text: i.attendees.join(', ') || '(nobody)' }] : []),
        ...(i.notifyGuests && !i.attendees ? text('Guests who get an email', e.attendees?.map(a => a.email).join(', ')) : []),
      ],
    }
  },
  async run(i) {
    // Guests who stay keep their answer.
    const was = i.attendees || i.meet ? await api.eventGet(i.calendarId, i.eventId) : null, now = was?.attendees ?? []
    const e = await api.eventUpdate(i.calendarId, i.eventId, {
      ...(i.title ? { summary: i.title } : {}), ...(i.description !== undefined ? { description: i.description } : {}), ...(i.location !== undefined ? { location: i.location } : {}),
      ...(i.start ? { start: instead(at(i.start, i.timeZone)) } : {}), ...(i.end ? { end: instead(at(i.end, i.timeZone)) } : {}), ...(i.attendees ? { attendees: i.attendees.map(email => now.find(a => a.email.toLowerCase() === email.toLowerCase()) ?? { email }) } : {}),
      // A link people already have stays the same one.
      ...(i.meet === false ? { conferenceData: null } : i.meet && !was?.hangoutLink ? api.newMeet() : {}),
    }, i.notifyGuests || !!i.attendees)
    return { result: { eventId: e.id, url: e.htmlLink, ...(e.hangoutLink ? { meet: e.hangoutLink } : {}) }, summary: `Changed “${e.summary}” in Google Calendar` }
  },
})
define({
  name: 'calendar.event.delete', service: 'calendar', title: 'Delete a calendar event',
  description: 'Delete an event; its guests are told. Always asks.',
  input: z.object({ calendarId: z.string().default('primary'), eventId: z.string() }).strict(),
  always: () => true,
  async preview(i) { const e = await api.eventGet(i.calendarId, i.eventId); return { title: `Delete “${e.summary ?? 'an event'}”`, details: [{ label: 'When', text: show(e) }, ...text('Guests (they get an email)', e.attendees?.map(a => a.email).join(', '))] } },
  async run(i) { await api.eventDelete(i.calendarId, i.eventId); return { result: { deleted: i.eventId }, summary: 'Deleted an event from Google Calendar' } },
})

const projectNamed = async (id: string) => {
  const p = await db.projects.get(id)
  if (!p || !isLive(p)) throw new ActionError(`There is no project ${id}.`, 'not_found')
  return p.name
}
define({
  name: 'calendar.block', service: 'calendar', title: 'Plan time for a task',
  description: 'Hold time in the main calendar to work on a task. Without end, it lasts as long as the task’s size suggests (an hour when it has none). The event is marked with the task, so the task shows it.',
  input: z.object({ taskId: z.string(), start: z.string().describe('ISO date-time with offset'), end: z.string().optional(), timeZone: z.string().optional() }).strict(),
  async preview(i) { const { task, label, end } = await blockOf(i); return { title: `Hold time for ${label}`, details: [{ label: 'When', text: show({ start: at(i.start), end: at(end) }) }, ...text('Task', task.title)] } },
  async run(i) {
    const { task, label, end, project } = await blockOf(i)
    const e = await api.eventCreate('primary', {
      summary: label, start: at(i.start, i.timeZone), end: at(end, i.timeZone), transparency: 'opaque',
      description: `Time for a task in DevFlow${project ? `, ${project.name}` : ''}.${task.description ? `

${task.description.slice(0, 600)}` : ''}`,
      extendedProperties: { private: { [EVENT_TASK]: task.id } },
    } as Partial<api.CalEvent>)
    return { result: { eventId: e.id, calendarId: 'primary', url: e.htmlLink }, summary: `Held time for ${label}` }
  },
})
async function blockOf(i: { taskId: string; start: string; end?: string }) {
  const task = await db.tasks.get(i.taskId)
  if (!task || !isLive(task)) throw new ActionError(`There is no task ${i.taskId}.`, 'not_found')
  if (isClosed(task)) throw new ActionError('That task is finished already.')
  const project = task.projectId ? await db.projects.get(task.projectId) : undefined
  const start = Date.parse(i.start)
  if (Number.isNaN(start) || !/T/.test(i.start)) throw new ActionError('start has to be a date and time, like 2026-12-20T15:00:00+06:00.')
  const end = i.end ?? new Date(start + (BLOCK_MINUTES[task.size ?? ''] ?? 60) * 60_000).toISOString()
  if (Date.parse(end) <= start) throw new ActionError('The end has to be after the start.')
  const key = project ? taskKey(task, project) : null
  return { task, project, end, label: `${key ? `${key} ` : ''}${task.title}` }
}

const ANSWER = { accepted: 'Yes', tentative: 'Maybe', declined: 'No' } as const
define({
  name: 'calendar.event.respond', service: 'calendar', title: 'Answer an invitation',
  description: 'Say yes, maybe or no to an event the person is invited to. The organiser is told, so it always asks.',
  input: z.object({ calendarId: z.string().default('primary'), eventId: z.string(), response: z.enum(['accepted', 'tentative', 'declined']) }).strict(),
  always: () => true,
  async preview(i) { const e = await api.eventGet(i.calendarId, i.eventId); return { title: `Answer “${ANSWER[i.response]}” to “${e.summary ?? 'an event'}”`, details: [{ label: 'When', text: show(e) }, ...text('Organiser', e.organizer?.email)] } },
  async run(i) {
    const e = await api.eventGet(i.calendarId, i.eventId)
    if (!e.attendees?.some(a => a.self)) throw new ActionError('You aren’t a guest of this event.')
    await api.eventUpdate(i.calendarId, i.eventId, { attendees: e.attendees.map(a => (a.self ? { ...a, responseStatus: i.response } : a)) }, true)
    return { result: { eventId: i.eventId, response: i.response }, summary: `Answered “${ANSWER[i.response]}” to “${e.summary ?? 'an event'}”` }
  },
})

/* ── Gmail ── */

define({
  name: 'gmail.draft', service: 'gmail', title: 'Write an email draft',
  description: 'Save a plain-text draft in Gmail. Nothing is sent: gmail.send sends a draft, and always asks. Pass replyTo (a message id) to answer in its thread.',
  input: z.object({ to: z.string().min(3), subject: z.string(), text: z.string(), cc: z.string().optional(), replyTo: z.string().optional() }).strict(),
  preview: i => ({ title: `Save a draft to ${i.to}: “${i.subject}”`, details: [...text('Cc', i.cc), { label: 'Text', text: i.text }] }),
  async run(i) {
    let threadId: string | undefined, inReplyTo: string | undefined
    if (i.replyTo) {
      const m = await api.mailRead(i.replyTo)
      threadId = m.threadId
      inReplyTo = m.messageId // so other mail apps keep the conversation together too
    }
    const d = await api.draftCreate(api.rawMail({ to: i.to, cc: i.cc, subject: i.subject, text: i.text, inReplyTo }), threadId)
    return { result: { draftId: d.id }, summary: `Saved a Gmail draft to ${i.to}` }
  },
})
define({
  name: 'gmail.draft.update', service: 'gmail', title: 'Change an email draft',
  description: 'Write a Gmail draft again: pass the whole message, it replaces the old one.',
  input: z.object({ draftId: z.string(), to: z.string(), subject: z.string(), text: z.string(), cc: z.string().optional() }).strict(),
  async preview(i) { const d = await api.draftGet(i.draftId); return { title: `Change the draft “${d.subject || '(no subject)'}”`, details: [{ label: 'To', text: i.to }, ...text('Cc', i.cc), { label: 'Subject', text: i.subject }, { label: 'Text', text: i.text }] } },
  async run(i) {
    const was = await api.draftGet(i.draftId)
    // Rewritten as plain text: an attachment would be lost without anyone noticing.
    if (was.files?.length) throw new ActionError('This draft has attachments, which DevFlow can’t keep. Change it in Gmail.')
    const d = await api.draftUpdate(i.draftId, api.rawMail({ to: i.to, cc: i.cc, subject: i.subject, text: i.text, inReplyTo: was.inReplyTo }), was.threadId)
    return { result: { draftId: d.id }, summary: 'Changed a Gmail draft' }
  },
})
define({
  name: 'gmail.draft.delete', service: 'gmail', title: 'Delete an email draft',
  description: 'Delete a Gmail draft for good. Always asks.',
  input: z.object({ draftId: z.string() }).strict(),
  always: () => true,
  async preview(i) { const d = await api.draftGet(i.draftId); return { title: `Delete the draft “${d.subject || '(no subject)'}” for good`, details: [...text('To', d.to), ...text('Text', d.text)] } },
  async run(i) { await api.draftDelete(i.draftId); return { result: { deleted: i.draftId }, summary: 'Deleted a Gmail draft' } },
})
const MARK = {
  read: { remove: ['UNREAD'], say: 'Mark as read', did: 'Marked as read' }, unread: { add: ['UNREAD'], say: 'Mark as unread', did: 'Marked as unread' },
  star: { add: ['STARRED'], say: 'Star', did: 'Starred' }, unstar: { remove: ['STARRED'], say: 'Take the star off', did: 'Took the star off' },
  archive: { remove: ['INBOX'], say: 'Archive', did: 'Archived' }, inbox: { add: ['INBOX'], remove: ['SPAM'], say: 'Move to the inbox', did: 'Moved to the inbox' },
} as const
const threadIds = z.array(z.string()).min(1).max(50).describe('threadId of each conversation, from gmail_search')
const conversations = (n: number) => `${n} conversation${n === 1 ? '' : 's'}`
/** Which conversations, by name: an id says nothing to the person who has to allow it. */
const named = async (ids: string[]): Promise<Detail[]> => [{ label: 'Conversations', text: (await api.threadNames(ids)).join('\n') }]
define({
  name: 'gmail.mark', service: 'gmail', title: 'Tidy mail', minor: true,
  description: 'Mark whole conversations: read, unread, star, unstar, archive, or inbox (bring back).',
  input: z.object({ threadIds, as: z.enum(Object.keys(MARK) as [keyof typeof MARK, ...(keyof typeof MARK)[]]) }).strict(),
  async preview(i) { return { title: `${MARK[i.as].say}: ${conversations(i.threadIds.length)}`, details: await named(i.threadIds) } },
  async run(i) {
    const m = MARK[i.as] as { add?: readonly string[]; remove?: readonly string[]; did: string }
    for (const id of i.threadIds) await api.threadLabel(id, { add: [...(m.add ?? [])], remove: [...(m.remove ?? [])] })
    return { result: { changed: i.threadIds.length }, summary: i.threadIds.length === 1 ? m.did : `${m.did}: ${conversations(i.threadIds.length)}` }
  },
})
define({
  name: 'gmail.trash', service: 'gmail', title: 'Move mail to the trash',
  description: 'Move whole conversations to Gmail’s trash (kept there for 30 days). Always asks.',
  input: z.object({ threadIds }).strict(),
  always: () => true,
  async preview(i) { return { title: `Move ${conversations(i.threadIds.length)} to the Gmail trash`, details: await named(i.threadIds) } },
  async run(i) { for (const id of i.threadIds) await api.threadTrash(id); return { result: { trashed: i.threadIds.length }, summary: `Moved ${conversations(i.threadIds.length)} to the Gmail trash` } },
})
define({
  name: 'gmail.untrash', service: 'gmail', title: 'Take mail out of the trash',
  description: 'Bring conversations back from Gmail’s trash.',
  input: z.object({ threadIds }).strict(),
  async preview(i) { return { title: `Take ${conversations(i.threadIds.length)} out of the Gmail trash`, details: await named(i.threadIds) } },
  async run(i) { for (const id of i.threadIds) await api.threadTrash(id, true); return { result: { restored: i.threadIds.length }, summary: `Took ${conversations(i.threadIds.length)} out of the Gmail trash` } },
})
define({
  name: 'gmail.project', service: 'gmail', title: 'Put mail in a project',
  description: 'File whole conversations under a DevFlow project (remove: true takes them out of it). A conversation can be in several projects. It shows among the project’s mail, and gets the Gmail label “DevFlow/<project>” so it shows in Gmail too.',
  input: z.object({ threadIds, projectId: z.string(), remove: z.boolean().default(false) }).strict(),
  async preview(i) { const name = await projectNamed(i.projectId); return { title: i.remove ? `Take ${conversations(i.threadIds.length)} out of ${name}` : `Put ${conversations(i.threadIds.length)} in ${name}`, details: [{ label: 'Gmail label', text: await projectLabelName(name) }, ...await named(i.threadIds)] } },
  async run(i) {
    const project = await db.projects.get(i.projectId)
    if (!project || !isLive(project)) throw new ActionError(`There is no project ${i.projectId}.`, 'not_found')
    const titles = i.remove ? [] : (await api.threadSummaries(i.threadIds)).map(t => t.subject || '(no subject)')
    // DevFlow keeps which project a conversation is in; the label only shows it in Gmail too, so a label Gmail refuses doesn't undo it.
    for (const [n, id] of i.threadIds.entries()) {
      await execute(i.remove ? 'project.google.unlink' : 'project.google.link', { id: project.id, ref: i.remove ? { kind: 'mail', id } : { kind: 'mail', id, title: titles[n].slice(0, 300) } }, { via: 'system', actor: 'Gmail' })
    }
    let labelled = true
    try {
      const label = await projectLabel(project, !i.remove)
      if (label) for (const id of i.threadIds) await api.threadLabel(id, i.remove ? { remove: [label.id] } : { add: [label.id] })
    } catch { labelled = false }
    const what = i.remove ? `Took ${conversations(i.threadIds.length)} out of ${project.name}` : `Put ${conversations(i.threadIds.length)} in ${project.name}`
    return { result: { changed: i.threadIds.length, labelled }, summary: labelled ? what : `${what} (Gmail didn’t take the label, so it shows only in DevFlow)` }
  },
})
define({
  name: 'gmail.send', service: 'gmail', title: 'Send an email draft',
  description: 'Send a Gmail draft (made with gmail.draft). Always asks, showing the whole message.',
  input: z.object({ draftId: z.string() }).strict(),
  always: () => true,
  async preview(i) { const d = await api.draftGet(i.draftId); return { title: `Send “${d.subject}” to ${d.to}`, details: [{ label: 'Text', text: d.text ?? '' }] } },
  async run(i) { const s = await api.draftSend(i.draftId); return { result: { messageId: s.id, threadId: s.threadId }, summary: 'Sent an email from Gmail' } },
})

/* ── Drive, Docs and Sheets (DevFlow's own files, or the whole Drive where the person allowed that) ── */

/** Photos are sent in one piece; bigger ones are better added in Google Photos itself. */
const MAX_PHOTO_BYTES = 50 * 1024 * 1024
const folderName = async (id?: string) => (!id ? 'the DevFlow folder' : id === 'root' ? 'My Drive' : `“${(await api.driveGet('drive', id)).name}”`)

define({
  name: 'drive.upload', service: 'drive', title: 'Add a file to Drive',
  description: 'Save a file in Google Drive, in DevFlow’s folder or in folderId: a file on this computer (localPath), text, or base64 data.',
  input: z.object({ ...fileFields, text: z.string().optional().describe('Contents of a text file, instead of data'), mime: z.string().optional().describe('Default: from localPath, or text/plain'), folderId: z.string().optional().describe('From drive_files; "root" is My Drive') }).strict(),
  async preview(i) {
    if (i.text !== undefined && !i.name) throw new ActionError('Pass name.')
    const name = i.text !== undefined ? i.name! : fileOf(i).name
    return {
      title: `Save “${name}” in Google Drive, in ${await folderName(i.folderId)}`,
      details: i.text !== undefined ? [{ label: 'Contents', text: i.text, code: true }] : [...text('From', i.localPath), { label: 'Size', text: sizeText(base64Size(i.data!)) }],
    }
  },
  async run(i) {
    const { name, bytes } = i.text !== undefined
      ? { name: i.name!, bytes: new TextEncoder().encode(i.text) }
      : (({ name, data }) => ({ name, bytes: base64ToBytes(data) }))(fileOf(i))
    const f = await api.driveUpload('drive', { name, mime: i.mime ?? 'text/plain', bytes, folder: i.folderId ?? await api.driveFolder() })
    return { result: { fileId: f.id, url: f.webViewLink }, summary: `Saved “${name}” in Google Drive` }
  },
})
define({
  name: 'drive.folder', service: 'drive', title: 'Make a Drive folder',
  description: 'Make a folder in Google Drive, in My Drive or in folderId.',
  input: z.object({ name: z.string().trim().min(1), folderId: z.string().default('root') }).strict(),
  preview: async i => ({ title: `Make the folder “${i.name}” in ${await folderName(i.folderId)}`, details: [] }),
  async run(i) { const f = await api.driveMakeFolder('drive', i.name, i.folderId); return { result: { folderId: f.id, url: f.webViewLink }, summary: `Made the folder “${i.name}” in Google Drive` } },
})
define({
  name: 'drive.rename', service: 'drive', title: 'Rename a Drive file', anyFile: true,
  description: 'Rename a file or folder in Google Drive (Docs and Sheets too).',
  input: z.object({ fileId: z.string(), name: z.string().trim().min(1) }).strict(),
  async preview(i) { const f = await api.driveGet('drive', i.fileId); return { title: `Rename “${f.name}” to “${i.name}”`, details: [] } },
  async run(i) { await api.driveUpdate('drive', i.fileId, { name: i.name }); return { result: { fileId: i.fileId }, summary: `Renamed a file to “${i.name}” in Google Drive` } },
})
define({
  name: 'drive.move', service: 'drive', title: 'Move a Drive file', anyFile: true,
  description: 'Move a file or folder into another folder. People who can see that folder can then see the file.',
  input: z.object({ fileId: z.string(), folderId: z.string().describe('From drive_files; "root" is My Drive') }).strict(),
  async preview(i) { const f = await api.driveGet('drive', i.fileId); return { title: `Move “${f.name}” to ${await folderName(i.folderId)}`, details: [] } },
  async run(i) { const f = await api.driveMove('drive', i.fileId, i.folderId); return { result: { fileId: i.fileId }, summary: `Moved “${f.name}” in Google Drive` } },
})
define({
  name: 'drive.star', service: 'drive', title: 'Star a Drive file', minor: true, anyFile: true,
  description: 'Put a star on a Drive file, or take it off.',
  input: z.object({ fileId: z.string(), starred: z.boolean().default(true) }).strict(),
  async preview(i) { const f = await api.driveGet('drive', i.fileId); return { title: `${i.starred ? 'Star' : 'Take the star off'} “${f.name}”`, details: [] } },
  async run(i) { await api.driveUpdate('drive', i.fileId, { starred: i.starred }); return { result: { fileId: i.fileId }, summary: i.starred ? 'Starred' : 'Took the star off' } },
})
define({
  name: 'drive.write', service: 'drive', title: 'Replace a text file in Drive',
  description: 'Replace everything in a text file in Google Drive. For a Google Doc use docs.write, for a Sheet sheets.write.',
  input: z.object({ fileId: z.string(), text: z.string() }).strict(),
  async preview(i) { const f = await textFile(i.fileId); return { title: `Replace everything in “${f.name}”`, details: [{ label: 'New contents', text: i.text || '(nothing)', code: true }] } },
  async run(i) { const f = await textFile(i.fileId); await api.driveReplace('drive', i.fileId, f.mimeType, new TextEncoder().encode(i.text)); return { result: { fileId: i.fileId }, summary: `Changed “${f.name}” in Google Drive` } },
})
const textFile = async (id: string) => {
  const f = await api.driveGet('drive', id)
  if (!api.isTextFile(f)) throw new ActionError(`“${f.name}” isn’t a text file (${f.mimeType}).`)
  return f
}
define({
  name: 'drive.restore', service: 'drive', title: 'Take a Drive file out of the trash', anyFile: true,
  description: 'Bring a file back from the Drive trash.',
  input: z.object({ fileId: z.string() }).strict(),
  async preview(i) { const f = await api.driveGet('drive', i.fileId); return { title: `Take “${f.name}” out of the Google Drive trash`, details: [] } },
  async run(i) { const f = await api.driveUpdate('drive', i.fileId, { trashed: false }); return { result: { fileId: i.fileId }, summary: `Brought “${f.name}” back from the Google Drive trash` } },
})
define({
  name: 'drive.trash', service: 'drive', title: 'Move a Drive file to the trash', anyFile: true,
  description: 'Move a file or folder (with everything in it) to the Drive trash (it can be restored there for 30 days). Always asks.',
  input: z.object({ fileId: z.string() }).strict(),
  always: () => true,
  async preview(i) { const f = await api.driveGet('drive', i.fileId); return { title: `Move “${f.name}” to the Google Drive trash`, details: f.mimeType === api.DRIVE_TYPE.folder ? [{ label: 'Folder', text: 'Everything in it goes too.' }] : [] } },
  async run(i) { await api.driveTrash('drive', i.fileId); return { result: { trashed: i.fileId }, summary: 'Moved a file to the Google Drive trash' } },
})
define({
  name: 'docs.create', service: 'docs', title: 'Make a Google Doc',
  description: 'Make a Google Doc, optionally with text in it.',
  input: z.object({ title: z.string().trim().min(1), text: z.string().optional() }).strict(),
  preview: i => ({ title: `Make the Google Doc “${i.title}”`, details: text('Text', i.text) }),
  async run(i) { const d = await api.docCreate(i.title, i.text); return { result: { documentId: d.id, url: d.url }, summary: `Made the Google Doc “${i.title}”` } },
})
define({
  name: 'docs.append', service: 'docs', title: 'Add text to a Google Doc',
  description: 'Add text at the end of a Google Doc.',
  input: z.object({ documentId: z.string(), text: z.string().min(1) }).strict(),
  async preview(i) { const f = await api.driveGet('docs', i.documentId); return { title: `Add text to “${f.name}”`, details: [{ label: 'Text', text: i.text }] } },
  async run(i) { await api.docAppend(i.documentId, i.text); return { result: { documentId: i.documentId }, summary: 'Added text to a Google Doc' } },
})
define({
  name: 'docs.replace', service: 'docs', title: 'Replace text in a Google Doc',
  description: 'Replace every exact match of some text in a Google Doc, keeping its formatting.',
  input: z.object({ documentId: z.string(), find: z.string().min(1), replace: z.string() }).strict(),
  async preview(i) { const f = await api.driveGet('docs', i.documentId); return { title: `Replace text in “${f.name}”`, details: [{ label: 'Find', text: i.find }, { label: 'Replace with', text: i.replace || '(nothing)' }] } },
  async run(i) { const n = await api.docReplace(i.documentId, i.find, i.replace); return { result: { replaced: n }, summary: `Replaced ${n} match${n === 1 ? '' : 'es'} in a Google Doc` } },
})
define({
  name: 'docs.write', service: 'docs', title: 'Rewrite a Google Doc',
  description: 'Replace the whole text of a Google Doc with Markdown. Comments and formatting Markdown has no word for are lost (Google keeps the earlier version), so prefer docs.replace or docs.append for small changes.',
  input: z.object({ documentId: z.string(), markdown: z.string() }).strict(),
  async preview(i) { const f = await api.driveGet('docs', i.documentId); return { title: `Replace everything in “${f.name}”`, details: [{ label: 'New text', text: i.markdown || '(nothing)', code: true }] } },
  async run(i) {
    const f = await api.driveGet('docs', i.documentId)
    if (f.mimeType !== api.DRIVE_TYPE.doc) throw new ActionError(`“${f.name}” isn’t a Google Doc.`)
    await api.driveReplace('docs', i.documentId, 'text/markdown', new TextEncoder().encode(i.markdown))
    return { result: { documentId: i.documentId }, summary: `Rewrote the Google Doc “${f.name}”` }
  },
})
define({
  name: 'docs.fromDevflow', service: 'docs', title: 'Copy a DevFlow doc to Google Docs',
  description: 'Make a Google Doc from a DevFlow doc (Markdown). Done again, it replaces the text of the same Google Doc, so comments and formatting added in Google are lost there.',
  input: z.object({ docId: z.string() }).strict(),
  async preview(i) { const { doc, there } = await devflowDoc(i.docId); return { title: there ? `Replace the text of the Google Doc “${there.name}” with “${doc.title}”` : `Make a Google Doc of “${doc.title}”`, details: [{ label: 'Text', text: doc.body.slice(0, 4000), code: true }] } },
  async run(i) {
    const { doc, there } = await devflowDoc(i.docId)
    const markdown = `# ${doc.title}\n\n${doc.description ? `${doc.description}\n\n` : ''}${doc.body}`
    const f = there
      ? await api.driveReplace('docs', there.id, 'text/markdown', new TextEncoder().encode(markdown))
      : await api.docFromMarkdown(doc.title, markdown, { devflowDoc: doc.id })
    return { result: { documentId: f.id, url: f.webViewLink, replaced: !!there }, summary: there ? `Updated the Google Doc “${f.name}”` : `Made the Google Doc “${f.name}”` }
  },
})
async function devflowDoc(id: string) {
  const doc = await db.docs.get(id)
  if (!doc || !isLive(doc)) throw new ActionError(`There is no doc ${id}.`, 'not_found')
  if (doc.format !== 'md') throw new ActionError('Only written docs (Markdown) can become a Google Doc.')
  const there = (await api.driveFindMarked('docs', 'devflowDoc', doc.id))[0]
  return { doc, there }
}
define({
  name: 'sheets.export', service: 'docs', title: 'Export a project to Google Sheets',
  description: 'Write a project’s tasks and milestones into a Google Sheet (made the first time, then the same one is filled again). One way: changes in the Sheet don’t come back.',
  input: z.object({ projectId: z.string() }).strict(),
  async preview(i) { const { project, there, rows } = await exportOf(i.projectId); return { title: there ? `Fill “${there.name}” again with ${project.name}’s plan` : `Make a Google Sheet of ${project.name}’s plan`, details: [{ label: 'Tasks', text: table(rows.tasks), code: true }] } },
  async run(i) {
    const { project, there, rows } = await exportOf(i.projectId)
    const s = await api.sheetFill(there?.id ?? null, `${project.name} (from DevFlow)`, [{ title: 'Tasks', rows: rows.tasks }, { title: 'Milestones', rows: rows.milestones }],
      `From DevFlow, ${new Date().toLocaleString()}. Exported again, this is filled anew: changes made here don’t go back to DevFlow.`)
    if (!there) await api.driveMark('docs', s.id, { devflowExport: project.id })
    return { result: { spreadsheetId: s.id, url: s.url, tasks: rows.tasks.length - 1 }, summary: `Exported ${project.name} to Google Sheets` }
  },
})
async function exportOf(projectId: string) {
  const project = await db.projects.get(projectId)
  if (!project || !isLive(project)) throw new ActionError(`There is no project ${projectId}.`, 'not_found')
  const [tasks, milestones, phases, statuses, there] = await Promise.all([
    db.tasks.where('projectId').equals(projectId).toArray(), db.milestones.where('projectId').equals(projectId).toArray(), db.phases.where('projectId').equals(projectId).toArray(),
    db.statuses.toArray(), api.driveFindMarked('docs', 'devflowExport', projectId).then(f => f[0]),
  ])
  return { project, there, rows: exportRows(project, tasks, milestones, phases.filter(isLive), statuses.filter(isLive)) }
}
const rows = z.array(z.array(z.union([z.string(), z.number(), z.boolean(), z.null()])))
const table = (r: unknown[][]) => r.slice(0, 12).map(x => x.map(v => v ?? '').join(' | ')).join('\n') + (r.length > 12 ? `\n… ${r.length - 12} more rows` : '')
define({
  name: 'sheets.create', service: 'docs', title: 'Make a Google Sheet',
  description: 'Make a Google Sheet, optionally with rows starting at A1.',
  input: z.object({ title: z.string().trim().min(1), rows: rows.optional() }).strict(),
  preview: i => ({ title: `Make the Google Sheet “${i.title}”`, details: i.rows?.length ? [{ label: 'Rows', text: table(i.rows), code: true }] : [] }),
  async run(i) { const s = await api.sheetCreate(i.title, i.rows); return { result: { spreadsheetId: s.id, url: s.url }, summary: `Made the Google Sheet “${i.title}”` } },
})
define({
  name: 'sheets.write', service: 'docs', title: 'Write cells in a Google Sheet', minor: true,
  description: 'Write rows into a range (e.g. Sheet1!A1) of a Google Sheet, replacing what is there. With append:true they are added at the end. For an Excel file (.xlsx) use excel.write.',
  input: z.object({ spreadsheetId: z.string(), range: z.string(), rows, append: z.boolean().default(false) }).strict(),
  async preview(i) { const f = await api.driveGet('docs', i.spreadsheetId); return { title: `${i.append ? 'Add rows to' : 'Write'} ${i.range} in “${f.name}”`, details: [{ label: 'Rows', text: table(i.rows), code: true }] } },
  async run(i) {
    await (i.append ? api.sheetAppend : api.sheetWrite)(i.spreadsheetId, i.range, i.rows)
    return { result: { spreadsheetId: i.spreadsheetId, rows: i.rows.length }, summary: `${i.append ? 'Added' : 'Wrote'} ${i.rows.length} row${i.rows.length === 1 ? '' : 's'} in a Google Sheet` }
  },
})

define({
  name: 'excel.write', service: 'docs', title: 'Write cells in an Excel file',
  description: 'Write cells in an Excel file (.xlsx) in Drive: each write puts rows from the first cell of its range on (e.g. \'17 Dec\'!B13). Cells that aren’t next to each other go in writes of their own, in one change. Only those cells change; looks, dropdowns and charts stay. null empties a cell, text starting with = is a formula, and 2026-12-17 becomes a date where the cell shows dates. Find the cells with sheets_read (find) first: in a merged block only the first cell can be written. The answer says what each cell holds now. Always asks.',
  input: z.object({ fileId: z.string(), writes: z.array(z.object({ range: z.string(), rows: rows.min(1) }).strict()).min(1).max(50) }).strict(),
  always: () => true,
  async preview(i) {
    const { file, changes } = await api.excelTry(i.fileId, i.writes)
    if (!changes.length) throw new ActionError('Those cells already say that.')
    return {
      title: `Write ${cellsOf(changes)} in “${file.name}”`,
      details: [
        { label: 'Cells', text: changes.slice(0, 60).map(c => `${new Set(changes.map(x => x.sheet)).size > 1 ? `${c.sheet}!` : ''}${c.cell}: ${c.before || '(empty)'} → ${c.after || '(empty)'}`).join('\n') + (changes.length > 60 ? `\n… ${changes.length - 60} more` : ''), code: true },
        { label: 'If others have it open', text: 'The file is saved as a new version. What somebody is typing in it at that moment can be lost. Google keeps the earlier version.' },
      ],
    }
  },
  async run(i) {
    const { file, changes } = await api.excelWrite(i.fileId, i.writes)
    return { result: { fileId: i.fileId, now: Object.fromEntries(changes.slice(0, 100).map(c => [`${c.sheet}!${c.cell}`, c.after.length > 200 ? `${c.after.slice(0, 200)}…` : c.after])), ...(changes.length > 100 ? { more: changes.length - 100 } : {}) }, summary: changes.length ? `Wrote ${cellsOf(changes)} in “${file.name}”` : `“${file.name}” already said that` }
  },
})

const cellsOf = (c: api.ExcelChange[]) => { const on = [...new Set(c.map(x => x.sheet))]; return `${c.length} cell${c.length === 1 ? '' : 's'} on ${on.length === 1 ? `“${on[0]}”` : `${on.length} sheets`}` }

/* ── Slides ── */

const newSlides = z.array(z.object({ title: z.string().trim().min(1), body: z.string().optional().describe('One point per line') }).strict())
const slideList = (s: api.NewSlide[]) => s.map((x, n) => `${n + 1}. ${x.title}${x.body ? `\n${x.body.split('\n').map(l => `   ${l}`).join('\n')}` : ''}`).join('\n')
async function slideBox(presentationId: string, boxId: string) {
  const p = await api.slidesRead(presentationId)
  const slide = p.slides.find(s => s.boxes.some(b => b.id === boxId)), box = slide?.boxes.find(b => b.id === boxId)
  if (!slide || !box) throw new ActionError(`There is no box ${boxId} in “${p.title}”. slides_read gives the ids.`, 'not_found')
  if (box.kind === 'table' || box.kind === 'image') throw new ActionError(`That is a ${box.kind}, not a text box. slides.replace changes words in a table.`)
  return { title: p.title, slide, box }
}
define({
  name: 'slides.create', service: 'docs', title: 'Make a Google Slides presentation',
  description: 'Make a Google Slides presentation, optionally with slides in it.',
  input: z.object({ title: z.string().trim().min(1), slides: newSlides.optional() }).strict(),
  preview: i => ({ title: `Make the presentation “${i.title}”`, details: i.slides?.length ? text('Slides', slideList(i.slides)) : [] }),
  async run(i) { const p = await api.slidesCreate(i.title, i.slides); return { result: { presentationId: p.id, url: p.url }, summary: `Made the presentation “${i.title}”` } },
})
define({
  name: 'slides.add', service: 'docs', title: 'Add slides to a presentation',
  description: 'Add slides (a title, and text under it) to a Google Slides presentation, at the end or after a slide.',
  input: z.object({ presentationId: z.string(), slides: newSlides.min(1), after: z.number().int().min(0).optional().describe('The number of the slide they come after; 0 puts them first') }).strict(),
  async preview(i) { const p = await api.slidesRead(i.presentationId); return { title: `Add ${i.slides.length} slide${i.slides.length === 1 ? '' : 's'} to “${p.title}”${i.after === undefined ? '' : i.after ? ` after slide ${i.after}` : ' at the start'}`, details: text('Slides', slideList(i.slides)) } },
  async run(i) { const ids = await api.slidesAdd(i.presentationId, i.slides, i.after); return { result: { presentationId: i.presentationId, slideIds: ids }, summary: `Added ${ids.length} slide${ids.length === 1 ? '' : 's'} to a presentation` } },
})
define({
  name: 'slides.write', service: 'docs', title: 'Change a text box on a slide',
  description: 'Replace all the text of one box on a slide (its id from slides_read). Mixed formatting inside the box is lost; for a few words use slides.replace.',
  input: z.object({ presentationId: z.string(), boxId: z.string(), text: z.string() }).strict(),
  async preview(i) { const { title, slide, box } = await slideBox(i.presentationId, i.boxId); return { title: `Change the ${box.kind} on slide ${slide.number} of “${title}”`, details: [{ label: 'Now', text: box.text || '(empty)' }, { label: 'After', text: i.text || '(empty)' }] } },
  async run(i) { const { title, slide, box } = await slideBox(i.presentationId, i.boxId); await api.slidesWrite(i.presentationId, box, i.text); return { result: { presentationId: i.presentationId, boxId: i.boxId }, summary: `Changed slide ${slide.number} of “${title}”` } },
})
define({
  name: 'slides.replace', service: 'docs', title: 'Replace text in a presentation',
  description: 'Replace every exact match of some text on all slides, keeping its formatting.',
  input: z.object({ presentationId: z.string(), find: z.string().min(1), replace: z.string() }).strict(),
  async preview(i) { const f = await api.driveGet('docs', i.presentationId); return { title: `Replace text in “${f.name}”`, details: [{ label: 'Find', text: i.find }, { label: 'Replace with', text: i.replace || '(nothing)' }] } },
  async run(i) { const n = await api.slidesReplace(i.presentationId, i.find, i.replace); return { result: { replaced: n }, summary: `Replaced ${n} match${n === 1 ? '' : 'es'} in a presentation` } },
})
define({
  name: 'slides.delete', service: 'docs', title: 'Delete a slide',
  description: 'Delete one slide (its id from slides_read). Always asks.',
  input: z.object({ presentationId: z.string(), slideId: z.string() }).strict(),
  always: () => true,
  async preview(i) {
    const p = await api.slidesRead(i.presentationId), s = p.slides.find(x => x.id === i.slideId)
    if (!s) throw new ActionError(`There is no slide ${i.slideId} in “${p.title}”. slides_read gives the ids.`, 'not_found')
    return { title: `Delete slide ${s.number} of “${p.title}”`, details: text('What it says', s.boxes.map(b => b.text).filter(Boolean).join('\n')) }
  },
  async run(i) { await api.slidesDelete(i.presentationId, i.slideId); return { result: { deleted: i.slideId }, summary: 'Deleted a slide from a presentation' } },
})

/* ── Photos (adding only: DevFlow can't change or remove what is already there) ── */

/** The photo to add, or why it can't be: checked before the person is asked, and again when it runs. */
async function photoOf(i: { name?: string; data?: string; localPath?: string; mime?: string }) {
  const { name, data } = fileOf(i)
  if (!/^(image|video)\//.test(i.mime ?? '')) throw new ActionError(`Google Photos takes only photos and videos${i.mime ? `, not ${i.mime}` : ': pass mime'}.`)
  const size = base64Size(data)
  if (size > MAX_PHOTO_BYTES) throw new ActionError(`That is ${sizeText(size)}; DevFlow adds files up to ${sizeText(MAX_PHOTO_BYTES)} to Google Photos.`)
  if (!addsPhotos(await getGoogle())) throw new ActionError('Google hasn’t allowed DevFlow to add photos yet, and only the person can allow it: ask them to add one photo in DevFlow once (Docs → Upload → Google Photos), then try again.', 'conflict')
  return { name, data, size }
}
define({
  name: 'photos.add', service: 'photos', title: 'Add to Google Photos',
  description: 'Add a photo or video to Google Photos: a file on this computer (localPath), or base64 data with name and mime. It goes into the library; removing it again is done in Google Photos.',
  input: z.object({ ...fileFields, mime: z.string().optional().describe('image/… or video/…; default: from localPath') }).strict(),
  async preview(i) {
    const { name, size } = await photoOf(i)
    return { title: `Add “${name}” to Google Photos`, details: [...text('From', i.localPath), ...text('Type', i.mime), { label: 'Size', text: sizeText(size) }] }
  },
  async run(i) {
    const { name, data } = await photoOf(i)
    const item = await api.photosAdd({ name, mime: i.mime!, bytes: base64ToBytes(data) })
    return { result: { photosId: item.id, url: item.productUrl }, summary: `Added “${name}” to Google Photos` }
  },
})

/* ── Into the gate ── */

addGateSource({
  owns: name => defs.has(name),
  names: () => [...defs.keys()],
  async prepare(name, raw, via, actor): Promise<GateItem> {
    const def = defs.get(name)!
    const account = await getGoogle()
    const service = def.anyFile && !account?.services.includes(def.service) ? 'docs' : def.service
    if (!account?.services.includes(service)) throw new ActionError(`${SERVICES[def.service].label} isn’t connected. The person can connect it in Settings → Connections.`, 'conflict')
    if (via === 'agent' && agentAccess(account, service) !== 'ask') throw new ActionError(`The person hasn’t allowed agents to change ${SERVICES[service].label}.`, 'conflict')
    const parsed = def.input.safeParse(raw ?? {})
    if (!parsed.success) throw new ActionError(`${name}: ${formatIssues(parsed.error)}`)
    // The person sees what they click on; only an agent's change has to be described first.
    const { title, details } = via === 'agent' ? await def.preview(parsed.data) : { title: def.title, details: [] }
    const scope = SERVICES[service].label
    return {
      name, input: parsed.data, title, details, always: def.always?.(parsed.data) ?? false, projectId: null, scope,
      async perform() {
        const out = await def.run(parsed.data)
        if (via === 'agent' || !def.minor) {
          await db.activity.put({ id: newId(), at: nowIso(), actor, via, action: `google:${name}`, summary: out.summary, projectId: null, targets: [] })
          emitChange('activity')
        }
        return out
      },
    }
  },
})
