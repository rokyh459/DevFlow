import { liveOf } from '../records'
import { db, setKV } from '../database/db'
import { execute } from '../actions/registry'
import { isClosed, isLive, taskKey } from '../model/plan'
import { getLocal, setLocal } from '../session'
import { currentWorkspace, wsKey } from '../workspace/scope'
import { calendarCreate, calendarExists, calendars, eventPut, eventRemove, eventsMarked, type CalEvent } from './api'
import { getGoogle, grantedScopes } from './auth'
import { DEADLINE_SCOPE } from './config'
import { adoptOldIds, googleIds, rememberGoogleId } from './ids'
import { googleSpace } from './space'
import { isOn } from '../modules/flags'

/*
 * Task due dates and milestone target dates as all-day events in a calendar of DevFlow's own, so Google's
 * reminders and phones have them too. Both ways: a deadline moved in Google Calendar moves in DevFlow.
 * Each event says what it stands for (devflowItem) and the date it was last given (devflowDate), so a sync
 * can tell which side changed since.
 */

const ON_KEY = 'devflow_deadline_calendar'
const ABOUT = 'Due dates of tasks and target dates of milestones, from DevFlow. Move one here and it moves in DevFlow too.'
export const deadlinesOn = () => getLocal<boolean>(wsKey(ON_KEY), false)

/** A dated thing as the calendar shows it. `changedAt`: when the record last changed. */
/** `date` is the day it is due (a milestone's target); `from`, when given, the first day of a stretch that ends on it. */
export interface DeadlineItem { key: string; title: string; date: string; from?: string | null; description: string; changedAt: string }
export interface DeadlineEvent { id: string; key: string; date: string; from?: string | null; synced: string | null; title: string; updated: string }
export interface DeadlinePlan { create: DeadlineItem[]; update: { eventId: string; item: DeadlineItem }[]; remove: string[]; pull: { key: string; date: string; from?: string | null }[] }

/**
 * What a sync does, given DevFlow's dated records and the events already in the calendar. Computers share the
 * calendar, so an event for something this one has never heard of (`known`) is another's, and stays.
 */
export function planDeadlines(items: DeadlineItem[], events: DeadlineEvent[], known: (key: string) => boolean = () => true): DeadlinePlan {
  const plan: DeadlinePlan = { create: [], update: [], remove: [], pull: [] }
  const byKey = new Map<string, DeadlineEvent>()
  for (const e of events) {
    if (byKey.has(e.key)) plan.remove.push(e.id) // made twice (two computers at once): one is enough
    else byKey.set(e.key, e)
  }
  for (const item of items) {
    const e = byKey.get(item.key)
    byKey.delete(item.key)
    if (!e) { plan.create.push(item); continue }
    const movedThere = e.synced !== null && e.date !== e.synced
    const movedHere = e.synced === null ? item.date !== e.date : item.date !== e.synced
    if (movedThere && (!movedHere || Date.parse(e.updated) > Date.parse(item.changedAt))) {
      // A stretch moved whole moves its start too.
      const from = item.from && e.from && e.from !== item.from ? e.from : undefined
      plan.pull.push({ key: item.key, date: e.date, ...(from ? { from } : {}) })
      plan.update.push({ eventId: e.id, item: { ...item, date: e.date, ...(from ? { from } : {}) } }) // remember the new date as agreed
    } else if (item.date !== e.date || item.title !== e.title || e.synced !== item.date || (item.from ?? null) !== (e.from ?? null)) plan.update.push({ eventId: e.id, item })
  }
  plan.remove.push(...[...byKey.values()].filter(e => known(e.key)).map(e => e.id))
  return plan
}

const pageUrl = (path: string) => (typeof chrome !== 'undefined' && chrome.runtime?.getURL ? chrome.runtime.getURL(`index.html#/${path}`) : '')
async function datedItems(): Promise<DeadlineItem[]> {
  const projects = new Map((await db.projects.toArray()).filter(isLive).map(p => [p.id, p]))
  const tasks = (await liveOf('task')).filter(t => t.dueDate && !isClosed(t) && (!t.projectId || projects.has(t.projectId)))
  const milestones = (await liveOf('milestone')).filter(m => m.targetDate && !m.completedAt && projects.has(m.projectId))
  return [
    ...tasks.map(t => {
      const p = t.projectId ? projects.get(t.projectId) : undefined
      const key = p ? taskKey(t, p) : null
      return { key: `task:${t.id}`, date: t.dueDate!, changedAt: t.updatedAt, title: `✓ ${key ? `${key} ` : ''}${t.title}`, description: `Due${t.dueTime ? ` at ${t.dueTime}` : ''} in DevFlow${p ? `, ${p.name}` : ''}.\n${pageUrl(`${p ? `projects/${p.id}/tasks` : 'inbox'}?task=${t.id}`)}` }
    }),
    ...milestones.map(m => ({ key: `milestone:${m.id}`, date: m.targetDate!, from: m.startDate && m.startDate < m.targetDate! ? m.startDate : null, changedAt: m.updatedAt, title: `◆ ${m.title}`, description: `Milestone in DevFlow, ${projects.get(m.projectId)!.name}.${m.finishLine ? `\nFinished when: ${m.finishLine}` : ''}\n${pageUrl(`projects/${m.projectId}/roadmap?milestone=${m.id}`)}` })),
  ]
}
const shift = (day: string, n: number) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const nextDay = (day: string) => shift(day, 1)
const body = (item: DeadlineItem): Partial<CalEvent> => ({
  summary: item.title, description: item.description, start: { date: item.from ?? item.date }, end: { date: nextDay(item.date) }, transparency: 'transparent',
  extendedProperties: { private: { devflowItem: item.key, devflowDate: item.date } },
} as Partial<CalEvent>)

/** The DevFlow calendar's id: the one known from this or another computer, one found in Google, or a new one. */
export async function deadlineCalendar(make = true): Promise<string | null> {
  await adoptOldIds()
  const known = (await googleIds()).calendar
  if (known && await calendarExists(known)) return known
  if (!make) return null
  const space = await googleSpace()
  const about = ABOUT + space.tag
  const found = (await calendars()).filter(c => c.accessRole === 'owner' && c.description === about).sort((a, b) => a.id.localeCompare(b.id))[0]
  const { id } = found ?? await calendarCreate(space.calendar, about)
  await rememberGoogleId({ calendar: id })
  return id
}
export const canSyncDeadlines = async () => {
  const a = await getGoogle()
  return !!a?.services.includes('calendar') && grantedScopes(a).includes(DEADLINE_SCOPE)
}

/** How the last sync went, for the setting to show: when, how many dates are in the calendar, or what stopped it. */
export interface DeadlineStatus { at: string; ok: boolean; count?: number; error?: string }
export const STATUS_KEY = 'google:deadlinesStatus'
const report = (s: Omit<DeadlineStatus, 'at'>) => setKV(STATUS_KEY, { at: new Date().toISOString(), ...s })

/** Per workspace: one sync at a time in each. */
const runningIn = new Map<string, Promise<DeadlinePlan | null>>()
const hasWork = (p: DeadlinePlan) => p.create.length + p.update.length + p.remove.length + p.pull.length > 0
/** What the calendar holds against what DevFlow has now. */
async function readPlan(cal: string): Promise<DeadlinePlan> {
  const events = (await eventsMarked(cal, 'devflowItem', null)).flatMap((e): DeadlineEvent[] => {
    const p = e.extendedProperties?.private ?? {}
    if (!p.devflowItem || !e.start.date) return []
    // Its last day is the due date; a longer event is a stretch that starts earlier.
    const last = e.end?.date ? shift(e.end.date, -1) : e.start.date
    const date = last > e.start.date ? last : e.start.date
    return [{ id: e.id, key: p.devflowItem, date, from: date > e.start.date ? e.start.date : null, synced: p.devflowDate ?? null, title: e.summary ?? '', updated: e.updated ?? '1970-01-01' }]
  })
  const ids = new Set([...(await db.tasks.toCollection().primaryKeys()).map(id => `task:${id}`), ...(await db.milestones.toCollection().primaryKeys()).map(id => `milestone:${id}`)])
  return planDeadlines(await datedItems(), events, key => ids.has(key))
}
/**
 * Bring the DevFlow calendar in line. Does nothing unless it is turned on and allowed. One at a time.
 * `before` runs only when there is something to change, and what to change is then worked out again: it takes in
 * other computers' changes, which share this calendar.
 */
export function syncDeadlines(before?: () => Promise<unknown>): Promise<DeadlinePlan | null> {
  const ws = currentWorkspace()
  const going = runningIn.get(ws)
  if (going) return going
  const running = (async () => {
    try {
      // Turned off as a module: what is in the calendar stays as it is, and there is nothing to report.
      if (!isOn('google.calendar') || !(await deadlinesOn())) return null
      if (!(await canSyncDeadlines())) {
        const a = await getGoogle()
        await report({ ok: false, error: !a?.services.includes('calendar') ? 'Google Calendar isn’t connected.' : 'Calendar access is missing. Turn this off and on again.' })
        return null
      }
      const known = before ? await deadlineCalendar(false) : null
      let plan = known ? await readPlan(known) : null
      if (before && (!plan || hasWork(plan))) { await before(); plan = null }
      const cal = plan ? known! : (await deadlineCalendar())!
      plan ??= await readPlan(cal)
      for (const { key, date, from } of plan.pull) {
        const [type, id] = key.split(':')
        await execute(type === 'task' ? 'task.update' : 'milestone.update', { id, [type === 'task' ? 'dueDate' : 'targetDate']: date, ...(type === 'milestone' && from ? { startDate: from } : {}) }, { via: 'system', actor: 'Google Calendar' }).catch(() => {})
      }
      for (const item of plan.create) await eventPut(cal, body(item))
      for (const u of plan.update) await eventPut(cal, body(u.item), u.eventId)
      for (const id of plan.remove) await eventRemove(cal, id).catch(() => {})
      await setKV('google:deadlinesAt', new Date().toISOString())
      await report({ ok: true, count: (await datedItems()).length })
      return plan
    } catch (e) {
      await report({ ok: false, error: (e as Error).message })
      throw e
    } finally { runningIn.delete(ws) }
  })()
  runningIn.set(ws, running)
  return running
}

/** Turned on: the calendar is made and filled. Turned off: the calendar and everything in it stay until the person deletes it in Google. */
/** Turned on, the background worker fills the calendar: it alone syncs, so two never run at once. */
export async function setDeadlinesOn(on: boolean) {
  await setLocal(wsKey(ON_KEY), on)
  if (on) return syncDeadlinesNow()
}
/** Ask the background worker to sync now, and wait for how it went. */
export async function syncDeadlinesNow(): Promise<{ ok: boolean; error?: string }> {
  const r = await chrome.runtime.sendMessage({ type: 'devflow:deadlines-now', workspace: currentWorkspace() }).catch((e: Error) => ({ ok: false, error: e.message }))
  return r ?? { ok: false, error: 'DevFlow didn’t answer. Reload the extension.' }
}
