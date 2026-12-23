import type { CalEvent } from './api'

/** Calendar events and people as the files other apps import: .ics (RFC 5545) and .vcf (RFC 2426). */

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r\n?|\n/g, '\\n').replace(/[;,]/g, c => `\\${c}`)
const param = (s: string) => `"${s.replace(/["\r\n]/g, ' ')}"`
/** Lines are at most 75 bytes; what is longer goes on in the next, after a space. A letter is never cut in two. */
export function fold(line: string) {
  const out: string[] = [], bytes = new TextEncoder()
  let part = '', size = 0
  for (const c of line) {
    const n = bytes.encode(c).length
    if (size + n > 74) { out.push(part); part = ' '; size = 1 }
    part += c; size += n
  }
  return [...out, part].join('\r\n')
}
const plain = (s: string) => (/<[a-z][^>]*>/i.test(s) ? s.replace(/<br\s*\/?>|<\/(p|div|li)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\n{3,}/g, '\n\n').trim() : s)

const two = (n: number) => String(n).padStart(2, '0')
const utc = (ms: number) => `${new Date(ms).toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`

/* ── Time zones ── */

const formats = new Map<string, Intl.DateTimeFormat | null>()
function formatOf(zone: string) {
  if (!formats.has(zone)) {
    let f: Intl.DateTimeFormat | null = null
    try { f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }) } catch { /* not a zone this browser knows: written in UTC */ }
    formats.set(zone, f)
  }
  return formats.get(zone)!
}
/** How far a zone is from UTC at a moment, in ms. */
function offset(zone: string, ms: number) {
  const p = Object.fromEntries(formatOf(zone)!.formatToParts(ms).map(x => [x.type, Number(x.value)]))
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000
}
const there = (zone: string, ms: number) => utc(ms + offset(zone, ms)).slice(0, -1)
const sign = (ms: number) => { const m = Math.abs(Math.round(ms / 60_000)); return `${ms < 0 ? '-' : '+'}${two(Math.floor(m / 60))}${two(m % 60)}` }
const WEEK = 7 * 86_400_000
/** The zone's changes between summer and winter time, one by one: what repeats keeps its hour over them. */
function zoneLines(zone: string, from: number, to: number) {
  const step = (at: number, was: number, is: number) => { const kind = is > was ? 'DAYLIGHT' : 'STANDARD'; return [`BEGIN:${kind}`, `DTSTART:${utc(at + was).slice(0, -1)}`, `TZOFFSETFROM:${sign(was)}`, `TZOFFSETTO:${sign(is)}`, `END:${kind}`] }
  let was = offset(zone, from)
  const out = ['BEGIN:VTIMEZONE', `TZID:${zone}`, ...step(from, was, was)]
  for (let at = from; at < to; at += WEEK) {
    const is = offset(zone, at + WEEK)
    if (is === was) continue
    let a = at, b = at + WEEK
    while (b - a > 1000) { const m = Math.floor((a + b) / 2000) * 1000; if (m <= a) break; if (offset(zone, m) === was) a = m; else b = m }
    out.push(...step(b, was, is)); was = is
  }
  return [...out, 'END:VTIMEZONE']
}

/* ── Events ── */

const YEARS = 10 * 366 * 86_400_000
type When = CalEvent['start']
const PART: Record<string, string> = { accepted: 'ACCEPTED', declined: 'DECLINED', tentative: 'TENTATIVE', needsAction: 'NEEDS-ACTION' }

/**
 * Events as one calendar. Ones that repeat may come as Google keeps them, once with their rule and the days that differ
 * after it, or day by day; then each day is an event of its own.
 */
export function toIcs(events: CalEvent[], name: string, now = Date.now()): string {
  const masters = new Map(events.filter(e => e.recurrence?.length).map(e => [e.id, e]))
  const zoneOf = (e: CalEvent) => { const z = (masters.get(e.recurringEventId ?? '') ?? e).start?.timeZone; return z && z !== 'UTC' && formatOf(z) ? z : null }
  const zones = new Map<string, number>()
  const at = (key: string, w: When, zone: string | null) => {
    if (w.date) return `${key};VALUE=DATE:${w.date.replace(/-/g, '')}`
    const ms = Date.parse(w.dateTime!)
    if (!zone) return `${key}:${utc(ms)}`
    zones.set(zone, Math.min(zones.get(zone) ?? ms, ms))
    return `${key};TZID=${zone}:${there(zone, ms)}`
  }
  const dropped = new Map<string, string[]>()
  for (const e of events) if (e.status === 'cancelled' && e.originalStartTime && masters.has(e.recurringEventId ?? '')) dropped.set(e.recurringEventId!, [...(dropped.get(e.recurringEventId!) ?? []), at('EXDATE', e.originalStartTime, zoneOf(e))])
  const body = events.filter(e => e.status !== 'cancelled' && e.start).flatMap(e => {
    const master = masters.get(e.recurringEventId ?? ''), zone = e.recurrence?.length || master ? zoneOf(e) : null
    return [
      'BEGIN:VEVENT', `UID:${master ? master.iCalUID ?? `${master.id}@google.com` : e.recurringEventId ? `${e.id}@google.com` : e.iCalUID ?? `${e.id}@google.com`}`, `DTSTAMP:${utc(e.updated ? Date.parse(e.updated) : now)}`,
      at('DTSTART', e.start, zone), ...(e.end ? [at('DTEND', e.end, zone)] : []),
      ...(e.recurrence ?? []), ...(dropped.get(e.id) ?? []), ...(master && e.originalStartTime ? [at('RECURRENCE-ID', e.originalStartTime, zone)] : []),
      `SUMMARY:${esc(e.summary || '(no title)')}`, ...(e.location ? [`LOCATION:${esc(e.location)}`] : []),
      ...(e.description || e.hangoutLink ? [`DESCRIPTION:${esc([e.description && plain(e.description), e.hangoutLink && `Google Meet: ${e.hangoutLink}`].filter(Boolean).join('\n\n'))}`] : []),
      ...(e.htmlLink ? [`URL:${e.htmlLink}`] : []), ...(e.status === 'tentative' ? ['STATUS:TENTATIVE'] : ['STATUS:CONFIRMED']),
      ...(e.attendees?.length && e.organizer?.email ? [`ORGANIZER;CN=${param(e.organizer.displayName ?? e.organizer.email)}:mailto:${e.organizer.email}`] : []),
      ...(e.attendees ?? []).map(a => `ATTENDEE;CN=${param(a.displayName ?? a.email)};PARTSTAT=${PART[a.responseStatus ?? ''] ?? 'NEEDS-ACTION'}:mailto:${a.email}`),
      'END:VEVENT',
    ]
  })
  return `${['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//DevFlow//Calendar//EN', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${esc(name)}`,
    ...[...zones].flatMap(([zone, from]) => zoneLines(zone, from - WEEK, now + YEARS)), ...body, 'END:VCALENDAR'].map(fold).join('\r\n')}\r\n`
}

/* ── People ── */

export interface Person { name: string; given?: string; family?: string; emails: string[]; phones: string[]; company?: string; role?: string; addresses: string[]; birthday?: string; note?: string; links: string[] }

export const toVcf = (people: Person[]) => people.map(p => `${[
  'BEGIN:VCARD', 'VERSION:3.0', `FN:${esc(p.name || p.emails[0] || p.phones[0] || p.company || 'No name')}`, `N:${esc(p.family ?? '')};${esc(p.given ?? (p.family ? '' : p.name))};;;`,
  ...p.emails.map(e => `EMAIL;TYPE=INTERNET:${esc(e)}`), ...p.phones.map(t => `TEL:${esc(t)}`), ...(p.company ? [`ORG:${esc(p.company)}`] : []), ...(p.role ? [`TITLE:${esc(p.role)}`] : []),
  ...p.addresses.map(a => `ADR:;;${esc(a)};;;;`), ...(p.birthday ? [`BDAY:${p.birthday}`] : []), ...p.links.map(u => `URL:${u.replace(/[\r\n]/g, '')}`), ...(p.note ? [`NOTE:${esc(p.note)}`] : []), 'END:VCARD',
].map(fold).join('\r\n')}\r\n`).join('')
