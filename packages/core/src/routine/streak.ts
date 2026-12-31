import type { Day, Habit, LogEntry, Routine } from '../model/schemas'
import { periodDays, periodStart, plusDays } from './day'
import { habitDay, ruleOn, type Rule } from './schedule'
import type { RoutinePrefs } from './prefs'

/* How a habit is going, worked out from the days each time and never stored. */

/** open: the day isn't over. off: nothing was asked. */
export type Result = 'done' | 'partial' | 'missed' | 'skipped' | 'open' | 'off'

/** How much of what was asked is there, 0 to 1. For something to avoid: 1 while within its limit. */
export function shareOf(rule: Pick<Rule, 'measure' | 'target'>, entry: LogEntry | undefined): number {
  const value = entry?.value
  switch (rule.measure) {
    case 'check': return value ? 1 : 0
    case 'number': return value === undefined ? 0 : 1
    case 'avoid': return (value ?? 0) <= (rule.target ?? 0) ? 1 : 0
    default: return rule.target ? Math.min(1, (value ?? 0) / rule.target) : value ? 1 : 0
  }
}

/** How one day of a habit went. `today` is the day it is now. With so many times a week, a day without it is simply off. */
export function resultOn(h: Habit, routine: Routine | null | undefined, date: string, entry: LogEntry | undefined, today: string): Result {
  const state = habitDay(h, routine, date)
  if (state === 'off' || date > today) return 'off'
  if (state === 'paused' || entry?.skipped) return 'skipped'
  const rule = ruleOn(h, routine, date), share = shareOf(rule, entry)
  // Something to avoid is only kept once the day is over, but broken at once.
  if (rule.measure === 'avoid') return !share ? 'missed' : date === today ? 'open' : 'done'
  if (share === 1) return 'done'
  if (date === today) return 'open'
  return rule.schedule.kind === 'times' ? 'off' : share ? 'partial' : 'missed'
}

/** What a streak is counted in: a day it was due, or a whole week or month of one with so many times in it. */
export interface Unit { from: string; result: Exclude<Result, 'off'>; share: number; /** How many of them there are in a day. */ frequency: number }

const LONGEST = 366 * 20
export function unitsOf(h: Habit, routine: Routine | null | undefined, days: ReadonlyMap<string, Pick<Day, 'log'>>, today: string, weekStart: number): Unit[] {
  const out: Unit[] = []
  let date = h.startDate ?? h.createdAt.slice(0, 10)
  const last = h.endDate && h.endDate < today ? h.endDate : today
  for (let i = 0; date <= last && i < LONGEST; i++) {
    const rule = ruleOn(h, routine, date)
    if (rule.schedule.kind !== 'times') {
      const entry = days.get(date)?.log[h.id], result = resultOn(h, routine, date, entry, today)
      if (result !== 'off') out.push({ from: date, result, share: result === 'done' ? 1 : shareOf(rule, entry), frequency: 1 })
      date = plusDays(date, 1)
      continue
    }
    const { per, times } = rule.schedule
    const start = periodStart(date, per, weekStart), length = periodDays(start, per), end = plusDays(start, length - 1)
    let done = 0, open = 0
    const from = date
    // Until its end, or until the habit was set to something else.
    for (; date <= end && (!h.endDate || date <= h.endDate); date = plusDays(date, 1)) {
      const r = ruleOn(h, routine, date)
      if (r.schedule.kind !== 'times' || r.schedule.per !== per || r.schedule.times !== times) break
      const entry = days.get(date)?.log[h.id]
      if (habitDay(h, routine, date) !== 'on' || entry?.skipped) continue
      open++
      if (date <= today && shareOf(r, entry) === 1 && (r.measure !== 'avoid' || date < today)) done++
    }
    // Days it was paused, skipped or not begun ask for less.
    const asked = Math.min(open, Math.round((times * open) / length))
    out.push({ from, result: !asked ? (done ? 'done' : 'skipped') : done >= asked ? 'done' : end >= today ? 'open' : done ? 'partial' : 'missed', share: asked ? Math.min(1, done / asked) : 1, frequency: times / length })
  }
  return out
}

export interface Standing {
  /** In a row, up to now. */
  streak: number
  best: number
  /** Of what was asked and is over, the part that was done, 0 to 1; null before there is any. */
  rate: number | null
  /** 0 to 1: rises with each time and falls with each miss, slowly, so one bad day doesn't take months away. */
  strength: number
  done: number
  missed: number
  /** 'day' or, for so many times a week, what its streak is counted in. */
  counted: 'day' | 'week' | 'month'
}

export function standingOf(h: Habit, routine: Routine | null | undefined, days: ReadonlyMap<string, Pick<Day, 'log'>>, today: string, prefs: Pick<RoutinePrefs, 'weekStart' | 'streak'>): Standing {
  let streak = 0, best = 0, misses = 0, strength = 0, done = 0, missed = 0
  for (const u of unitsOf(h, routine, days, today, prefs.weekStart)) {
    if (u.result === 'open') continue
    if (u.result === 'skipped') { if (!prefs.streak.skipsKeep) streak = 0; continue }
    // The habit-strength formula of Loop Habit Tracker: half is gone in about two weeks of a daily habit left alone.
    const keep = 0.5 ** (Math.sqrt(u.frequency) / 13)
    strength = strength * keep + u.share * (1 - keep)
    if (u.result === 'done') { done++; misses = 0; best = Math.max(best, ++streak) }
    else { missed++; if (++misses > prefs.streak.grace) streak = 0 }
  }
  const now = ruleOn(h, routine, today).schedule
  return { streak, best, rate: done + missed ? done / (done + missed) : null, strength, done, missed, counted: now.kind === 'times' ? now.per : 'day' }
}
