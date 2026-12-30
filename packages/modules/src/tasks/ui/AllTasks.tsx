import { useMemo } from 'react'
import { inScope, useTasks, type Scope } from '@devflow/kit/data/hooks'
import { TASKS } from '@devflow/kit/data/samples'
import { Ghost } from '@devflow/ui'
import { TaskTable } from './Tasks'

export function AllTasks({ scope }: { scope: Scope }) {
  const tasks = useTasks()
  const shown = useMemo(() => tasks?.list.filter(t => inScope(scope, t.projectId)), [tasks, scope])
  return <Ghost on={!shown}><TaskTable scope={scope} tasks={shown ?? TASKS} placeholder="Write down anything…"
    empty={scope === 'project' ? 'Tasks from your projects show up here.' : 'Right-click any page and choose “Add to DevFlow”.'} /></Ghost>
}
