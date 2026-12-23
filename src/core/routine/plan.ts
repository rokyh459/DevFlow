import type { Day, Habit, Routine, Task } from '../model/schemas'
import { isClosed, isLive } from '../model/plan'
import { daysBetween, plusDays } from './day'
import type { RoutinePrefs } from './prefs'
import { isWeekend, minutesOf } from './times'
import { dayView, movedTo } from './today'

/*
 * The plan of a day: blocks, the routines and habits that have a time, and events, on one line. Places on it are minutes
 * since the day began, which is when the one before it ended (03:00), so 01:00 is late in a day and not early.
 */

export const DAY_MINUTES = 1440
/** What is dragged goes by these steps, and nothing is shorter than one. */
export const SNAP = 15
const LENGTH = { routine: 30, habit: 15 }

const pad = (n: number) => String(n).padStart(2, '0')
const minutesIn = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3))
export const placeOf = (time: string, dayEnds: string) => (minutesIn(time) - minutesIn(dayEnds) + DAY_MINUTES) % DAY_MINUTES
export const timeAtPlace = (place: number, dayEnds: string) => { const m = (place + minutesIn(dayEnds)) % DAY_MINUTES; return `${pad(Math.floor(m / 60))}:${pad(m % 60)}` }
/** A moment on a day's line, by the clock on the wall; outside 0–1440 when it is on another day. */
export const placeOfMoment = (at: Date, date: string, dayEnds: string) =>
  daysBetween(date, `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`) * DAY_MINUTES + at.getHours() * 60 + at.getMinutes() - minutesIn(dayEnds)

export interface PlanItem {
  key: string; kind: 'block' | 'routine' | 'habit'
  /** The block's, the routine's or the habit's. */
  id: string
  title: string; icon: string; color: string | null
  start: number | null; minutes: number
  done: boolean; task: Task | null
  /** A routine at another time than usual, on this day only. */
  moved: boolean
}
type Data = { routines: readonly Routine[]; habits: readonly Habit[]; days: ReadonlyMap<string, Pick<Day, 'log'> & Partial<Pick<Day, 'blocks'>>> }

/** Everything planned for a day, without the events. Blocks that were moved to another day or dropped are left out. */
export function planOf({ routines, habits, days }: Data, tasks: ReadonlyMap<string, Task>, date: string, prefs: RoutinePrefs): PlanItem[] {
  const out: PlanItem[] = [], blocks = days.get(date)?.blocks ?? {}
  for (const [id, b] of Object.entries(blocks)) {
    if (b.routineId || b.outcome === 'moved' || b.outcome === 'dropped') continue
    const task = b.taskId ? tasks.get(b.taskId) ?? null : null
    if (b.taskId && (!task || !isLive(task))) continue
    out.push({ key: `block:${id}`, kind: 'block', id, title: task?.title ?? b.title ?? '', icon: '', color: null, start: b.start === null ? null : placeOf(b.start, prefs.dayEnds), minutes: b.minutes, done: b.outcome === 'done' || (!!task && isClosed(task)), task, moved: false })
  }
  for (const { routine: r, items } of dayView(routines, habits, days, date, prefs).parts.flatMap(p => p.groups)) {
    const done = items.length > 0 && items.every(i => i.state !== 'left' || i.spare)
    if (r?.time) out.push({ key: `routine:${r.id}`, kind: 'routine', id: r.id, title: r.title, icon: r.icon, color: r.color, start: placeOf(r.time, prefs.dayEnds), minutes: movedTo(blocks, r.id)?.minutes ?? (minutesOf(r, items.map(i => i.habit), isWeekend(date, prefs.weekend)) || LENGTH.routine), done, task: null, moved: !!movedTo(blocks, r.id) })
    if (!r) for (const { habit: h, state, at } of items) if (at?.from) out.push({ key: `habit:${h.id}`, kind: 'habit', id: h.id, title: h.title, icon: h.icon, color: null, start: placeOf(at.from, prefs.dayEnds), minutes: at.minutes || LENGTH.habit, done: state === 'done' || state === 'skipped', task: null, moved: false })
  }
  return out.sort((a, b) => (a.start ?? 9999) - (b.start ?? 9999) || a.title.localeCompare(b.title))
}

export interface Span { key: string; start: number; minutes: number }
/** Those that are at the same time as another. */
export function clashes(spans: readonly Span[]): Set<string> {
  const out = new Set<string>(), sorted = [...spans].sort((a, b) => a.start - b.start)
  let last: Span | null = null
  for (const s of sorted) {
    if (last && s.start < last.start + last.minutes) { out.add(s.key); out.add(last.key) }
    if (!last || s.start + s.minutes > last.start + last.minutes) last = s
  }
  return out
}

/** The hours the person has on a day, how much is planned in them, and what is left of them. What has no time yet counts too. `since`: how much of the day is over. */
export function budgetOf(spans: readonly Span[], untimed: number, prefs: Pick<RoutinePrefs, 'dayEnds' | 'plan'>, since = 0) {
  const from = placeOf(prefs.plan.from, prefs.dayEnds), to = placeOf(prefs.plan.to, prefs.dayEnds) || DAY_MINUTES
  const within = (a: number) => spans.reduce((n, s) => n + Math.max(0, Math.min(to, s.start + s.minutes) - Math.max(a, s.start)), untimed)
  const now = Math.min(to, Math.max(from, since))
  return { planned: within(from), left: to - now - within(now) }
}

/** The next time something of a length fits, from a place on; null when it doesn't any more. `off`: the minutes past a quarter at which the day begins. */
export function nextGap(spans: readonly Span[], minutes: number, from: number, until = DAY_MINUTES, off = 0): number | null {
  const quarter = (n: number) => Math.ceil((n + off) / SNAP) * SNAP - off
  let at = quarter(from)
  for (const s of [...spans].sort((a, b) => a.start - b.start)) {
    if (s.start + s.minutes <= at) continue
    if (s.start >= at + minutes) break
    at = quarter(s.start + s.minutes)
  }
  return at + minutes <= until ? at : null
}

export interface Unfinished { id: string; date: string; title: string; minutes: number; task: Task | null }
/** Further back it isn't asked about any more. */
const BACK = 14
/** Blocks of one day that were neither done, moved nor dropped. */
export function openOn(days: Data['days'], tasks: ReadonlyMap<string, Task>, date: string): Unfinished[] {
  return Object.entries(days.get(date)?.blocks ?? {}).flatMap(([id, b]) => {
    if (b.routineId || b.outcome) return []
    const task = b.taskId ? tasks.get(b.taskId) ?? null : null
    return b.taskId && (!task || !isLive(task) || isClosed(task)) ? [] : [{ id, date, title: task?.title ?? b.title ?? '', minutes: b.minutes, task }]
  })
}
/** Blocks of the days before that were neither done, moved nor dropped, the latest first; a task once, and not when it is in today's plan already. */
export function unfinishedOf(days: Data['days'], tasks: ReadonlyMap<string, Task>, today: string): Unfinished[] {
  const out: Unfinished[] = [], seen = new Set(Object.values(days.get(today)?.blocks ?? {}).flatMap(b => (b.taskId && b.outcome !== 'moved' && b.outcome !== 'dropped' ? [b.taskId] : [])))
  for (let i = 1; i <= BACK; i++) for (const u of openOn(days, tasks, plusDays(today, -i))) {
    if (u.task && seen.has(u.task.id)) continue
    if (u.task) seen.add(u.task.id)
    out.push(u)
  }
  return out
}
