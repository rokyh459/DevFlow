import { call, eachOf } from './call'
import { type MailLabel, GM, b64url, toThread, META, type GmailThread } from './mail'

export const mailLabels = () => call<{ labels?: MailLabel[] }>('gmail', `${GM}/labels`).then(r => r.labels ?? [])
export const labelCreate = (name: string) => call<MailLabel>('gmail', `${GM}/labels`, { method: 'POST', json: { name, labelListVisibility: 'labelShow', messageListVisibility: 'show' } })
export const labelRename = (id: string, name: string) => call<MailLabel>('gmail', `${GM}/labels/${encodeURIComponent(id)}`, { method: 'PATCH', json: { name } })
export const mailLabel = (id: string) => call<MailLabel>('gmail', `${GM}/labels/${encodeURIComponent(id)}`)
export const mailFile = async (messageId: string, id: string) =>
  Uint8Array.from(b64url((await call<{ data: string }>('gmail', `${GM}/messages/${messageId}/attachments/${id}`)).data), c => c.charCodeAt(0))
export const threadLabel = (id: string, change: { add?: string[]; remove?: string[] }) => call('gmail', `${GM}/threads/${id}/modify`, { method: 'POST', json: { addLabelIds: change.add ?? [], removeLabelIds: change.remove ?? [] } })
/** "Invoice for May, from Ana": how a person knows a conversation. */
/** One conversation as a list shows it: subject, people, date. */
export const threadSummary = async (id: string) => toThread(await call<GmailThread>('gmail', `${GM}/threads/${id}?format=metadata&${META}`))
export const threadSummaries = (ids: string[]) => eachOf(ids, threadSummary)
export const threadNames = (ids: string[]) => eachOf(ids, async id => { const t = toThread(await call<GmailThread>('gmail', `${GM}/threads/${id}?format=metadata&${META}`)); return `${t.subject || '(no subject)'}, from ${t.people.join(', ')}` })
export const threadTrash = (id: string, out = false) => call('gmail', `${GM}/threads/${id}/${out ? 'untrash' : 'trash'}`, { method: 'POST' })
