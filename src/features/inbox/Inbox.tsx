import React, { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../database/db'
import { Page } from '../../app/Shell'
import { inScope, useTasks, type Scope } from '../../app/hooks'
import { UNSORTED } from '../../app/nav'
import { useRoute } from '../../app/router'
import { TASKS } from '../../app/samples'
import { Ghost, Segmented } from '../../ui'
import { DocPage } from '../docs/DocPage'
import { ProjectDocs } from '../docs/Docs'
import { ProjectNotes } from '../notes/Notes'
import { TaskTable } from '../tasks/Tasks'

const KEY = 'devflow-scope'
const SCOPES: { value: Scope; label: string }[] = [{ value: 'all', label: 'All' }, { value: 'project', label: 'In a project' }, { value: 'none', label: 'No project' }]
const saved = (): Scope => SCOPES.find(s => s.value === localStorage.getItem(KEY))?.value ?? 'all'

/** All tasks, docs and notes: those of every project, and what belongs to none (also what was caught in passing). */
export function InboxPage() {
  const { path } = useRoute()
  const [scope, setScope] = useState(saved)
  if (path[1] === 'docs' && path[2]) return <AllDocsDoc id={path[2]} scope={scope} />
  const page = UNSORTED.find(i => i.path === `inbox/${path[1]}`) ?? UNSORTED[0]
  return (
    <Page title={page.label} icon={page.icon}
      views={<Segmented size="s" label="Show" value={scope} options={SCOPES} onChange={s => { localStorage.setItem(KEY, s); setScope(s) }} />}>
      {path[1] === 'docs' ? <ProjectDocs project={null} scope={scope} /> : path[1] === 'notes' ? <ProjectNotes project={null} scope={scope} /> : <AllTasks scope={scope} />}
    </Page>
  )
}

/** A doc opened from the page of all docs: shown with its project's actions, beside all the docs that page lists. */
function AllDocsDoc({ id, scope }: { id: string; scope: Scope }) {
  // Read together: until another doc's project is known, the doc that was open stays.
  const found = useLiveQuery(async () => {
    const at = (await db.docs.get(id))?.projectId
    return { id, project: (at && await db.projects.get(at)) || null }
  }, [id])
  return found ? <DocPage project={found.project} id={found.id} scope={scope} /> : null
}

function AllTasks({ scope }: { scope: Scope }) {
  const tasks = useTasks()
  const shown = useMemo(() => tasks?.list.filter(t => inScope(scope, t.projectId)), [tasks, scope])
  return <Ghost on={!shown}><TaskTable scope={scope} tasks={shown ?? TASKS} placeholder="Write down anything…"
    empty={scope === 'project' ? 'The tasks in your projects show up here.' : 'Capture from any page: right-click it and choose “Add to DevFlow”, or use the toolbar button.'} /></Ghost>
}
