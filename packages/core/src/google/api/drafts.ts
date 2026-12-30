import { bytesToBase64 } from '../../b64'
import { call, q, eachOf } from './call'
import { GM, header, toMail, readable, type GmailMessage } from './mail'

/** A plain-text message, as Gmail wants it (RFC 2822, base64url). */
const oneLine = (s: string) => s.replace(/[\r\n]+/g, ' ').trim()
export function rawMail(m: { to: string; subject: string; text: string; cc?: string; inReplyTo?: string }) {
  const b64 = (s: string) => bytesToBase64(new TextEncoder().encode(s))
  const enc = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`)
  // One line each, so nothing in a field can add a header of its own.
  m = { ...m, to: oneLine(m.to), subject: oneLine(m.subject), ...(m.cc ? { cc: oneLine(m.cc) } : {}), ...(m.inReplyTo ? { inReplyTo: oneLine(m.inReplyTo) } : {}) }
  const people = (s: string) => s.replace(/(^|,)\s*"?([^",<]*[^\x20-\x7e][^",<]*?)"?\s*(?=<)/g, (_, c, name) => `${c}${c ? ' ' : ''}${enc(name.trim())} `)
  const lines = [`To: ${people(m.to)}`, ...(m.cc ? [`Cc: ${people(m.cc)}`] : []), `Subject: ${enc(m.subject)}`, ...(m.inReplyTo ? [`In-Reply-To: ${m.inReplyTo}`, `References: ${m.inReplyTo}`] : []), 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64(m.text).replace(/.{76}/g, '$&\r\n')]
  return b64(lines.join('\r\n')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
export const draftCreate = (raw: string, threadId?: string) => call<{ id: string; message: { id: string } }>('gmail', `${GM}/drafts`, { method: 'POST', json: { message: { raw, ...(threadId ? { threadId } : {}) } } })
export const draftUpdate = (id: string, raw: string, threadId?: string) => call<{ id: string; message: { id: string } }>('gmail', `${GM}/drafts/${id}`, { method: 'PUT', json: { message: { raw, ...(threadId ? { threadId } : {}) } } })
export const draftDelete = (id: string) => call('gmail', `${GM}/drafts/${id}`, { method: 'DELETE' })
/** The draft a message belongs to: Gmail names the two differently. */
export async function draftOf(messageId: string): Promise<string | null> {
  let page: string | undefined
  do {
    const r = await call<{ drafts?: { id: string; message: { id: string } }[]; nextPageToken?: string }>('gmail', `${GM}/drafts?${q({ maxResults: 100, pageToken: page })}`)
    const hit = r.drafts?.find(d => d.message.id === messageId)
    if (hit) return hit.id
    page = r.nextPageToken
  } while (page)
  return null
}
export const draftSend = (id: string) => call<{ id: string; threadId: string }>('gmail', `${GM}/drafts/send`, { method: 'POST', json: { id } })
/** Drafts with their own ids, newest first. */
export async function draftList(limit = 15) {
  const r = await call<{ drafts?: { id: string }[] }>('gmail', `${GM}/drafts?${q({ maxResults: limit })}`)
  return eachOf(r.drafts ?? [], async d => { const { draftId, to, subject, snippet, date } = await draftGet(d.id); return { draftId, to, subject, snippet, date } })
}
export async function draftGet(id: string) {
  const d = await call<{ id: string; message: GmailMessage }>('gmail', `${GM}/drafts/${id}?format=full`)
  return { draftId: d.id, inReplyTo: header(d.message, 'In-Reply-To') || undefined, ...toMail(d.message, true), files: readable(d.message).files }
}
