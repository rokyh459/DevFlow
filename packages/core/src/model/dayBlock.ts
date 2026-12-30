import { DAY_BLOCK, PRIORITY, type Task } from './schemas'

/* The part of its day a task is planned for. A time says it by itself: the two never disagree. */

export type DayBlock = (typeof DAY_BLOCK)[number]
export const BLOCK_LABEL: Record<DayBlock, string> = { early: 'Early morning', morning: 'Morning', midday: 'Midday', afternoon: 'Afternoon', evening: 'Evening', night: 'Night' }
export const ANY_TIME = 'Any time'
export const blockLabel = (block: DayBlock | null) => (block ? BLOCK_LABEL[block] : ANY_TIME)

/** When each starts. It lasts until the next one, the last until midnight. */
const STARTS: Record<DayBlock, string> = { early: '00:00', morning: '08:00', midday: '12:00', afternoon: '14:00', evening: '17:00', night: '21:00' }
export const blockStart = (block: DayBlock) => STARTS[block]
/** The block a time (HH:MM) is in. */
export const blockAt = (time: string): DayBlock => [...DAY_BLOCK].reverse().find(b => STARTS[b] <= time) ?? 'early'

type Due = Partial<Pick<Task, 'dueDate' | 'dueTime' | 'dueBlock'>>
/** Its block; null for any time. One from before there were blocks has it from its time. */
export const blockOf = (t: Due): DayBlock | null => (t.dueTime ? blockAt(t.dueTime) : t.dueBlock ?? null)

/** What else changes with a due date, time or block, so that they go together. */
export function settleDue(input: Due, before?: Due): Due {
  const next = { ...before, ...input }
  if (!next.dueDate) return { ...(next.dueTime ? { dueTime: null } : {}), ...(next.dueBlock ? { dueBlock: null } : {}) }
  if (input.dueTime) return { dueBlock: blockAt(input.dueTime) }
  return input.dueBlock !== undefined && next.dueTime && blockAt(next.dueTime) !== input.dueBlock ? { dueTime: null } : {}
}

export interface BlockGroup<T> { block: DayBlock | null; tasks: T[] }
/** One day's tasks by block, in the order of the day, and those for any time last. In a block those with a time come first, then the most urgent. */
export function byBlock<T extends Pick<Task, 'dueTime' | 'dueBlock' | 'priority' | 'order'>>(tasks: readonly T[]): BlockGroup<T>[] {
  const groups = new Map<DayBlock | null, T[]>([...DAY_BLOCK, null].map(b => [b, []]))
  for (const t of tasks) groups.get(blockOf(t))!.push(t)
  const sorted = (list: T[]) => list.sort((a, b) => (a.dueTime ?? '99').localeCompare(b.dueTime ?? '99') || PRIORITY.indexOf(b.priority) - PRIORITY.indexOf(a.priority) || a.order - b.order)
  return [...groups].filter(([, list]) => list.length).map(([block, list]) => ({ block, tasks: sorted(list) }))
}
