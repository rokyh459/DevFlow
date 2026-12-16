import React, { useMemo } from 'react'
import { Page } from '../../app/Shell'
import { useTasks } from '../../app/hooks'
import { UNSORTED } from '../../app/nav'
import { useRoute } from '../../app/router'
import { Skeleton } from '../../ui'
import { DocPage } from '../docs/DocPage'
import { ProjectDocs } from '../docs/Docs'
import { ProjectNotes } from '../notes/Notes'
import { TaskTable } from '../tasks/Tasks'

/** What belongs to no project: tasks (also what was caught in passing), docs and notes. Any of it can be put in one. */
export function InboxPage() {
  const { path } = useRoute()
  if (path[1] === 'docs' && path[2]) return <DocPage key={path[2]} project={null} id={path[2]} />
  const page = UNSORTED.find(i => i.path === `inbox/${path[1]}`) ?? UNSORTED[0]
  return (
    <Page title={page.label} icon={page.icon} meta="Outside any project">
      {path[1] === 'docs' ? <ProjectDocs project={null} /> : path[1] === 'notes' ? <ProjectNotes project={null} /> : <LooseTasks />}
    </Page>
  )
}

function LooseTasks() {
  const tasks = useTasks()
  const loose = useMemo(() => tasks?.list.filter(t => !t.projectId && !t.parentId), [tasks])
  return loose ? <TaskTable tasks={loose} placeholder="Write down anything…" empty="Capture from any page: right-click it and choose “Add to DevFlow”, or use the toolbar button." /> : <Skeleton />
}
