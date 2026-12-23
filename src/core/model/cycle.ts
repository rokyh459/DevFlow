import type { Activity, Status, Task } from './schemas'

/** How long tasks take, from when work first began to when they were finished: by the clock, nights and weekends too. */
const HOUR = 3_600_000, DAY = 24 * HOUR
export type Size = NonNullable<Task['size']>
/** What a size stands for (as its menu says), and the longest that still is. */
export const MEANT: Record<Size, { text: string; most: number }> = {
  XS: { text: 'under an hour', most: HOUR }, S: { text: 'half a day', most: 12 * HOUR }, M: { text: 'a day or two', most: 2 * DAY }, L: { text: 'most of a week', most: 7 * DAY }, XL: { text: 'too big: split it', most: Infinity },
}

/** When tasks from before the start was kept began, as far as Activity tells: the first time each was started or moved to it. */
export function startsIn(activity: Pick<Activity, 'at' | 'action' | 'summary' | 'targets'>[], statuses: Pick<Status, 'title' | 'base'>[] = []): Map<string, string> {
  const began = ['In Progress', 'In Review', ...statuses.filter(s => s.base === 'In Progress' || s.base === 'In Review').map(s => s.title)]
  const starts = new Map<string, string>()
  for (const a of activity) {
    // “Moved “Title” to In Progress: why”. After the title's closing quote, since a title may say anything.
    const to = /^Moved .*” to (.+)$/s.exec(a.summary)?.[1]
    if (a.action !== 'task.start' && !(to && began.some(b => to === b || to.startsWith(`${b}:`)))) continue
    for (const t of a.targets) if (t.type === 'task' && !(starts.get(t.id)! <= a.at)) starts.set(t.id, a.at)
  }
  return starts
}

/** Milliseconds from start to finish; null while it isn't done, or when nobody knows when it began. */
export function timeTaken(task: Pick<Task, 'id' | 'status' | 'startedAt' | 'completedAt'>, starts?: Map<string, string>): number | null {
  const from = task.startedAt ?? starts?.get(task.id)
  if (task.status !== 'Done' || !task.completedAt || !from) return null
  const ms = Date.parse(task.completedAt) - Date.parse(from)
  return ms >= 0 ? ms : null
}

export function lengthText(ms: number): string {
  const some = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`
  if (ms < HOUR) return some(Math.max(1, Math.round(ms / 60_000)), 'minute')
  if (ms < DAY) return some(Math.round(ms / HOUR), 'hour')
  const days = ms / DAY
  return days < 10 && Math.round(days * 2) % 2 ? `${Math.floor(Math.round(days * 2) / 2)}½ days` : some(Math.round(days), 'day')
}

export interface SizeTime { size: Size; count: number; middle: number; shortest: number; longest: number; over: boolean }
/** The usual time (the one in the middle: one forgotten task doesn't move it) for each size that has any. */
export function timeBySize(tasks: Task[], starts?: Map<string, string>): SizeTime[] {
  return (Object.keys(MEANT) as Size[]).flatMap(size => {
    const all = tasks.filter(t => !t.deletedAt && t.size === size).flatMap(t => timeTaken(t, starts) ?? []).sort((a, b) => a - b), n = all.length
    if (!n) return []
    const middle = n % 2 ? all[(n - 1) / 2] : (all[n / 2 - 1] + all[n / 2]) / 2
    return [{ size, count: n, middle, shortest: all[0], longest: all[n - 1], over: middle > MEANT[size].most }]
  })
}
