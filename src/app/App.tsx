import React, { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { bootstrap } from '../core/bootstrap'
import { installAgentApi } from '../core/agent/api'
import { undoChanges } from '../core/actions/registry'
import { getActiveWorkspaceId } from '../core/session'
import { onChange } from '../core/events'
import { db } from '../database/db'
import { Shell, NAV } from './Shell'
import { navigate, useRoute } from './router'
import { useUi } from './state'
import { CommandPalette } from './CommandPalette'
import { FormDialogHost } from './FormDialog'
import { Today, Inbox, MyWork } from '../features/today/Views'
import { Projects } from '../features/projects/Projects'
import { ProjectPage } from '../features/projects/ProjectPage'
import { TaskDetail } from '../features/tasks/TaskDetail'
import { BugDetail } from '../features/bugs/BugDetail'
import { Bugs } from '../features/bugs/Bugs'
import { Roadmap } from '../features/roadmap/Roadmap'
import { Notes, Snippets } from '../features/notes/Notes'
import { Time } from '../features/time/Time'
import { Reports } from '../features/reports/Reports'
import { Activity, SyncPage, Trash } from '../features/activity/Activity'
import { Settings } from '../features/settings/Settings'
import { Notifications } from '../features/notifications/Notifications'
import { IssuesPage, Repositories } from '../features/code/Code'
import { Sandbox } from '../features/design/Sandbox'
import { releaseSnapshotWhenSettled } from './snapshot'
import { Button, IconButton } from '../ui'

const PAGES: Record<string, () => React.ReactElement> = {
  today: Today, inbox: Inbox, mine: MyWork, projects: Projects, roadmap: Roadmap, bugs: Bugs, notes: Notes,
  snippets: Snippets, time: Time, reports: Reports, notifications: Notifications, repos: Repositories, issues: IssuesPage, activity: Activity, sync: SyncPage, settings: Settings, trash: Trash, sandbox: Sandbox, design: Sandbox,
}

export function App() {
  const [error, setError] = useState<string | null>(null)
  const ready = useUi(s => !!s.workspaceId)

  useEffect(() => {
    bootstrap()
      .then(id => useUi.getState().setWorkspace(id))
      .catch(e => setError(e.message))
    installAgentApi({
      navigate: page => navigate(page.replace(/^#?\/?/, '')),
      pages: [...Object.keys(PAGES), 'projects/<id>/{tasks,board,bugs,milestones,docs,repo}', 'notes/<id>', 'snippets/<id>', '?task=<id> opens a task'],
    })
    // Another tab or an agent may switch workspace: follow the stored choice when it changes. (Reacting to every
    // database change instead raced with switching here: a write fired before the new id was stored, and the
    // stale id switched the page straight back.)
    const follow = async () => {
      const id = await getActiveWorkspaceId().catch(() => null)
      if (id && id !== useUi.getState().workspaceId) useUi.getState().setWorkspace(id)
    }
    const onStorage = (changes: Record<string, unknown>, area: string) => { if (area === 'local' && 'devflow_active_workspace' in changes) follow() }
    const hasStorage = typeof chrome !== 'undefined' && !!chrome.storage?.onChanged
    if (hasStorage) chrome.storage.onChanged.addListener(onStorage)
    // The current workspace may have been deleted elsewhere.
    const off = onChange(async () => {
      const ws = useUi.getState().workspaceId
      if (ws && !(await db.workspaces.get(ws))) follow()
    })
    return () => { off(); if (hasStorage) chrome.storage.onChanged.removeListener(onStorage) }
  }, [])

  // The pre-reload snapshot (if any) stays on top until the real page has filled in.
  useEffect(() => { if (ready) releaseSnapshotWhenSettled() }, [ready])

  if (error) return <div className="page"><p className="notice red">DevFlow could not open its database: {error}</p></div>
  // Starting up (opening the database): the same empty frame index.html paints, so nothing flashes.
  if (!ready) return <div className="boot" aria-hidden="true"><div className="boot-stage" /></div>
  return <Routed />
}

function Routed() {
  const route = useRoute()
  const section = route.path[0] ?? 'today'
  useEffect(() => {
    if (!route.path.length) navigate('today')
  }, [route.path.length])

  let page: React.ReactElement
  if (section === 'projects' && route.path[1]) page = <ProjectPage />
  else {
    const Page = PAGES[section] ?? Today
    page = <Page />
  }
  const taskId = route.params.get('task')
  const bugId = route.params.get('bug')
  const detail = taskId ? <TaskDetail key={taskId} id={taskId} /> : bugId ? <BugDetail key={bugId} id={bugId} /> : undefined

  useEffect(() => {
    const label = NAV.flatMap(g => g.items).find(i => i.path === section)?.label ?? section.charAt(0).toUpperCase() + section.slice(1)
    document.title = `${label} · DevFlow`
  }, [section])

  return (
    <>
      <Shell detail={detail}>{page}</Shell>
      <CommandPalette />
      <FormDialogHost />
      <Toasts />
    </>
  )
}

function Toasts() {
  const toasts = useUi(s => s.toasts)
  const dismiss = useUi(s => s.dismiss)
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map(t => (
        <div key={t.id} className={`toast ${t.tone ?? ''}`}>
          <span>{t.text}</span>
          {t.undo && t.undo.length > 0 && (
            <Button small variant="quiet" onClick={() => { dismiss(t.id); undoChanges(t.undo!, { workspaceId: useUi.getState().workspaceId ?? undefined }) }}>Undo</Button>
          )}
          <IconButton small label="Dismiss" onClick={() => dismiss(t.id)}><X size={12} /></IconButton>
        </div>
      ))}
    </div>
  )
}
