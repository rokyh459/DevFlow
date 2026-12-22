import { db } from '../../../database/db'
import { shortHash } from '../../google/ids'
import { labelName } from '../../google/links'
import { EVENT_ROUTINE } from '../../google/routines'
import { googleSpace } from '../../google/space'
import { readAccountState, writeAccountState } from './account'
import { getGoogle, type GoogleAccount } from '../../google/auth'
import { allEvents, calendars, driveChanges, driveComments, driveStartToken, mailAdded, mailHead, mailLabels, mailProfile, type CalEvent } from '../../google/api'
import { kindOn } from '../gate'
import type { NotifyInput } from '../notify'
import type { NotifyPrefs } from '../prefs'

/*
 * Google, for the services that are connected: events about to start, new mail, comments and shares in Drive.
 * Each remembers where it stopped in kv, so it tells only what is new; the first run only remembers.
 */

const MIN = 60_000
const wanted = (prefs: NotifyPrefs, kind: string) => prefs.enabled && prefs.sources.google && kindOn(prefs, kind)

/* ── Calendar: the next two hours are read every five minutes; each minute tells what starts soon ── */

interface Upcoming { id: string; cal: string; title: string; start: number; place: string; url: string | null }
const CAL = 'notify:calendar'

const declined = (e: CalEvent) => e.attendees?.some(a => a.self && a.responseStatus === 'declined')
export function calendarNotices(upcoming: Upcoming[], lead: number, now: number): NotifyInput[] {
  return upcoming.filter(e => e.start - lead * MIN <= now && now < e.start).map(e => {
    const mins = Math.max(1, Math.round((e.start - now) / MIN))
    return {
      kind: 'google.calendar', dedupeKey: `cal:${e.id}:${e.start}`, route: `google/calendar?event=${encodeURIComponent(e.id)}&cal=${encodeURIComponent(e.cal)}`, url: e.url,
      title: e.title, body: `In ${mins} min, at ${new Date(e.start).toTimeString().slice(0, 5)}${e.place ? ` · ${e.place}` : ''}`,
    }
  })
}

async function calendarSource(prefs: NotifyPrefs, now: number, acct: string) {
  let state = await readAccountState<{ at: number; upcoming: Upcoming[] }>(CAL, acct, { at: 0, upcoming: [] })
  if (now - state.at > 5 * MIN) {
    const cals = (await calendars()).filter(c => c.selected || c.primary).slice(0, 10)
    const from = new Date(now - MIN).toISOString(), to = new Date(now + (prefs.calendarLead + 120) * MIN).toISOString()
    const upcoming: Upcoming[] = []
    for (const c of cals) {
      for (const e of await allEvents(c.id, from, to).catch(() => [] as CalEvent[])) {
        if (!e.start.dateTime || e.status === 'cancelled' || declined(e) || e.extendedProperties?.private?.[EVENT_ROUTINE]) continue // a routine has a reminder of its own
        upcoming.push({ id: e.id, cal: c.id, title: e.summary || '(No title)', start: Date.parse(e.start.dateTime), place: e.location ?? '', url: e.hangoutLink ?? e.htmlLink ?? null })
      }
    }
    state = { at: now, upcoming }
    await writeAccountState(CAL, acct, state)
  }
  return calendarNotices(state.upcoming, prefs.calendarLead, now)
}

/* ── Gmail: what came into the inbox since the last history id ── */

const GMAIL = 'notify:gmail'
const MANY = 8
const nameOf = (from: string) => from.replace(/<[^>]*>/, '').replace(/^\s*"?|"?\s*$/g, '').trim() || from

async function gmailSource(prefs: NotifyPrefs, acct: string): Promise<NotifyInput[]> {
  const historyId = await readAccountState<string | null>(GMAIL, acct, null)
  if (!historyId) { await writeAccountState(GMAIL, acct, (await mailProfile()).historyId); return [] }
  const r = await mailAdded(historyId)
  if (!r) { await writeAccountState(GMAIL, acct, (await mailProfile()).historyId); return [] }
  await writeAccountState(GMAIL, acct, r.historyId)
  const fresh = r.added.filter(m => m.labels.includes('INBOX') && !m.labels.includes('SENT') && !m.labels.includes('DRAFT'))
  if (!fresh.length) return []
  // Mail in a project's label (DevFlow/<name>) belongs to that project, so muting the project mutes it.
  const { labelRoot } = await googleSpace()
  const projects = new Map((await db.projects.toArray()).filter(p => !p.deletedAt).map(p => [labelName(p.name, labelRoot), p.id]))
  const labelProject = new Map((fresh.some(m => m.labels.some(l => l.startsWith('Label_'))) ? await mailLabels() : []).filter(l => projects.has(l.name)).map(l => [l.id, projects.get(l.name)!]))
  const projectOf = (labels: string[]) => labels.map(l => labelProject.get(l)).find(Boolean) ?? null
  const shown = fresh.filter(m => prefs.gmail === 'inbox' || (prefs.gmail === 'important' ? m.labels.includes('IMPORTANT') : !!projectOf(m.labels)))
  if (!shown.length) return []
  if (shown.length > MANY) return [{ kind: 'google.gmail', dedupeKey: `mail:${shown[0].id}:${shown.length}`, route: 'google/gmail', title: `${shown.length} new emails`, body: prefs.gmail === 'important' ? 'Marked important by Gmail' : prefs.gmail === 'projects' ? 'In your projects’ labels' : 'In your inbox' }]
  const out: NotifyInput[] = []
  for (const m of shown) {
    const head = await mailHead(m.id).catch(() => null)
    if (!head) continue
    out.push({ kind: 'google.gmail', dedupeKey: `mail:${m.id}`, projectId: projectOf(m.labels), route: `google/gmail?mail=${m.threadId}`, title: nameOf(head.from), body: head.subject || head.snippet })
  }
  return out
}

/* ── Drive: shares with the person, and comments by others, since the last change token ── */

const DRIVE = 'notify:drive'
interface DriveState { token: string; since: string; at: number }

async function driveSource(prefs: NotifyPrefs, account: GoogleAccount, now: number, acct: string): Promise<NotifyInput[]> {
  const service = account.services.includes('drive') ? 'drive' : 'docs'
  const state = await readAccountState<DriveState | null>(DRIVE, acct, null)
  const since = new Date(now).toISOString()
  if (!state) { await writeAccountState(DRIVE, acct, { token: await driveStartToken(service), since, at: now } satisfies DriveState); return [] }
  if (now - state.at < 5 * MIN) return []
  const r = await driveChanges(service, state.token)
  await writeAccountState(DRIVE, acct, { token: r.token, since, at: now } satisfies DriveState)
  const out: NotifyInput[] = []
  const files = r.changes.filter(c => c.file && !c.removed && !c.file.trashed).map(c => c.file!)
  if (kindOn(prefs, 'google.drive_shared')) for (const f of files) {
    if (f.ownedByMe || !f.sharedWithMeTime || f.sharedWithMeTime <= state.since || f.sharingUser?.me) continue
    out.push({ kind: 'google.drive_shared', dedupeKey: `drive:shared:${f.id}`, url: f.webViewLink ?? null, title: f.name, body: `${f.sharingUser?.displayName ?? 'Someone'} shared it with you` })
  }
  if (kindOn(prefs, 'google.drive_comment')) for (const f of files.slice(0, 10)) {
    for (const c of await driveComments(service, f.id, state.since).catch(() => [])) {
      for (const x of [c, ...(c.replies ?? [])]) {
        if (x.author?.me || x.createdTime <= state.since) continue
        out.push({ kind: 'google.drive_comment', dedupeKey: `drive:comment:${x.id}`, url: f.webViewLink ?? null, title: `${x.author?.displayName ?? 'Someone'} on ${f.name}`, body: x.content })
      }
    }
  }
  return out
}

export async function googleSource(prefs: NotifyPrefs, now = Date.now()): Promise<NotifyInput[]> {
  const account = await getGoogle()
  if (!account || !prefs.enabled || !prefs.sources.google) return []
  const has = (s: string) => account.services.includes(s as never)
  const acct = await shortHash(account.email.trim().toLowerCase())
  const runs: Promise<NotifyInput[]>[] = []
  const safe = (name: string, p: () => Promise<NotifyInput[]>) => runs.push(p().catch(e => { console.warn(`[DevFlow] ${name} notifications:`, (e as Error).message); return [] }))
  if (has('calendar') && wanted(prefs, 'google.calendar')) safe('calendar', () => calendarSource(prefs, now, acct))
  if (has('gmail') && wanted(prefs, 'google.gmail')) safe('gmail', () => gmailSource(prefs, acct))
  if ((has('drive') || has('docs')) && (wanted(prefs, 'google.drive_comment') || wanted(prefs, 'google.drive_shared'))) safe('drive', () => driveSource(prefs, account, now, acct))
  return (await Promise.all(runs)).flat()
}
