import React, { useEffect, useLayoutEffect, useState } from 'react'
import { bootstrap } from '@devflow/backend/bootstrap'
import { liveOf } from '@devflow/core/records'
import { backend } from '@devflow/backend'
import { screens } from '../backend'
import { useLiveQuery } from 'dexie-react-hooks'
import { Shell } from './Shell'
import { navigate, useRoute } from '@devflow/kit/routing/router'
import { Shortcuts } from '@devflow/kit/shortcuts/shortcuts'
import { OpenLink, useLinkClicks } from './links'
import { projectKeys } from '@devflow/core/model/links'
import { NAV, navPath } from '@devflow/kit/routing/nav'
import { loadFlags, shows } from '@devflow/core/modules/flags'
import { TurnedOff } from '@devflow/kit/layout/TurnedOff'
import { every, moduleOnePage, modulePages, modulePhonePages } from '@devflow/kit/registry/registry'
import { ready as inPlace, withSlot } from '@devflow/kit/registry/slots'
import { Corner } from './Corner'
import { Crash } from './Crash'
import { useUi } from '@devflow/kit/data/state'
import { useAccount } from '@devflow/kit/data/format'
import { useRecord } from '@devflow/kit/data/hooks'
import { releaseSnapshotWhenSettled, useHoldSnapshot } from '@devflow/kit/routing/snapshot'
import { useNotificationToasts } from '../pages/notifications/Notifications'
import { openWorkspace } from '@devflow/kit/workspace/workspace'
import { inPopup, inTab, onPhone } from '@devflow/kit/routing/surface'
import { onThePhone, OnTheComputer } from './Phone'
import { Button } from '@devflow/ui'
import logo from '@devflow/ui/logo/logo-48.png'

/** Loaded when first needed, so the popup and the tab start with only what the first page needs: the popup opens fresh every time. */
const Home = React.lazy(withSlot(() => import('../pages/home/Home').then(m => ({ default: m.Home })), 'home', 'homeSide', 'homeMore', 'homeWide'))
const InboxPage = React.lazy(() => import('../pages/inbox/Inbox').then(m => ({ default: m.InboxPage })))
const NotificationsPage = React.lazy(() => import('../pages/notifications/Notifications').then(m => ({ default: m.NotificationsPage })))
/** Signing in, or a question first: the backend's own pages. */
const ENTRY = { signin: React.lazy(() => screens.entry.signin().then(C => ({ default: C }))), changed: React.lazy(() => screens.entry.changed().then(C => ({ default: C }))) }
const DetailWindows = React.lazy(async () => (await Promise.all([withSlot(() => import('./DetailWindows').then(m => ({ default: m.DetailWindows })), 'taskFacts')(), inPlace(every('details').filter(d => d.ahead))]))[0])
const ActivityPage = React.lazy(() => import('../pages/activity/Activity').then(m => ({ default: m.ActivityPage })))
const Trash = React.lazy(() => import('../pages/trash/Trash').then(m => ({ default: m.Trash })))
const Approvals = React.lazy(() => import('../pages/approvals/Approvals').then(m => ({ default: m.Approvals })))
const Settings = React.lazy(() => import('../pages/settings/Settings').then(m => ({ default: m.Settings })))

const Sandbox = React.lazy(() => import('../pages/design/Sandbox').then(m => ({ default: m.Sandbox })))

const PAGES: Record<string, React.ComponentType> = {
  home: Home, inbox: InboxPage, activity: ActivityPage, trash: Trash,
  approvals: Approvals, notifications: NotificationsPage, settings: Settings, open: OpenLink,
}

type OnePage = React.ComponentType<{ id: string }>
let given: { pages: Partial<Record<string, React.ComponentType>>; one: Partial<Record<string, OnePage>>; phone: Partial<Record<string, OnePage>> } | undefined
/** The pages of modules: of a section, of one thing in it, and what the phone shows instead. Made with the first page, when the modules have registered (mount.tsx). */
const ofModules = () => given ??= {
  pages: Object.fromEntries(Object.entries(modulePages).map(([path, load]) => [path, React.lazy(() => load().then(C => ({ default: C })))])),
  one: Object.fromEntries(Object.entries(moduleOnePage).map(([path, { load, slots = [] }]) => [path, React.lazy(withSlot(() => load().then(C => ({ default: C })), ...slots))])),
  phone: Object.fromEntries(Object.entries(modulePhonePages).map(([path, load]) => [path, React.lazy(() => load().then(C => ({ default: C })))])),
}

export function App() {
  const [error, setError] = useState<string | null>(null)
  const [opened, setOpened] = useState(false)
  const account = useAccount()
  const route = useRoute()
  const way = useLiveQuery(async () => (opened && account !== undefined ? { login: account?.login, entry: await backend.entry(account) } : undefined), [opened, account])
  // Just after another sign-in the answer is still the one for before: sign-in stays up then, and nothing opens on it.
  const entry = account === null ? 'signin' : way?.login === account?.login || way?.entry === 'signin' ? way?.entry : undefined
  // Read again whenever they change, here or elsewhere: everything under this draws itself again with them.
  const flags = useLiveQuery(async () => (opened ? loadFlags() : undefined), [opened])
  useNotificationToasts()
  useLinkClicks()
  // Which keys in a text are tasks (“REL-7”).
  const keys = useLiveQuery(async () => (opened ? (await liveOf('project')).map(p => p.key) : undefined), [opened])
  useEffect(() => { if (keys) projectKeys.set(keys) }, [keys])
  useEffect(() => { bootstrap().then(() => setOpened(true), e => setError(e.message)) }, [])
  const ready = opened && account !== undefined && entry !== undefined && flags !== undefined
  // The pre-reload snapshot (if any) stays on top until the real page has filled in.
  useEffect(() => { if (ready) releaseSnapshotWhenSettled() }, [ready])

  if (error) return <div className="page"><p className="notice red">DevFlow could not open its database: {error}</p></div>
  // Starting up: the same empty frame index.html paints, so nothing flashes.
  if (!ready) return <div className="boot" aria-hidden="true"><div className="boot-stage" /></div>
  if (route.path[0] === 'design' || route.path[0] === 'sandbox') return <><React.Suspense fallback={null}><Shell><Sandbox /></Shell></React.Suspense><Corner /></>
  // Signing in opens GitHub's window, and the popup closes when it loses the focus: that happens in a tab.
  if (entry === 'signin' && inPopup()) return <PopupSignIn />
  if (entry === 'signin' || (entry === 'changed' && !inPopup())) { const Entry = ENTRY[entry]; return <><SigningIn /><React.Suspense fallback={<HoldSnapshot />}><Entry /></React.Suspense><Corner /></> }
  return <><SignedIn /><BringIn key={account!.login} /><Routed /><Shortcuts on /></>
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
    void screens.otherWorkspaces().then(async ({ added, fill }) => {
      if (!added.length) return
      const { toast } = useUi.getState()
      toast({ text: `Also brought in ${listed.format(added.map(w => w.name))}, backed up on this account.`, ...(added.length === 1 ? { action: { label: 'Open', run: () => void openWorkspace(added[0].id) } } : {}) })
      const problem = await fill()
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

  const { pages, one, phone } = ofModules()
  const Current = pages[section] ?? PAGES[section] ?? Home, One = one[section], Phone = onPhone() ? phone[route.path[1] ? `${section}/*` : section] ?? phone[section] : undefined
  const at = route.path.join('/')
  const page = !shows('pages', at) ? <TurnedOff page={at} /> : onPhone() && !onThePhone(route.path) ? <OnTheComputer /> : <React.Suspense fallback={<HoldSnapshot />}>{Phone ? <Phone key={route.path[1]} id={route.path[1] ?? ''} /> : One && route.path[1] ? <One key={route.path[1]} id={route.path[1]} /> : <Current />}</React.Suspense>
  useEffect(() => {
    const label = project?.name ?? NAV.find(n => n.path === navPath(route.path))?.label ?? section.charAt(0).toUpperCase() + section.slice(1)
    document.title = `${label} · DevFlow`
  }, [section, route.path[1], project?.name])

  return (
    <>
      <Shell>{page}</Shell>
      {/* After the page has shown, unless the address opens a window right away. */}
      {(later || route.params.size > 0) && <Crash place={location.hash} aside={{ asked: route.params.size > 0 }}><React.Suspense fallback={null}><DetailWindows /></React.Suspense></Crash>}
      <Corner />
    </>
  )
}

function PopupSignIn() {
  return (
    <div className="boot"><main className="boot-stage p-center">
      <img src={logo} alt="" width={48} height={48} />
      <h1>Sign in to start</h1>
      <p className="muted">{screens.about}</p>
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
