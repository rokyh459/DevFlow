import React from 'react'
import { ListTodo } from 'lucide-react'
import type { Task } from '../../core/model/schemas'
import { useProjects, useTasks } from '../../app/hooks'
import { setParam } from '../../app/router'
import { openWindow, WindowPanel } from '../../ui'
import { TaskRow } from '../tasks/TaskRow'

function List({ ids }: { ids: string[] }) {
  const tasks = useTasks(), projects = useProjects()
  if (!tasks) return null
  const rows = ids.map(id => tasks.byId.get(id)).filter((t): t is Task => !!t && !t.deletedAt)
  return <div className="rows">{rows.length ? rows.map(t => <TaskRow key={t.id} task={t} project={projects?.find(p => p.id === t.projectId)} byId={tasks.byId} />) : <p className="muted">Nothing here any more.</p>}</div>
}

/** The tasks behind one of Home's numbers: a window with them, or the task itself when it is just one. */
export function openTasks(title: string, tasks: Task[]) {
  if (tasks.length === 1) return setParam('task', tasks[0].id)
  const ids = tasks.map(t => t.id)
  openWindow(() => <WindowPanel label={title} width={620}><List ids={ids} /></WindowPanel>, { icon: <ListTodo size={16} /> })
}
