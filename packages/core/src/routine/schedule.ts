import type { Habit, Measure, Pause, Routine, Schedule } from '../model/schemas'
import { daysBetween, lastOfMonth, periodStart, plusDays, weekdayOf } from './day'
import { WEEKEND } from './times'

/* On which days a habit or a routine is due. What it was set to on a day is kept, so changing it never changes the past. */

const DAILY: Schedule = { kind: 'daily' }

const monthsBetween = (a: string, b: string) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7))
/** Weeks are counted from Monday to Sunday here, as Google does, whatever day the person's week starts. */
const onWeek = (every: number | undefined, from: string | undefined, date: string) => !every || every === 1 || !from || (daysBetween(periodStart(from, 'week', 1), periodStart(date, 'week', 1)) / 7) % every === 0
const onMonth = (every: number | undefined, from: string | undefined, date: string) => !every || every === 1 || !from || monthsBetween(from, date) % every === 0

/** What a schedule repeats, before its limits. One with so many times a week has every day: which ones is up to the person. */
function repeats(s: Schedule, date: string): boolean {
  switch (s.kind) {
    case 'daily': case 'times': return true
    case 'weekdays': return s.days.includes(weekdayOf(date)) && onWeek(s.every, s.from, date)
    case 'interval': { const n = daysBetween(s.from, date); return n >= 0 && n % (s.every * (s.unit === 'week' ? 7 : 1)) === 0 }
    case 'monthdays': { const day = Number(date.slice(8)), last = lastOfMonth(date); return s.days.some(d => Math.min(d, last) === day) && onMonth(s.every, s.from, date) }
    case 'monthweek': { const day = Number(date.slice(8)); return weekdayOf(date) === s.day && (s.nth === -1 ? day + 7 > lastOfMonth(date) : Math.ceil(day / 7) === s.nth) && onMonth(s.every, s.from, date) }
    case 'once': return s.dates.includes(date)
  }
}
const within = (s: Schedule, date: string) => (!s.starts || date >= s.starts) && (!s.ends || date <= s.ends)
/** Whether a schedule has this day. */
export const hasDay = (s: Schedule, date: string): boolean => !s.skip?.includes(date) && (!!s.also?.includes(date) || (within(s, date) && repeats(s, date)))
/** Whether it was left out of a day it has otherwise. */
export const isSkipped = (s: Schedule, date: string) => !!s.skip?.includes(date) && hasDay({ ...s, skip: undefined }, date)
/** Whether a habit with days of its own can be on this day in a routine with this schedule: not before it starts, after it ends or when it is left out. */
const lets = (s: Schedule, date: string) => (s.kind === 'once' ? hasDay(s, date) : !s.skip?.includes(date) && (within(s, date) || !!s.also?.includes(date)))
/** The weekdays it can fall on; null for any. */
export const weekdaysOf = (s: Schedule): number[] | null =>
  s.kind === 'weekdays' ? s.days : s.kind === 'monthweek' ? [s.day] : s.kind === 'once' ? s.dates.map(weekdayOf) : s.kind === 'interval' && s.unit === 'week' ? [weekdayOf(s.from)] : null
/** Whether it has days of this kind: at the weekend, or not. Those that go by dates have both. */
export const covers = (s: Schedule, weekend: readonly number[], atWeekend: boolean) => weekdaysOf(s)?.some(d => weekend.includes(d) === atWeekend) ?? true
/** The last day it has, when it ends. */
export const lastDay = (s: Schedule): string | null => (s.kind === 'once' ? [...s.dates, ...(s.also ?? [])].sort().at(-1)! : s.ends ? [s.ends, ...(s.also ?? [])].sort().at(-1)! : null)
/** Without what makes no difference to the days before `date`: when this stays the same, so does the past. */
export const before = (s: Schedule | null | undefined, date: string): Schedule | null => {
  if (!s) return null
  const { starts, ends, skip, also, ...rest } = s, gone = (l: string[] | undefined) => l?.filter(d => d < date).sort()
  return { ...rest, ...(starts ? { starts } : {}), ...(ends && ends < plusDays(date, -1) ? { ends } : {}), ...(gone(skip)?.length ? { skip: gone(skip) } : {}), ...(gone(also)?.length ? { also: gone(also) } : {}) } as Schedule
}

/** The entry of `past` a day falls in: the first that ended on it or later. None: as it is now. */
const then = <T extends { until: string }>(past: readonly T[], date: string) => past.find(p => p.until >= date)
export const routineSchedule = (r: Pick<Routine, 'schedule' | 'past'>, date: string): Schedule => then(r.past, date)?.schedule ?? r.schedule

export interface Rule { schedule: Schedule; measure: Measure; target: number | null }
/** What a habit asked for on a day. */
export function ruleOn(h: Habit, routine: Routine | null | undefined, date: string): Rule {
  const p = then(h.past, date)
  if (p) return p
  return { schedule: h.schedule ?? (routine ? routineSchedule(routine, date) : DAILY), measure: h.measure, target: h.target }
}

export const pausedOn = (pauses: readonly Pause[], date: string) => pauses.find(p => p.from <= date && (!p.to || p.to >= date))
const archived = (x: { archivedOn: string | null }, date: string) => !!x.archivedOn && x.archivedOn <= date

/** 'on': it counts this day; 'paused'; 'off': not begun, ended, archived, or not one of its days. */
export function habitDay(h: Habit, routine: Routine | null | undefined, date: string): 'on' | 'paused' | 'off' {
  if ((h.startDate && date < h.startDate) || (h.endDate && date > h.endDate) || archived(h, date) || (routine && archived(routine, date))) return 'off'
  if (!hasDay(ruleOn(h, routine, date).schedule, date) || (routine && !lets(routineSchedule(routine, date), date))) return 'off'
  return pausedOn(h.pauses, date) || (routine && pausedOn(routine.pauses, date)) ? 'paused' : 'on'
}
export function routineDay(r: Routine, date: string): 'on' | 'paused' | 'off' {
  if (archived(r, date) || !hasDay(routineSchedule(r, date), date)) return 'off'
  return pausedOn(r.pauses, date) ? 'paused' : 'on'
}

/** The next days a schedule has, from a day on, looking `far` days ahead: 99 weeks is the longest wait between two. */
export function nextDays(s: Schedule, from: string, count: number, far = 800): string[] {
  if (s.kind === 'once') return [...new Set([...s.dates, ...(s.also ?? [])])].filter(d => d >= from && hasDay(s, d)).sort().slice(0, count)
  const out: string[] = [], first = s.starts && s.starts > from && !s.also?.some(d => d < s.starts!) ? s.starts : from
  for (let i = 0, date = first; i < far && out.length < count; i++, date = plusDays(date, 1)) if (hasDay(s, date)) out.push(date)
  return out
}
/** The day it is done for the nth time: what “ends after 10 times” means. */
export const dayOfTime = (s: Schedule, from: string, n: number): string | null => nextDays({ ...s, ends: undefined }, from, n, 366 * 30)[n - 1] ?? null

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const short = (d: number) => WEEKDAYS[d].slice(0, 3)
const list = (parts: string[]) => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`)
const nth = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th'}`

export const dateText = (d: string) => new Date(`${d}T00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(d.slice(0, 4) === String(new Date().getFullYear()) ? {} : { year: 'numeric' }) })
const inTurn = (n: number | undefined, unit: string) => (!n || n === 1 ? '' : n === 2 ? `, every other ${unit}` : `, every ${n} ${unit}s`)
export const NTH: Record<number, string> = { 1: 'First', 2: 'Second', 3: 'Third', 4: 'Fourth', [-1]: 'Last' }

/** On which days, in words. `weekend`: what the person calls that. */
export function scheduleText(s: Schedule, weekStart = 1, weekend: readonly number[] = WEEKEND): string {
  const today = new Date().toISOString().slice(0, 10)
  return `${daysText(s, weekStart, weekend)}${s.kind !== 'once' && s.starts && s.starts > today ? `, from ${dateText(s.starts)}` : ''}${s.kind !== 'once' && s.ends ? `, until ${dateText(s.ends)}` : ''}`
}
function daysText(s: Schedule, weekStart: number, weekend: readonly number[]): string {
  switch (s.kind) {
    case 'daily': return 'Every day'
    case 'weekdays': {
      const days = [...new Set(s.days)].sort((a, b) => ((a - weekStart + 7) % 7) - ((b - weekStart + 7) % 7)), turn = inTurn(s.every, 'week')
      const off = days.filter(d => weekend.includes(d)).length
      if (days.length === 7) return `Every day${turn}`
      if (!off && days.length === 7 - weekend.length) return `Weekdays${turn}`
      if (off === days.length && off === weekend.length) return `Weekends${turn}`
      return `${days.length === 1 ? `${turn ? '' : 'Every '}${WEEKDAYS[days[0]]}` : list(days.map(short))}${turn}`
    }
    case 'interval': return s.unit === 'week' ? `Every ${s.every === 1 ? '' : `${s.every} weeks on `}${WEEKDAYS[weekdayOf(s.from)]}` : s.every === 1 ? 'Every day' : s.every === 2 ? 'Every other day' : `Every ${s.every} days`
    case 'monthdays': return `On the ${list([...new Set(s.days)].sort((a, b) => a - b).map(nth))} of the month${inTurn(s.every, 'month')}`
    case 'monthweek': return `${NTH[s.nth]} ${WEEKDAYS[s.day]} of the month${inTurn(s.every, 'month')}`
    case 'once': { const all = [...new Set([...s.dates, ...(s.also ?? [])])].sort(); return all.length > 3 ? `On ${all.length} days` : `Only ${list(all.map(dateText))}` }
    case 'times': return `${s.times === 1 ? 'Once' : s.times === 2 ? 'Twice' : `${s.times} times`} a ${s.per}`
  }
}

/** What a habit asks for, in words: “20 pages”, “30 min”, “at most 2”. Empty for one that is only checked off. */
export function targetText(h: Pick<Habit, 'measure' | 'target' | 'unit'>): string {
  const n = (h.target ?? 0).toLocaleString()
  switch (h.measure) {
    case 'check': return ''
    case 'amount': return `${n}${h.unit ? ` ${h.unit}` : ''}`
    case 'timer': return `${n} min`
    case 'avoid': return h.target ? `At most ${n}${h.unit ? ` ${h.unit}` : ''}` : 'Avoid'
    case 'number': return h.unit ? `Record ${h.unit}` : 'Record a number'
  }
}
