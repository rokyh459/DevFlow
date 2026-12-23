import type { Habit, Routine, Schedule } from '../model/schemas'
import { weekdayOf } from './day'

/* From when until when: of a routine and of each of its steps, which may be other times at the weekend. */

export type Times = Pick<Routine | Habit, 'time' | 'minutes'> & { weekend?: Routine['weekend'] }
export const WEEKEND = [6, 0]
export const isWeekend = (date: string, weekend: readonly number[]) => weekend.includes(weekdayOf(date))
/** With the times it has on such a day. */
export const timed = <T extends Times>(x: T, atWeekend: boolean): T => (atWeekend && x.time && x.weekend ? { ...x, time: x.weekend.time, minutes: x.weekend.minutes } : x)

const DAY = 1440, pad = (n: number) => String(n).padStart(2, '0')
const minutesIn = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))
export const laterBy = (time: string, minutes: number) => { const m = (((minutesIn(time) + minutes) % DAY) + DAY) % DAY; return `${pad(Math.floor(m / 60))}:${pad(m % 60)}` }
/** From one time until the next time it is the other; null when they are the same. */
export const between = (from: string, to: string) => (minutesIn(to) - minutesIn(from) + DAY) % DAY || null

export interface Span { from: string | null; to: string | null; minutes: number }
const lengthOf = (h: Pick<Habit, 'measure' | 'target'>, minutes: number | null) => (h.measure === 'timer' ? h.target : minutes) ?? 0
/** A habit on its own. */
export const spanOf = (h: Habit, atWeekend: boolean): Span => { const t = timed(h, atWeekend), minutes = lengthOf(h, t.minutes); return { from: t.time, to: t.time && minutes ? laterBy(t.time, minutes) : null, minutes } }

/**
 * A routine's steps one after another from its start (`routine` has the times of that day already). A step with a time
 * of its own begins then. It doesn't when the routine was moved for a day, or has other weekend times and the step hasn't.
 */
export function stepsOf(routine: Times, habits: readonly Habit[], atWeekend: boolean, moved = false): { steps: Map<string, Span>; minutes: number } {
  const steps = new Map<string, Span>()
  let start = routine.time, at = 0, end = 0
  for (const h of habits) {
    const own = moved || (atWeekend && routine.weekend && !h.weekend) ? { time: null, minutes: h.minutes } : timed(h, atWeekend)
    start ??= own.time
    // Up to half a day earlier or later than the start.
    if (own.time && start) at = ((minutesIn(own.time) - minutesIn(start) + DAY * 1.5) % DAY) - DAY / 2
    const minutes = lengthOf(h, own.minutes)
    steps.set(h.id, { from: start && laterBy(start, at), to: start && minutes ? laterBy(start, at + minutes) : null, minutes })
    at += minutes
    end = Math.max(end, at)
  }
  return { steps, minutes: end }
}
/** What it was said to take, else until its last step ends. */
export const minutesOf = (r: Times, habits: readonly Habit[], atWeekend = false) => r.minutes ?? stepsOf(r, habits, atWeekend).minutes
