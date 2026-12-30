import type { Day, DayPart, Habit, LogEntry, Routine } from '../model/schemas'
import { dayAt, periodDays, periodStart, plusDays } from './day'
import type { RoutinePrefs } from './prefs'
import { habitDay, isSkipped, routineDay, routineSchedule, ruleOn, type Rule } from './schedule'
import { shareOf } from './streak'
import { isWeekend, spanOf, stepsOf, timed, type Span } from './times'

/* One day as it is shown: what is due, in which part of the day, and how far along it is. */

type Days = ReadonlyMap<string, Pick<Day, 'log'> & Partial<Pick<Day, 'blocks'>>>
/** Where a routine was put on one day only. */
export const movedTo = (blocks: Day['blocks'] | undefined, routineId: string) => { const b = blocks?.[routineId]; return b?.routineId && b.start ? { time: b.start, minutes: b.minutes } : null }
/** kept: something to avoid that was. slipped: one that wasn't. */
export type State = 'done' | 'left' | 'skipped' | 'kept' | 'slipped'
export interface Item {
  habit: Habit; routine: Routine | null; date: string
  /** What it asked for on this day, which may not be what it asks for now. */
  rule: Rule; entry: LogEntry | undefined; share: number; state: State
  /** For so many times a week or month: how many days of it have it so far. */
  period: { done: number; times: number; per: 'week' | 'month' } | null
  /** On any day and not needed any more in its week or month. */
  spare: boolean
  /** From when until when, as part of its day. The habit itself keeps what was entered. */
  at?: Span
}

export function itemOn(habit: Habit, routine: Routine | null, days: Days, date: string, weekStart: number): Item {
  const rule = ruleOn(habit, routine, date), entry = days.get(date)?.log[habit.id], share = shareOf(rule, entry)
  let period: Item['period'] = null
  if (rule.schedule.kind === 'times') {
    const { per, times } = rule.schedule, start = periodStart(date, per, weekStart)
    let done = 0
    for (let i = 0, d = start; i < periodDays(start, per); i++, d = plusDays(d, 1)) {
      const e = days.get(d)?.log[habit.id]
      // Nothing written down isn't a day of avoiding yet.
      if (e && !e.skipped && shareOf(ruleOn(habit, routine, d), e) === 1) done++
    }
    period = { done, times, per }
  }
  const state: State = entry?.skipped ? 'skipped' : rule.measure === 'avoid' ? (share ? 'kept' : 'slipped') : share === 1 ? 'done' : 'left'
  return { habit, routine, date, rule, entry, share, state, period, spare: state === 'left' && !!period && period.done >= period.times }
}

export const partAt = (time: string, parts: RoutinePrefs['parts']): DayPart =>
  time < parts.morning || time >= parts.evening ? 'evening' : time >= parts.afternoon ? 'afternoon' : 'morning'
const partOf = (x: Pick<Routine | Habit, 'time' | 'part'>, prefs: RoutinePrefs) => (x.time ? partAt(x.time, prefs.parts) : x.part)

export interface Group { routine: Routine | null; items: Item[] }
export interface DayView {
  parts: { part: DayPart; groups: Group[] }[]
  paused: { id: string; title: string }[]
  /** Routines left out of this day only. */
  skipped: { id: string; title: string }[]
  /** Of what there is to do: not what is to be avoided, skipped, or not needed any more. */
  done: number; total: number
}
const PARTS: DayPart[] = ['morning', 'afternoon', 'evening', 'any']
/** After midnight but before the day ends is late, not early. */
const late = (time: string | null, prefs: RoutinePrefs) => (!time ? '~' : time < prefs.dayEnds ? `9${time}` : time)

export function dayView(usual: readonly Routine[], habits: readonly Habit[], days: Days, date: string, prefs: RoutinePrefs): DayView {
  const blocks = days.get(date)?.blocks, atWeekend = isWeekend(date, prefs.weekend)
  const routines = usual.map(r => { const m = movedTo(blocks, r.id), t = timed(r, atWeekend); return m ? { ...t, time: m.time } : t })
  const byId = new Map(routines.map(r => [r.id, r])), sorted = [...habits].sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt))
  const paused: DayView['paused'] = [], own = new Map<string, Item[]>(), loose: Item[] = []
  for (const r of routines) if (routineDay(r, date) === 'paused') paused.push({ id: r.id, title: r.title })
  for (const h of sorted) {
    const routine = (h.routineId && byId.get(h.routineId)) || null, state = habitDay(h, routine, date)
    if (state === 'paused' && !paused.some(p => p.id === h.routineId)) paused.push({ id: h.id, title: h.title })
    if (state !== 'on') continue
    const item = itemOn(h, routine, days, date, prefs.weekStart)
    if (routine) own.set(routine.id, [...(own.get(routine.id) ?? []), item])
    else loose.push({ ...item, at: spanOf(h, atWeekend) })
  }
  for (const [id, items] of own) {
    const { steps } = stepsOf(byId.get(id)!, items.map(i => i.habit), atWeekend, !!movedTo(blocks, id))
    own.set(id, items.map(i => ({ ...i, at: steps.get(i.habit.id) })))
  }
  const has = new Set(habits.map(h => h.routineId))
  // Habits have a first day; without them a routine isn't on days from before it was made.
  const begun = (r: Routine) => r.schedule.kind === 'once' || (r.schedule.starts ?? dayAt(new Date(r.createdAt), prefs.dayEnds)) <= date
  // One without habits is time kept free: it is shown on its days, with nothing to check off.
  const cards = routines.filter(r => own.has(r.id) || (!has.has(r.id) && routineDay(r, date) === 'on' && begun(r)))
    .sort((a, b) => late(a.time, prefs).localeCompare(late(b.time, prefs)) || a.order - b.order)
  const parts = PARTS.map(part => {
    const groups: Group[] = cards.filter(r => partOf(r, prefs) === part).map(routine => ({ routine, items: own.get(routine.id) ?? [] }))
    const alone = loose.filter(i => partOf({ time: i.at!.from, part: i.habit.part }, prefs) === part).sort((a, b) => late(a.at!.from, prefs).localeCompare(late(b.at!.from, prefs)))
    if (alone.length) groups.push({ routine: null, items: alone })
    return { part, groups }
  }).filter(p => p.groups.length)
  const counted = [...own.values(), loose].flat().filter(i => i.state === 'done' || (i.state === 'left' && !i.spare))
  const skipped = usual.filter(r => !(r.archivedOn && r.archivedOn <= date) && isSkipped(routineSchedule(r, date), date)).map(r => ({ id: r.id, title: r.title }))
  return { parts, paused, skipped, done: counted.filter(i => i.state === 'done').length, total: counted.length }
}
