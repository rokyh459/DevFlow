import { useMemo } from 'react'
import { BLOCK_MINUTES, isClosed } from '@devflow/core/model/plan'
import type { Task } from '@devflow/core/model/schemas'
import { EVENT_TASK, startOf } from '@devflow/core/google/links'
import { plusDays } from '@devflow/core/routine/day'
import { isOn } from '@devflow/core/modules/flags'
import { isoDay } from '@devflow/kit/calendar/time'
import type { Meeting } from '@devflow/kit/calendar/today'
import { useProjects, useTasks } from '@devflow/kit/data/hooks'

/* Tasks on the day they are due, without having been planned: drawn like an event, and a click opens the task. */

export type DueMeeting = Meeting & { done?: boolean }

/** Those with a due date, of projects that are going on. */
export function useDue(): Task[] {
  const tasks = useTasks(), projects = useProjects()
  return useMemo(() => {
    if (!tasks || !projects) return []
    const active = new Set(projects.filter(p => p.status === 'Active').map(p => p.id))
    return tasks.list.filter(t => t.dueDate && (t.status === 'Done' || !isClosed(t)) && (!t.projectId || !isOn('projects') || active.has(t.projectId)))
  }, [tasks, projects])
}

/** At its time, or all day without one. Not on a day where Google holds time for it already. */
export function dueMeetings(due: readonly Task[], dates: readonly string[], events: readonly Meeting[], usual: number): DueMeeting[] {
  const days = new Set(dates), held = new Set(events.map(e => `${e.extendedProperties?.private?.[EVENT_TASK] ?? ''}|${isoDay(new Date(startOf(e)))}`))
  return due.filter(t => days.has(t.dueDate!) && !held.has(`${t.id}|${t.dueDate}`)).map(t => {
    const start = t.dueTime ? new Date(`${t.dueDate}T${t.dueTime}:00`) : null
    return {
      id: t.id, calendarId: 'due', summary: t.title, done: t.status === 'Done', extendedProperties: { private: { [EVENT_TASK]: t.id } },
      start: start ? { dateTime: start.toISOString() } : { date: t.dueDate! },
      end: start ? { dateTime: new Date(start.getTime() + (BLOCK_MINUTES[t.size ?? ''] ?? usual) * 60_000).toISOString() } : { date: plusDays(t.dueDate!, 1) },
    }
  })
}
