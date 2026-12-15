import React, { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { bootstrap } from '../core/bootstrap'
import { db } from '../database/db'
import { useLiveQuery } from 'dexie-react-hooks'
import { Shell } from './Shell'
import { navigate, useRoute } from './router'
import { useUi } from './state'
import { useAuth } from './format'
import { undo, useRecord } from './hooks'
import { CommandPalette } from './CommandPalette'
import { FormDialogHost } from './FormDialog'
import { releaseSnapshotWhenSettled } from './snapshot'
import { Button, IconButton } from '../ui'
import { SignIn } from '../features/onboarding/SignIn'
import { Home } from '../features/home/Home'
import { InboxPage } from '../features/inbox/Inbox'
import { Projects } from '../features/projects/Projects'
import { ProjectPage } from '../features/projects/ProjectPage'
import { NewProjectHost } from '../features/projects/NewProject'
import { Snippets } from '../features/snippets/Snippets'
import { ActivityPage, Trash } from '../features/activity/Activity'
import { Approvals } from '../features/approvals/Approvals'
import { AddPage } from '../features/capture/Add'
import { Settings } from '../features/settings/Settings'
import { TaskDetail } from '../features/tasks/TaskDetail'
import { MilestoneDetail } from '../features/roadmap/MilestoneDetail'
import { GitHubDetail } from '../features/github/GitHubDetail'

const Sandbox = React.lazy(() => import('../features/design/Sandbox').then(m => ({ default: m.Sandbox })))

const PAGES: Record<string, () => React.ReactElement> = {
  home: Home, inbox: InboxPage, projects: Projects, snippets: Snippets, activity: ActivityPage, trash: Trash,
  approvals: Approvals, add: AddPage, settings: Settings,
}

export function App() {
  const [error, setError] = useState<string | null>(null)
  const [opened, setOpened] = useState(false)
  const auth = useAuth()
  const route = useRoute()
  // Signed in but the first backup hasn't been set up yet: sign-in isn't finished.
  const backup = useLiveQuery(async () => (opened ? (await db.backup.get('backup')) ?? null : undefined), [opened])
  useEffect(() => { bootstrap().then(() => setOpened(true), e => setError(e.message)) }, [])
  const ready = opened && auth !== undefined && backup !== undefined
  // The pre-reload snapshot (if any) stays on top until the real page has filled in.
  useEffect(() => { if (ready) releaseSnapshotWhenSettled() }, [ready])

  if (error) return <div className="page"><p className="notice red">DevFlow could not open its database: {error}</p></div>
  // Starting up: the same empty frame index.html paints, so nothing flashes.
  if (!ready) return <div className="boot" aria-hidden="true"><div className="boot-stage" /></div>
  if (route.path[0] === 'design' || route.path[0] === 'sandbox') return <><React.Suspense fallback={null}><Shell><Sandbox /></Shell></React.Suspense><Toasts /></>
  if (!auth || !backup) return <><SignIn auth={auth} /><Toasts /></>
  return <Routed />
}

function Routed() {
  const route = useRoute()
  const section = route.path[0] ?? 'home'
  const projectId = section === 'projects' ? route.path[1] : undefined
  const project = useRecord('project', projectId)
  useEffect(() => { if (!route.path.length) navigate('home') }, [route.path.length])

  const Current = PAGES[section] ?? Home
  const page = projectId ? <ProjectPage key={projectId} id={projectId} /> : <Current />
  const p = route.params
  const detail = p.get('task') ? <TaskDetail key={p.get('task')} id={p.get('task')!} />
    : p.get('milestone') ? <MilestoneDetail key={p.get('milestone')} id={p.get('milestone')!} />
      : projectId && (p.get('issue') || p.get('pr')) ? <GitHubDetail key={`${p.get('issue')}-${p.get('pr')}`} projectId={projectId} kind={p.get('pr') ? 'pr' : 'issue'} number={Number(p.get('pr') ?? p.get('issue'))} />
        : undefined

  useEffect(() => {
    const label = project?.name ?? section.charAt(0).toUpperCase() + section.slice(1)
    document.title = `${label} · DevFlow`
  }, [section, project?.name])

  return (
    <>
      <Shell detail={detail}>{page}</Shell>
      <CommandPalette />
      <NewProjectHost />
      <FormDialogHost />
      <Toasts />
    </>
  )
}

export function Toasts() {
  const toasts = useUi(s => s.toasts)
  const dismiss = useUi(s => s.dismiss)
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map(t => (
        <div key={t.id} className={`toast ${t.tone ?? ''}`}>
          <span>{t.text}</span>
          {!!t.undo?.length && <Button small variant="quiet" onClick={() => { dismiss(t.id); undo(t.undo!) }}>Undo</Button>}
          <IconButton small label="Dismiss" onClick={() => dismiss(t.id)}><X size={12} /></IconButton>
        </div>
      ))}
    </div>
  )
}
