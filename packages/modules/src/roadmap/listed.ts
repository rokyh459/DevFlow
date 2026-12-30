import { isClosed } from '@devflow/core/model/plan'
import type { Task } from '@devflow/core/model/schemas'

/** How many a milestone lists on the roadmap: of the open ones, and of the done ones. The rest is in the milestone itself. */
const SHOWN = 6

/** What is left first, what is being worked on on top; under it what was done, the last one first, so a task that is ticked stays in sight. */
export function listed(tasks: readonly Task[]): { shown: Task[]; more: number } {
  const top = tasks.filter(t => !t.parentId)
  const open = top.filter(t => !isClosed(t)).sort((a, b) => Number(b.status === 'In Progress') - Number(a.status === 'In Progress'))
  const done = top.filter(isClosed).sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''))
  const shown = [...open.slice(0, SHOWN), ...done.slice(0, SHOWN)]
  return { shown, more: top.length - shown.length }
}
