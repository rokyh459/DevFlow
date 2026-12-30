import type { Day, Habit, Journal, Routine, Task } from '../model/schemas'
import { dayAt, lastOfMonth, periodStart, plusDays, weekdayOf } from './day'
import type { RoutinePrefs } from './prefs'
import { ruleOn } from './schedule'
import { resultOn, unitsOf, type Result } from './streak'

/* What the days add up to, over a time or in one day. Worked out each time and never stored. */

export interface RoutineRecords { routines: readonly Routine[]; habits: readonly Habit[]; days: ReadonlyMap<string, Pick<Day, 'log'> & Partial<Pick<Day, 'blocks' | 'focus'>>> }
type Prefs = Pick<RoutinePrefs, 'weekStart'>

/** One time a habit was asked for: a day, or for so many times a week that whole week. */
export interface Asked { habit: Habit; date: string; result: Exclude<Result, 'off'>; daily: boolean }
export function askedIn({ routines, habits, days }: RoutineRecords, from: string, to: string, today: string, prefs: Prefs): Asked[] {
  const byId = new Map(routines.map(r => [r.id, r]))
  const all = habits.flatMap((habit): Asked[] => {
    const routine = byId.get(habit.routineId ?? '')
    return unitsOf(habit, routine, days, today, prefs.weekStart).filter(u => u.from >= from && u.from <= to)
      .map(u => ({ habit, date: u.from, result: u.result, daily: ruleOn(habit, routine, u.from).schedule.kind !== 'times' }))
  })
  // Today counts once nothing is left of it: what is done so far would look like all of it.
  const now = (a: Asked) => a.daily && a.date === today
  return all.some(a => now(a) && a.result === 'open') ? all.filter(a => !now(a)) : all
}
/** Of what is over and wasn't skipped, how much was done. The rate is null when there was nothing. */
export function kept(asked: readonly Pick<Asked, 'result'>[]) {
  const done = asked.filter(a => a.result === 'done').length, of = done + asked.filter(a => a.result === 'missed' || a.result === 'partial').length
  return { done, of, rate: of ? done / of : null }
}

export type Range = '4w' | '3m' | '1y'
export interface Bucket { from: string; to: string }
/** The time a range covers in even pieces, the last one with today in it: days, weeks or months. */
export function bucketsOf(range: Range, today: string, weekStart: number): Bucket[] {
  if (range === '4w') return Array.from({ length: 28 }, (_, i) => { const d = plusDays(today, i - 27); return { from: d, to: d } })
  if (range === '3m') { const last = periodStart(today, 'week', weekStart); return Array.from({ length: 13 }, (_, i) => { const from = plusDays(last, (i - 12) * 7); return { from, to: plusDays(from, 6) } }) }
  const out: Bucket[] = []
  for (let from = `${today.slice(0, 8)}01`; out.length < 12; from = `${plusDays(from, -1).slice(0, 8)}01`) out.unshift({ from, to: plusDays(from, lastOfMonth(from) - 1) })
  return out
}
export const inBucket = <T extends { date: string }>(list: readonly T[], b: Bucket) => list.filter(x => x.date >= b.from && x.date <= b.to)

/** By day of the week, from the person's first one; only of what is asked for on days. */
export const byWeekday = (asked: readonly Asked[], weekStart: number) =>
  Array.from({ length: 7 }, (_, i) => { const weekday = (i + weekStart) % 7; return { weekday, ...kept(asked.filter(a => a.daily && weekdayOf(a.date) === weekday)) } })

/** Days on which everything was done, of the days on which something was asked. */
export function fullDays(asked: readonly Asked[]) {
  const by = new Map<string, Asked[]>()
  for (const a of asked) if (a.daily && a.result !== 'open') by.set(a.date, [...(by.get(a.date) ?? []), a])
  const days = [...by.values()].map(kept).filter(k => k.of)
  return { full: days.filter(k => k.done === k.of).length, of: days.length }
}

/** Seconds worked with the timer by project, most first; `habit` for habits and `other` for the rest. */
export function focusBy(days: RoutineRecords['days'], tasks: ReadonlyMap<string, Task>, from: string, to: string): { key: string; seconds: number }[] {
  const by = new Map<string, number>()
  for (const [date, d] of days) if (date >= from && date <= to) for (const f of Object.values(d.focus ?? {})) {
    const key = f.habitId ? 'habit' : (f.taskId && tasks.get(f.taskId)?.projectId) || 'other'
    by.set(key, (by.get(key) ?? 0) + f.seconds)
  }
  return [...by].map(([key, seconds]) => ({ key, seconds })).sort((a, b) => b.seconds - a.seconds)
}

/** What was written down of a habit that is a number. */
export const valuesOf = (h: Habit, days: RoutineRecords['days'], from: string, to: string) =>
  [...days].flatMap(([date, d]) => { const e = d.log[h.id]; return date >= from && date <= to && e?.value !== undefined && !e.skipped ? [{ date, value: e.value }] : [] }).sort((a, b) => a.date.localeCompare(b.date))

/** Fewer days than this on a side say nothing. */
const ENOUGH = 5
/** How much was done on good days (4 or 5) and on the others; null until there are enough of both. It says nothing about which comes from which. */
export function moodAndDone(moods: readonly { date: string; mood: number }[], asked: readonly Asked[]) {
  const by = new Map<string, Asked[]>()
  for (const a of asked) if (a.daily) by.set(a.date, [...(by.get(a.date) ?? []), a])
  const rates = moods.flatMap(m => { const rate = kept(by.get(m.date) ?? []).rate; return rate === null ? [] : [{ good: m.mood >= 4, rate }] })
  const good = rates.filter(r => r.good), rest = rates.filter(r => !r.good), mean = (l: typeof rates) => l.reduce((n, r) => n + r.rate, 0) / l.length
  return good.length >= ENOUGH && rest.length >= ENOUGH ? { good: mean(good), rest: mean(rest) } : null
}
export const moodsOf = (journals: readonly Journal[]) => journals.flatMap(j => (j.kind === 'day' && j.mood !== null && !j.deletedAt ? [{ date: j.date, mood: j.mood }] : []))
/** Whether anything was written in it. */
export const isWritten = (j: Pick<Journal, 'mood' | 'energy' | 'answers' | 'body'>) => j.mood !== null || j.energy !== null || !!j.body.trim() || j.answers.some(a => a.answer.trim())

export interface Facts {
  /** Habits done, of those asked for: on today also the ones still open. */
  done: number; asked: number
  tasks: Task[]; blocks: number; focus: number
  slipped: { habit: Habit; missed: number; of: number }[]
}
/** What happened from one day to another, for a review. */
export function factsOf({ routines, habits, days }: RoutineRecords, tasks: readonly Task[], from: string, to: string, today: string, dayEnds: string): Facts {
  const byId = new Map(routines.map(r => [r.id, r])), out: Facts = { done: 0, asked: 0, tasks: [], blocks: 0, focus: 0, slipped: [] }, last = to < today ? to : today
  for (const habit of habits) {
    let missed = 0, of = 0
    for (let d = from; d <= last; d = plusDays(d, 1)) {
      const result = resultOn(habit, byId.get(habit.routineId ?? ''), d, days.get(d)?.log[habit.id], today)
      // What is to be avoided is only known once the day is over; so many times a week isn't owed on a day.
      if (result === 'off' || result === 'skipped' || (result === 'open' && habit.measure === 'avoid')) continue
      if (result === 'open' && ruleOn(habit, byId.get(habit.routineId ?? ''), d).schedule.kind === 'times') continue
      out.asked++
      if (result !== 'open') of++
      if (result === 'done') out.done++
      else if (result !== 'open') missed++
    }
    if (missed) out.slipped.push({ habit, missed, of })
  }
  out.slipped.sort((a, b) => b.missed / b.of - a.missed / a.of || b.missed - a.missed)
  for (let d = from; d <= last; d = plusDays(d, 1)) {
    const day = days.get(d)
    out.blocks += Object.values(day?.blocks ?? {}).filter(b => b.outcome === 'done').length
    out.focus += Object.values(day?.focus ?? {}).reduce((n, f) => n + f.seconds, 0)
  }
  out.tasks = tasks.filter(t => { if (t.deletedAt || t.status !== 'Done' || !t.completedAt) return false; const d = dayAt(new Date(t.completedAt), dayEnds); return d >= from && d <= last })
  return out
}
