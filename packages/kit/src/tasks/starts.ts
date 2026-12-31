import { useMemo } from 'react'
import { startsIn } from '@devflow/core/model/cycle'
import type { Activity, Status, Task } from '@devflow/core/model/schemas'
import { useRows } from '../data/hooks'

/** When tasks began, for those from before DevFlow kept it: from Activity. Only read when one of these needs it: that is all of the history. */
export function useStarts(tasks: Pick<Task, 'status' | 'startedAt'>[]): Map<string, string> | undefined {
  const wanted = tasks.some(t => !t.startedAt && (t.status === 'Done' || t.status === 'In Progress' || t.status === 'In Review'))
  const activity = useRows<Activity>(wanted ? 'activity' : null, false), statuses = useRows<Status>(wanted ? 'statuses' : null, false)
  return useMemo(() => activity && statuses && startsIn(activity as Activity[], statuses as Status[]), [activity, statuses])
}
