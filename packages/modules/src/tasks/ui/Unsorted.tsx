import { CheckSquare } from 'lucide-react'
import { isClosed } from '@devflow/core/model/plan'
import { useTasks } from '@devflow/kit/data/hooks'
import { ListCard } from '@devflow/kit/layout/lists'
import { Page } from '@devflow/kit/layout/Page'
import { TaskRow } from '@devflow/kit/tasks/TaskRow'
import { EmptyState } from '@devflow/ui'

/** Tasks in no project: where a reminder of one leads. */
export function UnsortedReading() {
  const tasks = useTasks(), open = tasks?.list.filter(t => !t.projectId && !t.parentId && !isClosed(t))
  return <Page title="Tasks" icon={CheckSquare}>{tasks && open && (open.length
    ? <ListCard title="Not in a project" count={open.length} noun={['task', 'tasks']}>{open.map(t => <TaskRow key={t.id} task={t} project={null} byId={tasks.byId} />)}</ListCard>
    : <EmptyState art="clear" title="Nothing here">Nothing unsorted.</EmptyState>)}</Page>
}
