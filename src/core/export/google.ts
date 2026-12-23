import { db } from '../../database/db'
import { allCalendarEvents, allContacts, allEvents, calendars, driveBrowse, DRIVE_TYPE, mailRaw, mailThread, patient, threadIds, threadMessages, type Cal, type CalEvent, type DriveFile, type Mail } from '../google/api'
import { getGoogle, type GoogleAccount } from '../google/auth'
import type { GoogleService } from '../google/config'
import { toIcs, toVcf, type Person } from '../google/ics'
import { FORM, savedBytes, savedName, savedType } from '../google/save'
import { isLive } from '../model/plan'
import { Bundle, safeName, type OutFile } from './bundle'
import { tableFile, type TableFormat } from './table'
import { TEXT_TYPE, writeTexts, type TextFormat, type Written } from './texts'
import { Records } from './records'

/** What Google keeps, as files other programs open: mail as .eml, calendars as .ics, people as .vcf, Docs as Office files. */

const dayOf = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const nameOf = (c: Cal) => c.summaryOverride ?? c.summary

/** A part that couldn't even be listed is named among what isn't there, and the others go on. */
async function attempt(out: Bundle, dir: string, name: string, signal: AbortSignal, find: () => Promise<unknown>) {
  try { await find() } catch (e) { signal.throwIfAborted(); out.add(dir, safeName(name), () => { throw e }) }
}

/* ── Drive ── */

/** Files, and folders with everything in them. */
export async function addDrive(out: Bundle, dir: string, service: GoogleService, files: DriveFile[], signal: AbortSignal, as?: string, seen = new Set<string>()): Promise<void> {
  for (const f of files) {
    signal.throwIfAborted()
    if (seen.has(f.id)) continue
    seen.add(f.id)
    if (f.mimeType !== DRIVE_TYPE.folder) out.add(dir, safeName(savedName(f, as)), () => savedBytes(service, f, as), savedType(f, as), Number(f.size ?? 0))
    else {
      const inside = out.folder(dir, f.name)
      await attempt(out, inside, 'The files of this folder', signal, async () => addDrive(out, inside, service, await everyPage(page => driveBrowse(service, { view: 'folder', folder: f.id, limit: 100, page }).then(r => ({ items: r.files, next: r.nextPageToken })), signal), signal, as, seen))
    }
  }
}
export async function everyPage<T>(load: (page?: string) => Promise<{ items: T[]; next?: string }>, signal: AbortSignal, most = Infinity): Promise<T[]> {
  const items: T[] = []
  let page: string | undefined
  do { signal.throwIfAborted(); const r = await load(page); items.push(...r.items); page = r.next } while (page && items.length < most)
  return items
}

/* ── Gmail ── */

/** Newest first; every message is a request or two, and Google allows only so many. */
export const MOST_MAIL = 500
export interface MailWanted { ids: string[]; /** There were more than MOST_MAIL. */ cut: boolean }
export async function findMail(opts: { label?: string; text?: string }, signal: AbortSignal): Promise<MailWanted> {
  const ids = await everyPage(page => threadIds({ ...opts, page }).then(r => ({ items: r.ids, next: r.next })), signal, MOST_MAIL + 1)
  return { ids: ids.slice(0, MOST_MAIL), cut: ids.length > MOST_MAIL }
}
/** `eml`: just as sent, with attachments. `mbox`: that, all in one file for a mail program. The others are to read, without them. */
export type MailFormat = 'eml' | 'mbox' | 'html' | 'txt' | 'docx'
/** Conversations: one message is one .eml, with its attachments in it; more are a folder of them. */
export async function addMail(out: Bundle, dir: string, ids: string[], signal: AbortSignal, as: MailFormat = 'eml', name = 'Mail') {
  if (as !== 'eml' && as !== 'mbox') {
    await Promise.all((await mailWritten(ids, signal)).map(async r => {
      if ('failed' in r) return out.add(dir, 'Conversation.html', () => { throw r.failed })
      const file = ids.length > 1 ? `${dayOf(r.last)} ${r.name}` : r.name
      return out.add(dir, `${safeName(file)}.${as}`, () => writeTexts(r.texts, as as TextFormat, r.name), TEXT_TYPE[as as TextFormat])
    }))
    return
  }
  const found: (() => void)[] = [], raw: { id: string; at: number }[] = []
  await some(ids, signal, async (id, n) => {
    const messages = await threadMessages(id)
    found[n] = () => {
      if (!messages.length) return
      if (as === 'mbox') { raw.push(...messages.filter(m => !m.draft)); return }
      const subject = messages[0].subject || '(no subject)', last = messages[messages.length - 1]
      const to = messages.length > 1 && ids.length > 1 ? out.folder(dir, `${dayOf(last.at)} ${subject}`) : dir
      for (const m of messages) out.add(to, safeName(`${dayOf(m.at)} ${m.draft ? 'Draft ' : ''}${m.subject || '(no subject)'}.eml`), () => mailRaw(m.id), 'message/rfc822', m.size)
    }
  }, (n, e) => { found[n] = () => { out.add(dir, 'Conversation.eml', () => { throw e }) } })
  found.forEach(add => add())
  if (raw.length) out.add(dir, `${safeName(name)}.mbox`, async () => {
    const parts: BlobPart[] = Array.from({ length: raw.length }, () => '')
    await some(raw, signal, async (m, n) => { parts[n] = mboxPart(await mailRaw(m.id), m.at) as BlobPart })
    return new Blob(parts, { type: 'application/mbox' })
  }, 'application/mbox')
}
/** Six at a time. Without `failed` the first that fails ends it. */
async function some<T>(list: T[], signal: AbortSignal, one: (x: T, n: number) => Promise<unknown>, failed?: (n: number, e: unknown) => void) {
  let next = 0
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (next < list.length) {
      signal.throwIfAborted()
      const n = next++
      try { await one(list[n], n) } catch (e) { signal.throwIfAborted(); if (!failed) throw e; failed(n, e) }
    }
  }))
}
/** One message in an .mbox: a line that says when, then the message, where a line that looks like the next one's start gets a mark. */
export function mboxPart(raw: Uint8Array, at: number): Uint8Array {
  let text = ''
  for (let i = 0; i < raw.length; i += 32_768) text += String.fromCharCode(...raw.subarray(i, i + 32_768))
  const d = new Date(at).toUTCString().replace(/^(\w+), (\d+) (\w+) (\d+) ([\d:]+) GMT$/, (_, day, n, month, year, time) => `${day} ${month} ${String(Number(n)).padStart(2)} ${time} ${year}`)
  const all = `From MAILER-DAEMON ${d}\n${text.replace(/\r\n/g, '\n').replace(/^(>*From )/gm, '>$1').replace(/\n*$/, '')}\n\n`
  return Uint8Array.from(all, c => c.charCodeAt(0))
}

const html = (s: string) => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!)
const messageText = (m: Mail): Written => ({
  name: m.subject || '(no subject)', title: m.subject || '(no subject)', projectId: null, page: true, sent: true,
  description: [`From ${m.from}`, m.to && `to ${m.to}`, m.cc && `copy to ${m.cc}`, m.date].filter(Boolean).join(', '),
  body: `${m.html ?? (m.text ?? '').split(/\n{2,}/).map(p => `<p>${html(p).replaceAll('\n', '<br>')}</p>`).join('')}${m.files?.length ? `<hr><p>Attached: ${m.files.map(f => html(f.name)).join(', ')}</p>` : ''}`,
})
type Conversation = { name: string; last: number; texts: Written[] } | { failed: unknown }
/** Conversations to read, in the order asked for. */
export async function mailWritten(ids: string[], signal: AbortSignal): Promise<Conversation[]> {
  const got: Conversation[] = []
  await some(ids, signal, async (id, n) => {
    const mails = await patient(() => mailThread(id))
    got[n] = { name: mails[0]?.subject || '(no subject)', last: Date.parse(mails.at(-1)?.date ?? '') || Date.now(), texts: mails.map(messageText) }
  }, (n, e) => { got[n] = { failed: e } })
  return got.filter(c => 'failed' in c || c.texts.length)
}

/* ── Calendar ── */

export type EventFormat = 'ics' | TableFormat
/** One file for each calendar. With `span` only what is on in it, else all there ever was, with what repeats kept as a rule. */
export async function addCalendars(out: Bundle, dir: string, list: Cal[], signal: AbortSignal, span?: { from: string; to: string }, as: EventFormat = 'ics') {
  for (const c of list) await attempt(out, dir, `${nameOf(c)}.${as}`, signal, async () => {
    signal.throwIfAborted()
    const events = await (span ? allEvents(c.id, span.from, span.to) : allCalendarEvents(c.id, signal))
    if (!events.some(e => e.status !== 'cancelled')) return
    const { path, read, type } = eventsFile(events, nameOf(c), as)
    out.add(dir, path, read, type)
  })
}
const when = (t: CalEvent['start']) => t.date ?? (t.dateTime ? new Date(t.dateTime) : '')
const eventRows = (events: CalEvent[]) => [['Event', 'Starts', 'Ends', 'All day', 'Place', 'Guests', 'Repeats', 'About', 'Link'],
  ...events.filter(e => e.status !== 'cancelled').map(e => [e.summary || '(no title)', when(e.start),
    // Google ends a whole day on the day after it.
    e.end.date ? new Date(Date.parse(e.end.date) - 86_400_000).toISOString().slice(0, 10) : when(e.end), e.start.date ? 'Yes' : '', e.location, e.attendees?.map(a => a.displayName ?? a.email).join('; '), e.recurrence?.join(' '),
    e.description?.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''), e.htmlLink])]
export const eventsFile = (events: CalEvent[], name: string, as: EventFormat = 'ics'): OutFile => as === 'ics'
  ? { path: safeName(`${name}.ics`), read: () => toIcs(events, name), type: 'text/calendar' } : tableFile(name, eventRows(events), as)

/* ── Contacts ── */

const peopleRows = (people: Person[]) => [['Name', 'Email', 'Phone', 'Company', 'Role', 'Address', 'Birthday', 'Links', 'Notes'],
  ...people.map(p => [p.name, p.emails.join('; '), p.phones.join('; '), p.company, p.role, p.addresses.join('; ').replace(/\s*\n\s*/g, ', '), p.birthday, p.links.join('; '), p.note])]
export type PeopleFormat = 'vcf' | TableFormat
/** Saved contacts for a phone or mail app and as a table, or as just one of them; and the people written to who aren't saved. */
export async function addContacts(out: Bundle, dir: string, signal: AbortSignal, as?: PeopleFormat) {
  const { saved, others } = await allContacts(signal)
  const put = (people: Person[], name: string, f: PeopleFormat) => { if (f === 'vcf') out.add(dir, `${name}.vcf`, () => toVcf(people), 'text/vcard'); else { const { path, read, type } = tableFile(name, peopleRows(people), f); out.add(dir, path, read, type) } }
  if (saved.length) for (const f of as ? [as] : ['vcf', 'csv'] as const) put(saved, 'Contacts', f)
  if (others.length) put(others, 'People you have written to', as ?? 'csv')
}

/* ── Everything ── */

/** Pictures and videos brought into DevFlow: Google lets apps see no others. */
export const photoDocs = async () => (await db.docs.toArray()).filter(d => isLive(d) && d.format === 'file' && /^(image|video)\//.test(d.file?.mime ?? ''))

const FOLDER: Record<GoogleService, string> = { gmail: 'Gmail', calendar: 'Calendar', drive: 'Drive', docs: 'Docs, Sheets and Slides', photos: 'Photos', contacts: 'Contacts', forms: 'Forms' }
export interface GoogleFormats { files?: string; mail?: MailFormat; events?: EventFormat; people?: PeopleFormat }
/** Whole services, each in a folder. `onCut`: Gmail had more than fits. */
export async function googleFiles(services: GoogleService[], signal: AbortSignal, onCut?: () => void, as: GoogleFormats = {}): Promise<OutFile[]> {
  const out = new Records(), google: GoogleAccount | null = await getGoogle()
  // Drive and Docs show the same files; either may list them.
  const files: GoogleService = google?.services.includes('drive') ? 'drive' : 'docs', seen = new Set<string>()
  const ofType = (types: string[]) => everyPage(page => driveBrowse(files, { types, limit: 100, page }).then(r => ({ items: r.files, next: r.nextPageToken })), signal)
  const find: Record<GoogleService, (dir: string) => Promise<unknown>> = {
    gmail: async dir => { const { ids, cut } = await findMail({}, signal); if (cut) onCut?.(); await addMail(out, dir, ids, signal, as.mail, 'Gmail') },
    calendar: async dir => addCalendars(out, dir, await calendars(), signal, undefined, as.events),
    drive: async dir => addDrive(out, dir, 'drive', await everyPage(page => driveBrowse('drive', { view: 'folder', limit: 100, page }).then(r => ({ items: r.files, next: r.nextPageToken })), signal), signal, as.files, seen),
    docs: async dir => addDrive(out, dir, files, await ofType([DRIVE_TYPE.doc, DRIVE_TYPE.sheet, DRIVE_TYPE.slides]), signal, as.files, seen),
    photos: async dir => { for (const d of await photoDocs()) await out.attached(dir, d) },
    contacts: dir => addContacts(out, dir, signal, as.people),
    forms: async dir => addDrive(out, dir, files, await ofType([FORM]), signal, as.files, seen),
  }
  // Drive first: what is in it keeps its folders there, and isn't there again among the Docs or Forms.
  for (const s of (Object.keys(FOLDER) as GoogleService[]).sort((a, b) => Number(b === 'drive') - Number(a === 'drive'))) if (services.includes(s)) await attempt(out, '', FOLDER[s], signal, () => find[s](`${FOLDER[s]}/`))
  return out.files
}
