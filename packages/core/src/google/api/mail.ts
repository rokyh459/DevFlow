import { GoogleError } from '../auth'
import { call, q, eachOf, patient } from './call'

export const GM = 'https://gmail.googleapis.com/gmail/v1/users/me'
export interface Mail { id: string; threadId: string; from: string; to: string; cc?: string; subject: string; date: string; snippet: string; text?: string; labels: string[]
  /** The Message-ID header, which an answer points at. */
  messageId?: string; html?: string; files?: MailFile[]
}
export interface MailFile { id: string; name: string; mime: string; size: number }
/** A message as Gmail sends it, and the parts it is made of. */
export interface GmailPart { mimeType?: string; filename?: string; headers?: { name: string; value: string }[]; body?: { data?: string; attachmentId?: string; size?: number }; parts?: GmailPart[] }
export interface GmailMessage { id: string; threadId: string; snippet?: string; labelIds?: string[]; internalDate?: string; sizeEstimate?: number; payload?: GmailPart }
export interface GmailThread { id: string; snippet?: string; messages?: GmailMessage[] }

export const header = (m: Pick<GmailMessage, 'payload'> | undefined, name: string) => m?.payload?.headers?.find(h => h.name.toLowerCase() === name.toLowerCase())?.value ?? ''
export const b64url = (s: string) => atob(s.replace(/-/g, '+').replace(/_/g, '/'))
const utf8 = (bin: string) => new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)))
/** The message's plain text, or its HTML with the tags taken out. */
function bodyText(part?: GmailPart): string {
  if (!part) return ''
  if (part.mimeType === 'text/plain' && part.body?.data) return utf8(b64url(part.body.data))
  const kids = part.parts ?? []
  const plain = kids.map(bodyText).find(Boolean)
  if (plain) return plain
  if (part.mimeType === 'text/html' && part.body?.data) return utf8(b64url(part.body.data)).replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
  return ''
}
/** Google writes the snippet as HTML text: "Don&#39;t". */
const unescape = (s: string) => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
const partsOf = (part?: GmailPart): GmailPart[] => (part ? [part, ...(part.parts ?? []).flatMap(partsOf)] : [])
/** The message as it was written, for reading on screen; agents get only its text. */
export const readable = (m: GmailMessage): Pick<Mail, 'html' | 'files'> => {
  const all = partsOf(m.payload)
  const html = all.find(p => p.mimeType === 'text/html' && p.body?.data && !p.filename)
  return { html: html && utf8(b64url(html.body!.data!)), files: all.filter(p => p.filename && p.body?.attachmentId).map(p => ({ id: p.body!.attachmentId!, name: p.filename!, mime: p.mimeType ?? '', size: p.body!.size ?? 0 })) }
}
export const toMail = (m: GmailMessage, full: boolean): Mail => ({
  id: m.id, threadId: m.threadId, from: header(m, 'From'), to: header(m, 'To'), subject: header(m, 'Subject'), date: header(m, 'Date'),
  ...(header(m, 'Cc') ? { cc: header(m, 'Cc') } : {}), ...(header(m, 'Message-ID') ? { messageId: header(m, 'Message-ID') } : {}), snippet: unescape(m.snippet ?? ''), labels: m.labelIds ?? [], ...(full ? { text: bodyText(m.payload).slice(0, 50_000) } : {}),
})
export async function mailSearch(text: string, limit = 20): Promise<Mail[]> {
  const list = await call<{ messages?: { id: string }[] }>('gmail', `${GM}/messages?${q({ q: text, maxResults: limit })}`)
  return Promise.all((list.messages ?? []).map(async m => toMail(await call<GmailMessage>('gmail', `${GM}/messages/${m.id}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date`), false)))
}
export const mailRead = async (id: string) => toMail(await call<GmailMessage>('gmail', `${GM}/messages/${id}?format=full`), true)
export interface MailThread { id: string; subject: string; people: string[]; date: number; snippet: string; count: number; unread: boolean; starred: boolean; draft: boolean; labels: string[] }
export interface MailLabel { id: string; name: string; type: 'system' | 'user'; threadsUnread?: number }
export const META = ['From', 'To', 'Subject', 'Date'].map(h => `metadataHeaders=${h}`).join('&')
const nameOf = (address: string) => address.replace(/<[^>]*>/, '').replace(/^\s*"?|"?\s*$/g, '').trim() || address.replace(/[<>]/g, '')
export function toThread(t: GmailThread, box?: string): MailThread {
  const mails = t.messages ?? []
  const last = mails[mails.length - 1]
  const labels = [...new Set(mails.flatMap(m => m.labelIds ?? []))]
  // In Sent and Drafts every sender is you: who it went to says more.
  const who = mails.map(m => ((box === 'SENT' || box === 'DRAFT') ? `To: ${header(m, 'To').split(',').map(nameOf).join(', ') || 'nobody yet'}` : (m.labelIds ?? []).includes('SENT') ? 'me' : nameOf(header(m, 'From'))))
  return {
    id: t.id, subject: header(mails[0], 'Subject'), people: [...new Set(who)], date: Number(last?.internalDate) || 0, snippet: unescape(last?.snippet ?? t.snippet ?? ''), count: mails.length,
    unread: labels.includes('UNREAD'), starred: labels.includes('STARRED'), draft: labels.includes('DRAFT'), labels,
  }
}
/** One page of conversations: in a label (INBOX, SENT …), or found with Gmail's own search. */
export async function mailThreads(opts: { label?: string; text?: string; page?: string; limit?: number }) {
  const list = await call<{ threads?: { id: string }[]; nextPageToken?: string }>('gmail', `${GM}/threads?${q({ q: opts.text, labelIds: opts.label, maxResults: opts.limit ?? 25, pageToken: opts.page, includeSpamTrash: opts.label === 'SPAM' || opts.label === 'TRASH' || undefined })}`)
  const threads = await eachOf(list.threads ?? [], async t => toThread(await call<GmailThread>('gmail', `${GM}/threads/${t.id}?format=metadata&${META}`), opts.label))
  return { threads, nextPageToken: list.nextPageToken }
}
export async function mailThread(id: string): Promise<Mail[]> {
  const t = await call<{ messages?: GmailMessage[] }>('gmail', `${GM}/threads/${id}?format=full`)
  return (t.messages ?? []).map(m => ({ ...toMail(m, true), ...readable(m) }))
}
/* ── For downloads ── */
export async function threadIds(opts: { label?: string; text?: string; page?: string }): Promise<{ ids: string[]; next?: string }> {
  const r = await patient(() => call<{ threads?: { id: string }[]; nextPageToken?: string }>('gmail', `${GM}/threads?${q({ q: opts.text, labelIds: opts.label, maxResults: 500, pageToken: opts.page, includeSpamTrash: opts.label === 'SPAM' || opts.label === 'TRASH' || undefined })}`))
  return { ids: (r.threads ?? []).map(t => t.id), next: r.nextPageToken }
}
export const threadMessages = async (id: string) => ((await patient(() => call<{ messages?: GmailMessage[] }>('gmail', `${GM}/threads/${id}?format=metadata&metadataHeaders=Subject`))).messages ?? [])
  .map(m => ({ id: m.id, subject: header(m, 'Subject'), at: Number(m.internalDate ?? 0), size: Number(m.sizeEstimate ?? 0), draft: !!m.labelIds?.includes('DRAFT') }))
/** A message just as it was sent, attachments and all: what an .eml file is. */
export const mailRaw = async (id: string) => Uint8Array.from(b64url((await patient(() => call<{ raw: string }>('gmail', `${GM}/messages/${id}?format=raw`))).raw), c => c.charCodeAt(0))

/* ── For notifications: what is new since last time ── */

export const mailProfile = () => call<{ historyId: string }>('gmail', `${GM}/profile`)
/** Mail added to the inbox since `historyId`. Null when Google no longer keeps that far back: start again from now. */
export async function mailAdded(historyId: string): Promise<{ added: { id: string; threadId: string; labels: string[] }[]; historyId: string } | null> {
  const added: { id: string; threadId: string; labels: string[] }[] = []
  let page: string | undefined, last = historyId
  for (let n = 0; n < 5; n++) {
    const r = await call<{ history?: { messagesAdded?: { message: { id: string; threadId: string; labelIds?: string[] } }[] }[]; historyId?: string; nextPageToken?: string }>('gmail', `${GM}/history?${q({ startHistoryId: historyId, historyTypes: 'messageAdded', labelId: 'INBOX', pageToken: page, maxResults: 100 })}`)
      .catch(e => { if ((e as GoogleError).status === 404) return null; throw e })
    if (!r) return null
    for (const h of r.history ?? []) for (const { message: m } of h.messagesAdded ?? []) added.push({ id: m.id, threadId: m.threadId, labels: m.labelIds ?? [] })
    last = r.historyId ?? last
    if (!r.nextPageToken) break
    page = r.nextPageToken
  }
  return { added, historyId: last }
}
export const mailHead = async (id: string) => toMail(await call<GmailMessage>('gmail', `${GM}/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`), false)
