import { z } from 'zod'
import { db } from '../../database/db'
import { ActionError, execute } from '../../actions/registry'
import * as api from '../api'
import { projectLabel, projectLabelName } from '../links'
import { isLive } from '../../model/plan'
import { define, text, type Detail } from './define'
import { projectNamed } from './calendar'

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
