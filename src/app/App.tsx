import React, { useEffect, useState } from 'react'
import { bootstrap } from '../core/bootstrap'
import { db } from '../database/db'
import { useLiveQuery } from 'dexie-react-hooks'
import { Shell } from './Shell'
import { navigate, useRoute } from './router'
import { NAV } from './nav'
import { Corner } from './Corner'
import { useAuth } from './format'
import { useRecord } from './hooks'
import { CommandPalette } from './CommandPalette'
import { DetailWindows } from './DetailWindows'
import { QuestionHost } from './FormDialog'
import { releaseSnapshotWhenSettled } from './snapshot'
import { SignIn } from '../features/onboarding/SignIn'
import { Home } from '../features/home/Home'
import { InboxPage } from '../features/inbox/Inbox'
import { Projects } from '../features/projects/Projects'
import { ProjectPage } from '../features/projects/ProjectPage'
import { Snippets } from '../features/snippets/Snippets'
import { ActivityPage, Trash } from '../features/activity/Activity'
import { Approvals } from '../features/approvals/Approvals'
import { AddPage } from '../features/capture/Add'
import { Settings } from '../features/settings/Settings'
import { Google } from '../features/google/Google'
import { AccountPage } from '../features/account/AccountPage'

const Sandbox = React.lazy(() => import('../features/design/Sandbox').then(m => ({ default: m.Sandbox })))

const PAGES: Record<string, () => React.ReactElement | null> = {
  home: Home, inbox: InboxPage, projects: Projects, snippets: Snippets, activity: ActivityPage, trash: Trash,
  approvals: Approvals, add: AddPage, settings: Settings, google: Google, github: AccountPage,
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
  if (route.path[0] === 'design' || route.path[0] === 'sandbox') return <><React.Suspense fallback={null}><Shell><Sandbox /></Shell></React.Suspense><QuestionHost /><Corner /></>
  if (!auth || !backup) return <><SignIn auth={auth} /><Corner /></>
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
  useEffect(() => {
    const label = project?.name ?? NAV.find(n => n.path === (route.path[1] && (section === 'google' || section === 'inbox') ? `${section}/${route.path[1]}` : section))?.label ?? section.charAt(0).toUpperCase() + section.slice(1)
    document.title = `${label} · DevFlow`
  }, [section, route.path[1], project?.name])

  return (
    <>
      <Shell>{page}</Shell>
      <DetailWindows />
      <CommandPalette />
      <QuestionHost />
      <Corner />
    </>
  )
}
