import { db, getKV, setKV } from '../../database/db'
import { execute } from '../actions/registry'
import { isClosed, isLive, taskKey } from '../model/plan'
import { getLocal, setLocal } from '../session'
import { calendarCreate, calendarExists, eventPut, eventRemove, eventsMarked, type CalEvent } from './api'
import { getGoogle, grantedScopes } from './auth'
import { DEADLINE_SCOPE } from './config'

/*
 * Task due dates and milestone target dates as all-day events in a calendar of DevFlow's own, so Google's
 * reminders and phones have them too. Both ways: a deadline moved in Google Calendar moves in DevFlow.
 * Each event says what it stands for (devflowItem) and the date it was last given (devflowDate), so a sync
 * can tell which side changed since.
 */

const ON_KEY = 'devflow_deadline_calendar'
const CAL_KEY = 'google:deadlineCalendar'
export const deadlinesOn = () => getLocal<boolean>(ON_KEY, false)

/** A dated thing as the calendar shows it. `changedAt`: when the record last changed. */
export interface DeadlineItem { key: string; title: string; date: string; description: string; changedAt: string }
export interface DeadlineEvent { id: string; key: string; date: string; synced: string | null; title: string; updated: string }
export interface DeadlinePlan { create: DeadlineItem[]; update: { eventId: string; item: DeadlineItem }[]; remove: string[]; pull: { key: string; date: string }[] }

/** What a sync does, given DevFlow's dated records and the events already in the calendar. */
export function planDeadlines(items: DeadlineItem[], events: DeadlineEvent[]): DeadlinePlan {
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
      plan.pull.push({ key: item.key, date: e.date })
      plan.update.push({ eventId: e.id, item: { ...item, date: e.date } }) // remember the new date as agreed
    } else if (item.date !== e.date || item.title !== e.title || e.synced !== item.date) plan.update.push({ eventId: e.id, item })
  }
  plan.remove.push(...[...byKey.values()].map(e => e.id))
  return plan
}

const pageUrl = (path: string) => (typeof chrome !== 'undefined' && chrome.runtime?.getURL ? chrome.runtime.getURL(`index.html#/${path}`) : '')
async function datedItems(): Promise<DeadlineItem[]> {
  const projects = new Map((await db.projects.toArray()).filter(isLive).map(p => [p.id, p]))
  const tasks = (await db.tasks.toArray()).filter(t => isLive(t) && t.dueDate && !isClosed(t) && (!t.projectId || projects.has(t.projectId)))
  const milestones = (await db.milestones.toArray()).filter(m => isLive(m) && m.targetDate && !m.completedAt && projects.has(m.projectId))
  return [
    ...tasks.map(t => {
      const p = t.projectId ? projects.get(t.projectId) : undefined
      const key = p ? taskKey(t, p) : null
      return { key: `task:${t.id}`, date: t.dueDate!, changedAt: t.updatedAt, title: `✓ ${key ? `${key} ` : ''}${t.title}`, description: `Due in DevFlow${p ? `, ${p.name}` : ''}.\n${pageUrl(`${p ? `projects/${p.id}/tasks` : 'inbox'}?task=${t.id}`)}` }
    }),
    ...milestones.map(m => ({ key: `milestone:${m.id}`, date: m.targetDate!, changedAt: m.updatedAt, title: `◆ ${m.title}`, description: `Milestone in DevFlow, ${projects.get(m.projectId)!.name}.${m.finishLine ? `\nFinished when: ${m.finishLine}` : ''}\n${pageUrl(`projects/${m.projectId}/roadmap?milestone=${m.id}`)}` })),
  ]
}
const nextDay = (day: string) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10) }
const body = (item: DeadlineItem): Partial<CalEvent> => ({
  summary: item.title, description: item.description, start: { date: item.date }, end: { date: nextDay(item.date) }, transparency: 'transparent',
  extendedProperties: { private: { devflowItem: item.key, devflowDate: item.date } },
} as Partial<CalEvent>)

/** The DevFlow calendar's id, made the first time (and again if the person deleted it). */
export async function deadlineCalendar(make = true): Promise<string | null> {
  const known = await getKV<string | null>(CAL_KEY, null)
  if (known && await calendarExists(known)) return known
  if (!make) return null
  const made = await calendarCreate('DevFlow', 'Due dates of tasks and target dates of milestones, from DevFlow. Move one here and it moves in DevFlow too.')
  await setKV(CAL_KEY, made.id)
  return made.id
}
export const canSyncDeadlines = async () => {
  const a = await getGoogle()
  return !!a?.services.includes('calendar') && grantedScopes(a).includes(DEADLINE_SCOPE)
}

/** How the last sync went, for the setting to show: when, how many dates are in the calendar, or what stopped it. */
export interface DeadlineStatus { at: string; ok: boolean; count?: number; error?: string }
export const STATUS_KEY = 'google:deadlinesStatus'
const report = (s: Omit<DeadlineStatus, 'at'>) => setKV(STATUS_KEY, { at: new Date().toISOString(), ...s })

let running: Promise<DeadlinePlan | null> | null = null
/** Bring the DevFlow calendar in line. Does nothing unless it is turned on and allowed. One at a time. */
export function syncDeadlines(): Promise<DeadlinePlan | null> {
  running ??= (async () => {
    try {
      if (!(await deadlinesOn())) return null
      if (!(await canSyncDeadlines())) {
        const a = await getGoogle()
        await report({ ok: false, error: !a?.services.includes('calendar') ? 'Google Calendar isn’t connected.' : 'Google hasn’t let DevFlow keep a calendar of its own yet. Turn this off and on to ask again.' })
        return null
      }
      const cal = (await deadlineCalendar())!
      const events = (await eventsMarked(cal, 'devflowItem', null)).flatMap((e): DeadlineEvent[] => {
        const p = e.extendedProperties?.private ?? {}
        return p.devflowItem && e.start.date ? [{ id: e.id, key: p.devflowItem, date: e.start.date, synced: p.devflowDate ?? null, title: e.summary ?? '', updated: e.updated ?? '1970-01-01' }] : []
      })
      const plan = planDeadlines(await datedItems(), events)
      for (const { key, date } of plan.pull) {
        const [type, id] = key.split(':')
        await execute(type === 'task' ? 'task.update' : 'milestone.update', { id, [type === 'task' ? 'dueDate' : 'targetDate']: date }, { via: 'system', actor: 'Google Calendar' }).catch(() => {})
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
    } finally { running = null }
  })()
  return running
}

/** Turned on: the calendar is made and filled. Turned off: the calendar and everything in it stay until the person deletes it in Google. */
/** Turned on, the background worker fills the calendar: it alone syncs, so two never run at once. */
export async function setDeadlinesOn(on: boolean) {
  await setLocal(ON_KEY, on)
  if (on) return syncDeadlinesNow()
}
/** Ask the background worker to sync now, and wait for how it went. */
export async function syncDeadlinesNow(): Promise<{ ok: boolean; error?: string }> {
  const r = await chrome.runtime.sendMessage({ type: 'devflow:deadlines-now' }).catch((e: Error) => ({ ok: false, error: e.message }))
  return r ?? { ok: false, error: 'DevFlow’s background worker didn’t answer. Reload the extension and try again.' }
}
