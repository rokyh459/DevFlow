import { ListTodo } from 'lucide-react'
import { isClosed } from '@devflow/core/model/plan'
import { db } from '@devflow/core/database/db'
import type { UiPart } from '@devflow/kit/registry/parts'

/** The open ones, without their subtasks. */
const open = (projectId: string) => db.tasks.where('projectId').equals(projectId).filter(t => !t.deletedAt && !t.parentId && !isClosed(t)).count()

export const tasksUi: UiPart = {
  commands: {
    'new.task': async (due?: string) => {
      const [m, { openProjects, projectHere }] = await Promise.all([import('./NewTask'), import('@devflow/kit/forms/create')])
      m.newTask(await openProjects(), projectHere(), due)
    },
  },
  phonePages: { inbox: () => import('./Unsorted').then(m => m.UnsortedReading) },
  projectTabs: [{ module: 'tasks', path: 'tasks', load: () => import('./Tasks').then(m => m.ProjectTasks), count: open }],
  allPages: [{ module: 'tasks', path: '', load: () => import('./AllTasks').then(m => m.AllTasks) }],
  details: [{ module: 'tasks', param: 'task', label: 'Task details', icon: ListTodo, ahead: true, phone: true, load: () => import('./TaskDetail').then(m => m.TaskDetail) }],
}
