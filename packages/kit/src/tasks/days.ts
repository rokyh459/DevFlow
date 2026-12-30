import { blockAt, blockLabel, byBlock, type BlockGroup } from '@devflow/core/model/dayBlock'
import { isClosed } from '@devflow/core/model/plan'
import type { Task } from '@devflow/core/model/schemas'
import { clock, plusDays } from '../calendar/time'
import { doneToday } from '../data/format'

export type DayTab = 'today' | 'tomorrow' | 'done'
/** Tasks under one heading of a day. `late` has no block: its day is over. */
export interface DayGroup { key: string; label: string; tasks: Task[] }

const named = (groups: BlockGroup<Task>[]): DayGroup[] => groups.map(({ block, tasks }) => ({ key: block ?? 'any', label: blockLabel(block), tasks }))

/** Today with what is late first, and tomorrow: each by block, what is done in its place. Tomorrow's are today's once the date is. */
export function daysOf(tasks: readonly Task[], today: string): { today: DayGroup[]; tomorrow: DayGroup[] } {
  const on = (day: string) => named(byBlock(tasks.filter(t => t.dueDate === day && t.status !== 'Cancelled')))
  const late = tasks.filter(t => t.dueDate && t.dueDate < today && !isClosed(t)).sort((a, b) => a.dueDate!.localeCompare(b.dueDate!))
  return { today: [...(late.length ? [{ key: 'late', label: 'Late', tasks: late }] : []), ...on(today)], tomorrow: on(plusDays(today, 1)) }
}

/** What was done today by when it was done: many of them were never planned for a block. */
export function doneGroups(tasks: readonly Task[]): DayGroup[] {
  const at = (t: Task) => ({ ...t, dueTime: null, dueBlock: blockAt(clock(new Date(t.completedAt!))) })
  return named(byBlock(doneToday(tasks).map(at))).map(g => ({ ...g, tasks: g.tasks.sort((a, b) => a.completedAt!.localeCompare(b.completedAt!)) }))
}

/** "1. Fix the login", a line for each, to paste in a message or a report. */
export const numbered = (tasks: readonly Pick<Task, 'title'>[]) => tasks.map((t, i) => `${i + 1}. ${t.title}`).join('\n')

/** The chosen parts as one text, each under its name, unless there was only one to choose. */
export const joined = (parts: readonly { label: string; text: string }[], headings: boolean) =>
  parts.filter(p => p.text.trim()).map(p => (headings ? `${p.label}\n${p.text.trim()}` : p.text.trim())).join('\n\n')
