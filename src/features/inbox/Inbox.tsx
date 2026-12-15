import React from 'react'
import { Inbox as InboxIcon, Trash2 } from 'lucide-react'
import { isClosed } from '../../core/model/plan'
import { Page } from '../../app/Shell'
import { act, useProjects, useTasks } from '../../app/hooks'
import { Button, Dropdown, EmptyState, IconButton, Skeleton } from '../../ui'
import { newProject } from '../projects/NewProject'
import { QuickAdd, TaskRow } from '../tasks/TaskRow'

/** Things caught in passing, to be put in a project. */
export function InboxPage() {
  const tasks = useTasks()
  const projects = useProjects()
  const items = tasks?.list.filter(t => !t.projectId && !isClosed(t)).sort((a, b) => b.id.localeCompare(a.id))
  return (
    <Page title="Unsorted" icon={InboxIcon} count={items?.length} narrow>
      {!items || !projects ? <Skeleton /> : (
        <>
          <div className="rows"><QuickAdd placeholder="Write down anything…" autoFocus={!items.length} /></div>
          {items.length ? (
            <div className="rows">
              {items.map(t => <TaskRow key={t.id} task={t} byId={tasks!.byId} trailing={<>
                {projects.length ? <Dropdown variant="ghost" size="s" className="compact" label={`Put “${t.title}” in a project`} placeholder="Put in…" value={null}
                  options={projects.map(p => ({ value: p.id, label: p.name }))} onChange={projectId => projectId && act('task.update', { id: t.id, projectId })} />
                  : <Button small variant="quiet" onClick={newProject}>New project</Button>}
                <IconButton small label={`Move “${t.title}” to Trash`} onClick={() => act('task.delete', { id: t.id })}><Trash2 size={14} /></IconButton>
              </>} />)}
            </div>
          ) : <EmptyState icon={<InboxIcon size={18} />} title="Nothing to sort">Capture from any page: right-click it and choose “Add to DevFlow”, or use the toolbar button.</EmptyState>}
        </>
      )}
    </Page>
  )
}
