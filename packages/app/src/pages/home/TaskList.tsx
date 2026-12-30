import { ListTodo } from 'lucide-react'
import type { Task } from '@devflow/core/model/schemas'
import { useProjects, useTasks } from '@devflow/kit/data/hooks'
import { setParam } from '@devflow/kit/routing/router'
import { openWindow, WindowPanel, Paged } from '@devflow/ui'
import { TaskRow } from '@devflow/kit/tasks/TaskRow'

function List({ ids }: { ids: string[] }) {
  const tasks = useTasks(), projects = useProjects()
  if (!tasks) return null
  const rows = ids.map(id => tasks.byId.get(id)).filter((t): t is Task => !!t && !t.deletedAt)
  if (!rows.length) return <p className="muted">Nothing here any more.</p>
  return <Paged items={rows} size={10} noun={['task', 'tasks']}>{page => <div className="rows">
    {page.map(t => <TaskRow key={t.id} task={t} project={projects?.find(p => p.id === t.projectId)} byId={tasks.byId} />)}
  </div>}</Paged>
}

/** The tasks behind one of Home's numbers: a window with them, or the task itself when it is just one. */
export function openTasks(title: string, tasks: Task[]) {
  if (tasks.length === 1) return setParam('task', tasks[0].id)
  const ids = tasks.map(t => t.id)
  openWindow(() => <WindowPanel label={title} width={620}><List ids={ids} /></WindowPanel>, { icon: <ListTodo size={16} /> })
}
