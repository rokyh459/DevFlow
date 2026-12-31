import { isClosed, isReady } from './plan'
import type { Task } from './schemas'

/** Numbers for the dashboard, calculated from the tasks themselves; nothing here is stored. */

/** The person's own calendar day of a moment: what was finished at 23:30 counts for that evening, not for tomorrow in UTC. */
export const localDay = (at: string | Date) => {
  const d = new Date(at), two = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
}
const shift = (now: Date, days: number) => localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 12))

export interface FlowBucket { from: string; to: string; finished: number; added: number }

export type FlowUnit = 'day' | 'week' | 'month' | 'year'

/** Tasks finished and added per day, week, month or year, oldest first. Weeks are the seven days up to today; months and years are the calendar's. */
export function taskFlow(tasks: Task[], count: number, unit: FlowUnit, now = new Date()): FlowBucket[] {
  const y = now.getFullYear(), m = now.getMonth()
  const buckets = Array.from({ length: count }, (_, i): FlowBucket => {
    const back = count - 1 - i
    const [from, to] = unit === 'month' ? [localDay(new Date(y, m - back, 1, 12)), localDay(new Date(y, m - back + 1, 0, 12))]
      : unit === 'year' ? [`${y - back}-01-01`, `${y - back}-12-31`]
        : unit === 'week' ? [shift(now, -back * 7 - 6), shift(now, -back * 7)] : [shift(now, -back), shift(now, -back)]
    return { from, to, finished: 0, added: 0 }
  })
  const at = (iso: string) => {
    const d = localDay(iso)
    let low = 0, high = buckets.length - 1
    while (low < high) { const mid = (low + high) >> 1; if (buckets[mid].to < d) low = mid + 1; else high = mid }
    return buckets[low] && d >= buckets[low].from && d <= buckets[low].to ? buckets[low] : undefined
  }
  for (const t of tasks) {
    if (t.deletedAt || t.status === 'Cancelled') continue
    const added = at(t.createdAt), finished = t.status === 'Done' && t.completedAt ? at(t.completedAt) : undefined
    if (added) added.added++
    if (finished) finished.finished++
  }
  return buckets
}

/** How many days, weeks, months or years reach back to the first task. */
export function unitsSince(tasks: Task[], unit: FlowUnit, now = new Date()): number {
  const first = new Date(tasks.reduce((min, t) => (t.deletedAt || t.status === 'Cancelled' ? min : Math.min(min, Date.parse(t.createdAt))), now.getTime()))
  const days = Math.round((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(first.getFullYear(), first.getMonth(), first.getDate())) / 86_400_000) + 1
  const years = now.getFullYear() - first.getFullYear()
  return unit === 'day' ? days : unit === 'week' ? Math.ceil(days / 7) : unit === 'month' ? years * 12 + now.getMonth() - first.getMonth() + 1 : years + 1
}

/** Everything since the first task, in the smallest steps that still fit a chart. */
export function wholeRange(tasks: Task[], now = new Date()): { count: number; unit: FlowUnit } {
  const since = (unit: FlowUnit) => unitsSince(tasks, unit, now)
  if (since('day') <= 14) return { count: 14, unit: 'day' }
  if (since('week') <= 26) return { count: Math.max(6, since('week')), unit: 'week' }
  return since('month') <= 36 ? { count: since('month'), unit: 'month' } : { count: since('year'), unit: 'year' }
}

export const OPEN_STATUS = ['Backlog', 'Todo', 'In Progress', 'In Review'] as const
export const openByStatus = (tasks: Task[]) => OPEN_STATUS.map(status => ({ status, count: tasks.filter(t => !t.deletedAt && t.status === status).length }))

/** Open work at a glance: what is being done, waits for another task, is late or due within a week. */
export function openStats(tasks: Task[], byId: Map<string, Task>, now = new Date()) {
  const today = shift(now, 0), week = shift(now, 6)
  const open = tasks.filter(t => !t.deletedAt && !isClosed(t))
  const doing = open.filter(t => t.status === 'In Progress' || t.status === 'In Review')
  const late = open.filter(t => t.dueDate && t.dueDate < today), soon = open.filter(t => t.dueDate && t.dueDate >= today && t.dueDate <= week)
  return {
    open: open.length, doing: doing.length, review: doing.filter(t => t.status === 'In Review').length,
    waiting: open.filter(t => !doing.includes(t) && !isReady(t, byId)).length,
    late: late.length, dueSoon: soon.length,
  }
}

/** The tasks behind the numbers: late, due within a week, and finished in the last seven days, newest first. */
export function tasksBehind(tasks: Task[], now = new Date()) {
  const today = shift(now, 0), week = shift(now, 6), from = shift(now, -6)
  const open = tasks.filter(t => !t.deletedAt && !isClosed(t)), byDue = (a: Task, b: Task) => a.dueDate!.localeCompare(b.dueDate!)
  return {
    late: open.filter(t => t.dueDate && t.dueDate < today).sort(byDue),
    soon: open.filter(t => t.dueDate && t.dueDate >= today && t.dueDate <= week).sort(byDue),
    finished: tasks.filter(t => !t.deletedAt && t.status === 'Done' && t.completedAt && localDay(t.completedAt) >= from && localDay(t.completedAt) <= today).sort((a, b) => b.completedAt!.localeCompare(a.completedAt!)),
  }
}

/** Round marks for a count axis, from 0 to at least `max`, in two to four steps. */
export function countTicks(max: number): number[] {
  let step = 1
  for (let unit = 1; ; unit *= 10) {
    const fits = [1, 2, 5].map(n => n * unit).find(s => s * 4 >= max)
    if (fits) { step = fits; break }
  }
  return Array.from({ length: Math.max(2, Math.ceil(max / step)) + 1 }, (_, i) => i * step)
}
