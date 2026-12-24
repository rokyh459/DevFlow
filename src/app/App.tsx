import React, { useEffect, useLayoutEffect, useState } from 'react'
import { bootstrap } from '../core/bootstrap'
import { db } from '../database/db'
import { accountChanged } from '../core/sync/engine'
import { useLiveQuery } from 'dexie-react-hooks'
import { Shell } from './Shell'
import { navigate, useRoute } from './router'
import { Shortcuts } from './shortcuts'
import { OpenLink, useLinkClicks } from './links'
import { projectKeys } from '../core/model/links'
import { NAV, navPath } from './nav'
import '../features/routine/BlockForm'
import '../features/routine/Templates'
import '../features/routine/forms' // its windows are opened again after a reload
import { bringInOthers, fill } from '../core/sync/bring'
import { Corner } from './Corner'
import { useUi } from './state'
import { useAuth } from './format'
import { useRecord } from './hooks'
import { releaseSnapshotWhenSettled, useHoldSnapshot } from './snapshot'
import { useNotificationToasts } from '../features/notifications/Notifications'
import { openWorkspace } from './workspace'
import { inPopup, inTab, onPhone } from './surface'
import { onThePhone, OnTheComputer } from './Phone'
import { Button } from '../ui'
import logo from '../image/logo-48.png'

/** Loaded when first needed, so the popup and the tab start with only what the first page needs: the popup opens fresh every time. */
const Home = React.lazy(() => import('../features/home/Home').then(m => ({ default: m.Home })))
const InboxPage = React.lazy(() => import('../features/inbox/Inbox').then(m => ({ default: m.InboxPage })))
const Projects = React.lazy(() => import('../features/projects/Projects').then(m => ({ default: m.Projects })))
const NotificationsPage = React.lazy(() => import('../features/notifications/Notifications').then(m => ({ default: m.NotificationsPage })))
const SignIn = React.lazy(() => import('../features/onboarding/SignIn').then(m => ({ default: m.SignIn })))
const AccountChanged = React.lazy(() => import('../features/onboarding/AccountChanged').then(m => ({ default: m.AccountChanged })))
const DetailWindows = React.lazy(() => import('./DetailWindows').then(m => ({ default: m.DetailWindows })))
const ProjectPage = React.lazy(() => import('../features/projects/ProjectPage').then(m => ({ default: m.ProjectPage })))
const ProjectReading = React.lazy(() => import('../features/projects/Reading').then(m => ({ default: m.ProjectReading })))
const ProjectsReading = React.lazy(() => import('../features/projects/Reading').then(m => ({ default: m.ProjectsReading })))
const UnsortedReading = React.lazy(() => import('../features/projects/Reading').then(m => ({ default: m.UnsortedReading })))
const Snippets = React.lazy(() => import('../features/snippets/Snippets').then(m => ({ default: m.Snippets })))
const Skills = React.lazy(() => import('../features/skills/Skills').then(m => ({ default: m.Skills })))
const RoutinePages = React.lazy(() => import('../features/routine/Pages').then(m => ({ default: m.RoutinePages })))
const Databases = React.lazy(() => import('../features/databases/Databases').then(m => ({ default: m.Databases })))
const Caches = React.lazy(() => import('../features/databases/Databases').then(m => ({ default: m.Caches })))
const ObjectStorage = React.lazy(() => import('../features/databases/Databases').then(m => ({ default: m.ObjectStorage })))
const ActivityPage = React.lazy(() => import('../features/activity/Activity').then(m => ({ default: m.ActivityPage })))
const Trash = React.lazy(() => import('../features/activity/Activity').then(m => ({ default: m.Trash })))
const Approvals = React.lazy(() => import('../features/approvals/Approvals').then(m => ({ default: m.Approvals })))
const AddPage = React.lazy(() => import('../features/capture/Add').then(m => ({ default: m.AddPage })))
const Settings = React.lazy(() => import('../features/settings/Settings').then(m => ({ default: m.Settings })))
const ApiPage = React.lazy(() => import('../features/api/ApiClient').then(m => ({ default: m.ApiPage })))
const BugPage = React.lazy(() => import('../features/bug/Bug').then(m => ({ default: m.BugPage })))
const Google = React.lazy(() => import('../features/google/Google').then(m => ({ default: m.Google })))
const AccountPage = React.lazy(() => import('../features/account/AccountPage').then(m => ({ default: m.AccountPage })))

const Sandbox = React.lazy(() => import('../features/design/Sandbox').then(m => ({ default: m.Sandbox })))

const PAGES: Record<string, React.ComponentType> = {
  home: Home, inbox: InboxPage, projects: Projects, snippets: Snippets, skills: Skills, routine: RoutinePages, databases: Databases, caches: Caches, storage: ObjectStorage, api: ApiPage, bug: BugPage, activity: ActivityPage, trash: Trash,
  approvals: Approvals, notifications: NotificationsPage, add: AddPage, settings: Settings, google: Google, github: AccountPage, open: OpenLink,
}

export function App() {
  const [error, setError] = useState<string | null>(null)
  const [opened, setOpened] = useState(false)
  const auth = useAuth()
  const route = useRoute()
  // Signed in but the first backup hasn't been set up yet: sign-in isn't finished.
  const backup = useLiveQuery(async () => (opened ? (await db.backup.get('backup')) ?? null : undefined), [opened])
  useNotificationToasts()
  useLinkClicks()
  // Which keys in a text are tasks (“REL-7”).
  const keys = useLiveQuery(async () => (opened ? (await db.projects.toArray()).filter(p => !p.deletedAt).map(p => p.key) : undefined), [opened])
  useEffect(() => { if (keys) projectKeys.set(keys) }, [keys])
  useEffect(() => { bootstrap().then(() => setOpened(true), e => setError(e.message)) }, [])
  const ready = opened && auth !== undefined && backup !== undefined
  // The pre-reload snapshot (if any) stays on top until the real page has filled in.
  useEffect(() => { if (ready) releaseSnapshotWhenSettled() }, [ready])

  if (error) return <div className="page"><p className="notice red">DevFlow could not open its database: {error}</p></div>
  // Starting up: the same empty frame index.html paints, so nothing flashes.
  if (!ready) return <div className="boot" aria-hidden="true"><div className="boot-stage" /></div>
  if (route.path[0] === 'design' || route.path[0] === 'sandbox') return <><React.Suspense fallback={null}><Shell><Sandbox /></Shell></React.Suspense><Corner /></>
  // Signing in opens GitHub's window, and the popup closes when it loses the focus: that happens in a tab.
  if ((!auth || !backup) && inPopup()) return <PopupSignIn />
  if (!auth || !backup) return <><SigningIn /><React.Suspense fallback={<HoldSnapshot />}><SignIn auth={auth} /></React.Suspense><Corner /></>
  if (accountChanged(backup, auth.login) && !inPopup()) return <><SigningIn /><React.Suspense fallback={<HoldSnapshot />}><AccountChanged auth={auth} backup={backup} /></React.Suspense><Corner /></>
  return <><SignedIn /><BringIn key={auth.login} /><Routed /><Shortcuts on /></>
}

/** Sign-in is showing: kept for theme-init.js, so a reload starts from the plain page and not from the sidebar's frame. */
function SigningIn() {
  useLayoutEffect(() => { document.documentElement.dataset.signin = ''; try { localStorage.setItem('devflow-signin', '1') } catch { /* full */ } }, [])
  return null
}
function SignedIn() {
  useLayoutEffect(() => { delete document.documentElement.dataset.signin; try { localStorage.removeItem('devflow-signin') } catch { /* full */ } }, [])
  return null
}
const listed = new Intl.ListFormat('en')
/** After a sign-in: the account's workspaces that aren't on this computer come in too. */
function BringIn() {
  useEffect(() => {
    if (inPopup()) return
    void bringInOthers().then(async added => {
      if (!added.length) return
      const { toast } = useUi.getState()
      toast({ text: `Also brought in ${listed.format(added.map(w => w.name))}, backed up on this account.`, ...(added.length === 1 ? { action: { label: 'Open', run: () => void openWorkspace(added[0].id) } } : {}) })
      const problem = await fill(added)
      if (problem) toast({ text: problem, tone: 'error' })
    }).catch(e => console.warn('[DevFlow] workspaces:', (e as Error).message)) // looked for again at the next start
  }, [])
  return null
}
/** A page's code is still loading: the pre-reload picture stays until it's in. */
function HoldSnapshot() { useHoldSnapshot(true); return null }

function Routed() {
  const route = useRoute()
  const section = route.path[0] ?? 'home'
  const projectId = section === 'projects' ? route.path[1] : undefined
  const project = useRecord('project', projectId)
  useEffect(() => { if (!route.path.length) navigate('home') }, [route.path.length])
  const later = useIdle()

  const Current = PAGES[section] ?? Home
  const page = onPhone() && !onThePhone(route.path) ? <OnTheComputer /> : <React.Suspense fallback={<HoldSnapshot />}>{onPhone() && PHONE_PAGES[section] ? <PhonePage section={section} projectId={projectId} /> : projectId ? <ProjectPage key={projectId} id={projectId} /> : <Current />}</React.Suspense>
  useEffect(() => {
    const label = project?.name ?? NAV.find(n => n.path === navPath(route.path))?.label ?? section.charAt(0).toUpperCase() + section.slice(1)
    document.title = `${label} · DevFlow`
  }, [section, route.path[1], project?.name])

  return (
    <>
      <Shell>{page}</Shell>
      {/* After the page has shown, unless the address opens a window right away. */}
      {(later || route.params.size > 0) && <React.Suspense fallback={null}><DetailWindows /></React.Suspense>}
      <Corner />
    </>
  )
}

const PHONE_PAGES: Record<string, React.ComponentType> = { projects: ProjectsReading, inbox: UnsortedReading }
function PhonePage({ section, projectId }: { section: string; projectId?: string }) {
  const List = PHONE_PAGES[section]
  return projectId ? <ProjectReading key={projectId} id={projectId} /> : <List />
}

function PopupSignIn() {
  return (
    <div className="boot"><main className="boot-stage p-center">
      <img src={logo} alt="" width={48} height={48} />
      <h1>Sign in to start</h1>
      <p className="muted">DevFlow keeps your projects in a private GitHub repo of yours. Signing in opens in a tab.</p>
      <Button variant="primary" onClick={() => inTab()}>Open DevFlow</Button>
    </main></div>
  )
}

/** True once the browser has a quiet moment after the first page is on screen. */
function useIdle() {
  const [idle, setIdle] = useState(false)
  useEffect(() => {
    const id = requestIdleCallback(() => setIdle(true), { timeout: 1500 })
    return () => cancelIdleCallback(id)
  }, [])
  return idle
}
