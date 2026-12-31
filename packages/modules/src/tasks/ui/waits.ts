import { taskKey } from '@devflow/core/model/plan'
import { customStatusOf } from '@devflow/core/model/status'
import { useStatuses } from '@devflow/kit/layout/status'
import type { Project, Task } from '@devflow/core/model/schemas'

/** Tasks to wait for: the title first, then its key and status, grouped from what is being worked on to what is finished. */
const WAIT_ORDER = ['In Progress', 'In Review', 'Todo', 'Backlog', 'Done', 'Cancelled'] as const
const WAIT_GROUP: Record<string, string> = { 'In Progress': 'Being worked on', 'In Review': 'Being worked on', Todo: 'To do', Backlog: 'Backlog', Done: 'Finished', Cancelled: 'Finished' }
export function waitChoices(tasks: Task[], project: Project, statuses: ReturnType<typeof useStatuses>) {
  return [...tasks].sort((a, b) => WAIT_ORDER.indexOf(a.status as typeof WAIT_ORDER[number]) - WAIT_ORDER.indexOf(b.status as typeof WAIT_ORDER[number]) || (a.number ?? 0) - (b.number ?? 0))
    .map(t => ({ value: t.id, label: t.title, description: [project && taskKey(t, project), customStatusOf(t, statuses)?.title ?? t.status].filter(Boolean).join(' · '), keywords: project ? taskKey(t, project) : undefined, group: WAIT_GROUP[t.status] ?? 'To do' }))
}
