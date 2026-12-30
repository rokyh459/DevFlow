import { weekStart } from '@devflow/core/weekStart'
import type { Cal, CalEvent } from '@devflow/core/google/api'

/** An event as the calendar draws it, in this computer's time. */
export interface Entry { key: string; id: string; calendarId: string; color: string; title: string; allDay: boolean; start: Date; end: Date; /** First and last day it is on. */ from: string; to: string; declined: boolean; place?: string; /** Of the daily routine: checked off. */ done?: boolean; /** There every such day, so drawn quieter. */ quiet?: boolean; /** A task: it has a circle to tell it from an event. */ task?: boolean; /** As Google has it. */ event?: CalEvent
  /** A DevFlow task's due date or milestone's target, not a Google event. */
  devflow?: { kind: 'task' | 'milestone'; key?: string; project?: string; late?: boolean } }

const pad = (n: number) => String(n).padStart(2, '0')
export const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
/** Noon, so a change of clocks can't move it to another day. */
export const noon = (day: string) => new Date(`${day}T12:00:00`)
export const plusDays = (day: string, n: number) => { const d = noon(day); d.setDate(d.getDate() + n); return isoDay(d) }
export const plusMonths = (day: string, n: number) => {
  const d = noon(day), want = d.getDate()
  d.setDate(1); d.setMonth(d.getMonth() + n)
  d.setDate(Math.min(want, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()))
  return isoDay(d)
}
export const startOfWeek = (day: string, first = weekStart()) => plusDays(day, -((noon(day).getDay() - first + 7) % 7))
export const daysFrom = (day: string, n: number) => Array.from({ length: n }, (_, i) => plusDays(day, i))
/** The whole weeks a month touches. */
export const monthDays = (day: string, first = weekStart()) => {
  const start = startOfWeek(`${day.slice(0, 8)}01`, first)
  const last = plusDays(plusMonths(`${day.slice(0, 8)}01`, 1), -1)
  return daysFrom(start, Math.ceil((Math.round((noon(last).getTime() - noon(start).getTime()) / 86_400_000) + 1) / 7) * 7)
}
export const time = (d: Date) => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
/** "09:30", for a time field. */
export const clock = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`

export function toEntry(e: CalEvent, cal: Pick<Cal, 'id' | 'backgroundColor'>): Entry {
  const allDay = !!e.start.date
  const start = allDay ? new Date(`${e.start.date}T00:00:00`) : new Date(e.start.dateTime!)
  const end = allDay ? new Date(`${e.end.date}T00:00:00`) : new Date(e.end.dateTime!)
  // Both ends stop just before: an all-day event's end is the next morning, and one until midnight isn't on the next day.
  const last = new Date(Math.max(start.getTime(), end.getTime() - 1))
  return { key: `${cal.id}|${e.id}`, id: e.id, calendarId: cal.id, color: cal.backgroundColor ?? 'var(--accent)', event: e, title: e.summary?.trim() || '(no title)', allDay, start, end, from: isoDay(start), to: isoDay(last), declined: !!e.attendees?.some(a => a.self && a.responseStatus === 'declined'), place: e.location }
}
export const onDay = (list: Entry[], day: string) => list.filter(e => e.from <= day && e.to >= day)
  .sort((a, b) => Number(b.allDay || b.from !== b.to) - Number(a.allDay || a.from !== a.to) || a.start.getTime() - b.start.getTime() || a.title.localeCompare(b.title))

/** Events at the same time sit side by side: for each, which lane of how many. `day` cuts what runs past midnight. */
export function lanes(list: Entry[], day: string): { entry: Entry; top: number; height: number; lane: number; of: number }[] {
  const from = new Date(`${day}T00:00:00`).getTime(), to = new Date(`${plusDays(day, 1)}T00:00:00`).getTime()
  const span = to - from // 23 or 25 hours when the clocks change
  return sideBySide(list.map(entry => {
    const a = Math.max(entry.start.getTime(), from)
    return { entry, a, b: Math.min(Math.max(entry.end.getTime(), a + 20 * 60_000), to) }
  })).map(({ entry, a, b, lane, of }) => ({ entry, top: (a - from) / span, height: (b - a) / span, lane, of }))
}
/** Gives each span from `a` to `b` a lane that is free then, and says how many there are beside each other. */
export function sideBySide<T extends { a: number; b: number }>(list: T[]): (T & { lane: number; of: number })[] {
  const items = list.map(x => ({ ...x, lane: 0, of: 1 })).sort((x, y) => x.a - y.a || y.b - x.b)
  let group: typeof items = [], until = -Infinity
  const close = () => { const of = Math.max(1, ...group.map(g => g.lane + 1)); for (const g of group) g.of = of; group = [] }
  for (const it of items) {
    if (it.a >= until) { close(); until = -Infinity }
    const busy = new Set(group.filter(g => g.b > it.a).map(g => g.lane))
    while (busy.has(it.lane)) it.lane++
    group.push(it)
    until = Math.max(until, it.b)
  }
  close()
  return items
}
export function whenText(e: Pick<Entry, 'allDay' | 'start' | 'end' | 'from' | 'to'>) {
  const d = (day: string) => noon(day).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', ...(day.slice(0, 4) === String(new Date().getFullYear()) ? {} : { year: 'numeric' }) })
  if (e.allDay) return e.from === e.to ? `${d(e.from)}, all day` : `${d(e.from)} – ${d(e.to)}`
  return e.from === e.to ? `${d(e.from)}, ${time(e.start)} – ${time(e.end)}` : `${d(e.from)}, ${time(e.start)} – ${d(e.to)}, ${time(e.end)}`
}
