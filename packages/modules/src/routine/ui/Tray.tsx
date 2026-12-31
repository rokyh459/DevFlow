import React, { useMemo, useState } from 'react'
import { CalendarPlus, MoreHorizontal } from 'lucide-react'
import { isOn } from '@devflow/core/modules/flags'
import { BLOCK_MINUTES, isClosed, isReady, rankReady } from '@devflow/core/model/plan'
import type { Task } from '@devflow/core/model/schemas'
import type { PlanItem } from '@devflow/core/routine/plan'
import { dueLabel } from '@devflow/kit/data/format'
import { act, useProjects, useRecords, useTasks } from '@devflow/kit/data/hooks'
import { setParams } from '@devflow/kit/routing/router'
import { onPhone } from '@devflow/kit/routing/surface'
import { toggleDone } from '@devflow/kit/tasks/TaskRow'
import { Button, IconButton, Pill, TaskCheck } from '@devflow/ui'

const FEW = 5, MANY = 12
/** Tasks worth a place in the day: due by then first, then what is ready, best first. */
function useWorthDoing(date: string, planned: ReadonlySet<string>) {
  const tasks = useTasks(), projects = useProjects(), milestones = useRecords('milestone'), phases = useRecords('phase')
  return useMemo(() => {
    if (!tasks || !projects || !milestones || !phases) return []
    const active = new Set(projects.filter(p => p.status === 'Active').map(p => p.id))
    const open = tasks.list.filter(t => !isClosed(t) && !planned.has(t.id) && (!t.projectId || !isOn('projects') || active.has(t.projectId)))
    const due = open.filter(t => t.dueDate && t.dueDate <= date).sort((a, b) => a.dueDate!.localeCompare(b.dueDate!)), has = new Set(due.map(t => t.id))
    const going = open.filter(t => !has.has(t.id) && t.status === 'In Progress'), ready = open.filter(t => !has.has(t.id) && t.status === 'Todo' && isReady(t, tasks.byId))
    return [...due, ...rankReady(going, milestones, phases), ...rankReady(ready, milestones, phases)].slice(0, MANY)
  }, [tasks, projects, milestones, phases, date, planned])
}

export interface Loose { id?: string; taskId?: string; title: string; minutes: number }
interface Row extends Loose { key: string; task: Task | null; done: boolean; open: () => void; /** Its window in the plan, where the name opens the task. */ plan?: () => void }

/** What has no time yet, in one list: what was put on this day without one, and tasks that could go on it. */
export function Tray({ date, items, there, usual, locked, onOpen, onFit, drag }: {
  date: string; items: readonly PlanItem[]; /** Tasks that are on the day already. */ there: ReadonlySet<string>; /** How long a task without a size is. */ usual: number
  locked: boolean; onOpen: (i: PlanItem) => void; onFit: (what: Loose) => void; drag: (what: Loose) => React.HTMLAttributes<HTMLElement>
}) {
  const [all, setAll] = useState(false), worth = useWorthDoing(date, there)
  const isDue = (r: Row) => !r.done && !!r.task?.dueDate && r.task.dueDate <= date
  const details = (t: Task) => () => setParams({ task: t.id })
  const rows: Row[] = [
    ...items.filter(i => i.start === null).map(i => ({ key: i.key, id: i.id, title: i.title, minutes: i.minutes, task: i.task, done: i.done,
      ...(i.task && isOn('tasks') ? { open: details(i.task), plan: onPhone() ? undefined : () => onOpen(i) } : { open: () => onOpen(i) }) })),
    ...(locked ? [] : worth.map(t => ({ key: t.id, taskId: t.id, title: t.title, minutes: BLOCK_MINUTES[t.size ?? ''] ?? usual, task: t, done: false, open: details(t) }))),
  ]
  if (!rows.length) return null
  // What is due first, what is done last.
  const rank = (r: Row) => (r.done ? 2 : isDue(r) ? 0 : 1), sorted = rows.sort((a, b) => rank(a) - rank(b)), title = locked ? 'Without a time' : 'To plan'
  return (
    <div className="plan-tray" role="group" aria-label={title}>
      <h3>{title}</h3>
      <ul className={all ? 'edge-y' : undefined} data-all={all || undefined}>{sorted.slice(0, all ? undefined : FEW).map(r => (
        <li key={r.key} data-done={r.done || undefined} {...(locked || r.done ? {} : drag(r))}>
          <TaskCheck status={r.task?.status ?? (r.done ? 'Done' : 'Todo')} title={r.title}
            onToggle={() => (r.task ? toggleDone(r.task) : act('day.plan', { date, id: r.id, outcome: r.done ? null : 'done' }, { quiet: true }))} />
          <button type="button" className="plan-name" onClick={r.open}>{r.title}</button>
          {isDue(r) && <Pill tone={dueLabel(r.task!.dueDate)?.tone}>{dueLabel(r.task!.dueDate)?.text}</Pill>}
          {r.plan && <IconButton small label={`Change the plan for ${r.title}`} onClick={r.plan}><MoreHorizontal size={15} /></IconButton>}
          {!locked && !r.done && <IconButton small label={`Give ${r.title} a time`} onClick={() => onFit(r)}><CalendarPlus size={15} /></IconButton>}
        </li>))}</ul>
      {rows.length > FEW && <Button small variant="ghost" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show ${rows.length - FEW} more`}</Button>}
    </div>
  )
}
