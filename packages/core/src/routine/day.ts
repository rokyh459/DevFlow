import { encodeTime } from 'ulid'

/*
 * Days are "2026-12-22", in this computer's time, and end when the person says (03:00 unless changed). Counting with them
 * is done in UTC, where every day has 24 hours, so a change of clocks can't lose or repeat one.
 */

const DAY = 86_400_000
const pad = (n: number) => String(n).padStart(2, '0')
const utc = (date: string) => Date.parse(`${date}T00:00:00Z`)
const text = (ms: number) => new Date(ms).toISOString().slice(0, 10)

export const plusDays = (date: string, n: number) => text(utc(date) + n * DAY)
/** Days from `a` to `b`. */
export const daysBetween = (a: string, b: string) => Math.round((utc(b) - utc(a)) / DAY)
/** 0 is Sunday. */
export const weekdayOf = (date: string) => new Date(utc(date)).getUTCDay()
export const lastOfMonth = (date: string) => new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0)).getUTCDate()

/** The day it is for the person at a moment: at 00:30 still the evening before. */
export function dayAt(now: Date, dayEnds: string): string {
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
  return `${pad(now.getHours())}:${pad(now.getMinutes())}` < dayEnds ? plusDays(date, -1) : date
}

/** The first day of its week or month. */
export const periodStart = (date: string, per: 'week' | 'month', weekStart: number) =>
  per === 'month' ? `${date.slice(0, 8)}01` : plusDays(date, -((weekdayOf(date) - weekStart + 7) % 7))
export const periodDays = (start: string, per: 'week' | 'month') => (per === 'month' ? lastOfMonth(start) : 7)

/** A record's id made from its date, in the form of a ULID: two computers that write the same day write the same record. */
const idOf = (date: string, tail: string) => `${encodeTime(utc(date), 10)}${tail.repeat(16)}`
export const dayId = (date: string) => idOf(date, '0')
export const journalId = (date: string, kind: 'day' | 'week' = 'day') => idOf(date, kind === 'week' ? '1' : '0')
