import React, { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Bell, ChevronLeft, ChevronRight, FlaskConical, Menu as MenuIcon, Pencil, RefreshCw, RotateCw, Search, ShieldCheck, Timer, type LucideIcon } from 'lucide-react'
import type { GlassScrollAreaHandle } from 'glass-scroll'
import { db } from '../database/db'
import { backupState, type BackupState } from '../core/sync/backup'
import { restart, useUpdate } from './update'
import { clockTo, inTime, syncNow } from './syncNow'
import { PanelIcon, Avatar, Button, ButtonLink, IconButton, Kbd, ScrollArea, Tooltip } from '../ui'
import { ago, plural, useAuth, useNow } from './format'
import { projectHref, useApprovals, useMedia, useProjects, useRecords } from './hooks'
import { APPROVALS, NAV, SETTINGS, type NavItem, navPath } from './nav'
import { goBack, href, navigate, useBack, useRoute } from './router'
import { Crash } from './Crash'
import { SIDEBAR_MAX, SIDEBAR_MIN, SIDEBAR_SNAP, useNavLayout, useSidebar } from './sidebar'
import { SidebarNav, editSidebar, type NavEntries } from './SidebarNav'
import { openSearch } from '../features/search/open'
import { useKeys } from './shortcuts'
import { useUi } from './state'
import { useGoogle } from './google'
import { ProjectMark } from './options'
import { inPopup, onPhone } from './surface'
import { PhoneLead, PhoneSettings, PhoneTabs } from './Phone'
import { PopupHead, usePopupScroll } from './PopupFrame'
import { shared } from '../database/shared'
import { WorkspaceSwitcher } from './WorkspaceSwitcher'

/** A project's mark: its key on its colour. */
export { ProjectMark }

export function Shell({ children }: { children: ReactNode }) {
  const asked = useUi(s => s.navOpen)
  const setNav = useUi(s => s.setNav)
  // The popup opens fresh every time, so its sidebar (behind the menu button) is built once the popup is quiet, not
  // before the page shows. Asked for sooner, it is built closed and opens a frame later: built already open, it would
  // be there at once instead of sliding in.
  const [built, setBuilt] = useState(!inPopup() && !onPhone())
  const [navOpen, setOpen] = useState(asked)
  useEffect(() => {
    if (built || onPhone()) return
    const id = requestIdleCallback(() => setBuilt(true), { timeout: 2000 })
    return () => cancelIdleCallback(id)
  }, [built])
  useEffect(() => {
    if (!asked) return setOpen(false)
    if (built) return setOpen(true)
    setBuilt(true)
    let b = 0
    const a = requestAnimationFrame(() => { b = requestAnimationFrame(() => setOpen(true)) })
    return () => { cancelAnimationFrame(a); cancelAnimationFrame(b) }
  }, [asked])
  const route = useRoute()
  // Settings is one page: it scrolls to its sections itself.
  const key = route.path[0] === 'settings' ? 'settings' : route.path.join('/')
  useEffect(() => setNav(false), [route.path.join('/')])
  const main = useRef<GlassScrollAreaHandle>(null)
  // The page the app opened on doesn't animate in (a reload shows it in place); later pages do.
  // A project's tabs are one page: its header stays and only what's under it changes (ProjectPage).
  // Docs are one page too: switching docs keeps the docs list still and only the doc fades in (DocPage).
  const page = route.path[0] === 'projects' && (!route.path[3] || route.path[2] === 'data') ? route.path.slice(0, 2).join('/')
    : route.path[0] === 'settings' ? 'settings'
    : route.path[0] === 'google' ? route.path.slice(0, 2).join('/') // a service is one page: a folder or a mail opens inside it
    : route.path[0] === 'projects' && route.path[2] === 'docs' && route.path[3] && !route.path[4] ? `${route.path.slice(0, 3).join('/')}/doc`
    : route.path[0] === 'inbox' && route.path[1] === 'docs' && route.path[2] ? 'inbox/docs/doc'
      : key
  const firstPage = useRef(page)
  // A new page starts at its top; the popup's first page is where it was left (usePopupScroll).
  const firstKey = useRef(key)
  useEffect(() => {
    if (inPopup() && key === firstKey.current) return
    firstKey.current = ''
    main.current?.scrollTo({ top: 0 })
  }, [key])

  // Where the pinned header ends, for the fade of what slides under it (shell.css). It only moves over the first few
  // pixels of a scroll, so it is hardly ever written.
  useEffect(() => {
    const el = document.getElementById('main')
    if (!el) return
    let frame = 0, last = -1
    const measure = () => {
      frame = 0
      const head = el.querySelector('.page-top')
      const at = head ? Math.max(0, Math.round(head.getBoundingClientRect().bottom - el.getBoundingClientRect().top)) : 0
      if (at !== last) { last = at; for (const x of [el.parentElement!, ...el.querySelectorAll<HTMLElement>('[data-under-head]')]) x.style.setProperty('--head', `${at}px`) }
    }
    const soon = () => { if (!frame) frame = requestAnimationFrame(measure) }
    measure()
    el.addEventListener('scroll', soon, { passive: true })
    const size = new ResizeObserver(soon)
    size.observe(el)
    return () => { cancelAnimationFrame(frame); el.removeEventListener('scroll', soon); size.disconnect() }
  }, [])

  return (
    <div className={['shell', navOpen && 'nav-open'].filter(Boolean).join(' ')}>
      {built && <Sidebar />}
      {inPopup() && <PopupHead />}
      <div className="stage">
        <ScrollArea ref={main} as="main" className="main" innerClassName="main-inner" id="main" focusable={false}>
          <UpdateBanner />
          {route.path[0] !== 'approvals' && <ApprovalBanner />}
          <div className={page === firstPage.current ? undefined : 'page-enter'} key={page}><Crash place={page}>{children}</Crash></div>
        </ScrollArea>
      </div>
      {onPhone() ? <PhoneTabs /> : <div className="scrim" onClick={() => setNav(false)} />}
    </div>
  )
}

/** The background still runs the version from before an update: backups and agents wait for a restart. */
function UpdateBanner() {
  const update = useUpdate()
  const [busy, setBusy] = useState(false)
  if (!update) return null
  return (
    <div className="approval-banner" role="status">
      <span className="approval-banner-icon"><RotateCw size={16} /></span>
      <p><strong>Restart DevFlow to finish updating to {update.to}</strong>
        <span className="approval-banner-what">Until then, backups and agents still run on {update.from}</span></p>
      <Button size="s" variant="primary" loading={busy} onClick={() => { setBusy(true); void restart() }}>Restart</Button>
    </div>
  )
}

/** On every page, so a waiting agent isn't missed. Deciding happens on the approvals page, where the change is shown. */
function ApprovalBanner() {
  const waiting = useApprovals()
  const now = useNow(30_000)
  if (!waiting.length) return null
  const [first] = waiting
  // The soonest to expire: once it does, the agent's change is dropped.
  const minutes = Math.max(0, Math.ceil((Math.min(...waiting.map(w => Date.parse(w.expiresAt))) - now) / 60_000))
  return (
    <div className="approval-banner" role="status">
      <span className="approval-banner-icon"><ShieldCheck size={16} /></span>
      <p><strong>{waiting.length === 1 ? `${first.agent} wants to change ${first.repo}` : `${waiting.length} requests are waiting for you`}</strong>
        <span className="approval-banner-what">{waiting.length === 1 ? (first.items.length === 1 ? first.items[0].title : plural(first.items.length, 'change')) : waiting.map(w => w.repo).filter((r, i, a) => a.indexOf(r) === i).join(', ')}</span></p>
      <span className="approval-banner-time hide-narrow">{minutes < 1 ? 'Expires now' : `${minutes} min left`}</span>
      <ButtonLink size="s" variant="primary" href={href('approvals', waiting.length === 1 ? { id: first.id } : undefined)}>Review</ButtonLink>
    </div>
  )
}


function Sidebar() {
  const route = useRoute()
  const collapsed = useSidebar(s => s.collapsed)
  const open = useRecords('task', t => !t.parentId && t.status !== 'Done' && t.status !== 'Cancelled')?.length ?? 0
  const editing = useNavLayout(s => s.editing)
  const loaded = useProjects()
  const projects = loaded?.filter(p => p.status !== 'Done') ?? []
  const waiting = useApprovals().length
  const auth = useAuth()
  const section = route.path[0] ?? 'home'
  const google = useGoogle()
  const searchKeys = useKeys('search')
  const openId = section === 'projects' ? route.path[1] : undefined
  // The rail is only for wide screens; in the drawer the sidebar always shows labels.
  const drawer = useMedia('(max-width: 56rem)')
  const rail = collapsed && !drawer
  const setProjects = useNavLayout(s => s.setProjects)
  const paths = loaded && projects.map(p => projectHref(p)).join()
  const pins = projects.filter(p => p.pinned).map(p => projectHref(p)).join()
  useLayoutEffect(() => { if (paths !== undefined) setProjects(paths ? paths.split(',') : [], pins ? pins.split(',') : []) }, [paths, pins])
  const entry = (i: NavItem, count = 0, attention = false) => ({ label: i.label, icon: <i.icon size={18} strokeWidth={1.8} />, count, attention })
  const entries: NavEntries = {
    ...Object.fromEntries(NAV.filter(i => !i.path.startsWith('google/') || google?.services.some(s => i.path === `google/${s}`)).map(i => [i.path, entry(i, i.path === 'inbox' ? open : 0)])),
    [APPROVALS.path]: entry(APPROVALS, waiting, waiting > 0),
    ...Object.fromEntries(projects.map(p => [projectHref(p), { label: p.name, icon: <ProjectMark project={p} />, project: p }])),
  }

  return (
    <aside className="sidebar" aria-label="Sidebar" data-rail={rail || undefined}>
      <div className="sidebar-head">
        <WorkspaceSwitcher rail={rail} />
        {!rail && <NotificationBell />}
        {!rail && !editing && <IconButton small className="edit-nav-btn" label="Edit sidebar" tooltipSide="bottom" onClick={() => editSidebar()}><Pencil size={15} /></IconButton>}
        <CollapseButton rail={rail} />
      </div>

      <Tooltip content="Search or run a command" side="right" shortcut={searchKeys} labelOnly disabled={!rail}>
        <button type="button" className="search-trigger" onClick={openSearch} aria-label="Search and run commands">
          <Search size={16} /><span className="nav-text">Search or run…</span>{searchKeys && <Kbd>{searchKeys}</Kbd>}
        </button>
      </Tooltip>

      <ScrollArea className="nav-scroll" focusable={false}>
        <SidebarNav rail={rail} current={openId ? projectHref(openId) : navPath(route.path)} entries={entries} noProjects={!!loaded && !projects.length} />
      </ScrollArea>

      <div className="sidebar-foot">
        {rail && <NotificationBell rail size={18} />}
        {/* In development only: where UI candidates are compared. */}
        {import.meta.env.DEV && (
          <Tooltip content="Sandbox" side="right" labelOnly disabled={!rail}>
            <a className="nav-link" href={href('sandbox')} aria-current={section === 'sandbox' || section === 'design' ? 'page' : undefined}>
              <span className="nav-icon"><FlaskConical size={18} strokeWidth={1.8} /></span><span className="nav-text">Sandbox</span>
            </a>
          </Tooltip>
        )}
        <BackupPill rail={rail} />
        <Tooltip content={`${SETTINGS.label} · @${auth?.login ?? ''}`} side="right" labelOnly disabled={!rail}>
          <a className="profile" href={href('settings')} aria-current={section === 'settings' ? 'page' : undefined} aria-label={`Settings, signed in as ${auth?.login ?? ''}`}>
            <Avatar login={auth?.login ?? null} url={auth?.avatarUrl} size="l" />
            <span className="who nav-text"><strong>{auth?.name || auth?.login}</strong><span>Settings</span></span>
            <SETTINGS.icon size={16} className="nav-text profile-gear" />
          </a>
        </Tooltip>
      </div>
      <ResizeHandle />
    </aside>
  )
}

/** The way to Notifications, with the unread count on it: in the sidebar, and in the popup's header (`size` 14 there). */
export function NotificationBell({ rail, size = 15, onOpen }: { rail?: boolean; size?: number; onOpen?: () => void }) {
  const unread = useLiveQuery(() => shared.notifications.where('read').equals(0).filter(n => !n.hidden).count(), []) ?? 0
  const here = useRoute().path[0] === 'notifications'
  const label = unread ? `Notifications, ${unread} unread` : 'Notifications'
  return (
    <IconButton small className="bell-btn" label={label} tooltipSide={rail ? 'right' : 'bottom'} data-current={here || undefined} onClick={() => { onOpen?.(); navigate('notifications') }}>
      <Bell size={size} />{unread > 0 && <span className="bell-count" aria-hidden="true">{unread > 99 ? '99+' : unread}</span>}
    </IconButton>
  )
}

function CollapseButton({ rail }: { rail: boolean }) {
  return (
    <Tooltip content={rail ? 'Expand sidebar' : 'Collapse sidebar'} side="right" shortcut={useKeys('sidebar')} labelOnly>
      <IconButton small className="collapse-btn" label={rail ? 'Expand sidebar' : 'Collapse sidebar'} tooltip={false}
        aria-expanded={!rail} onClick={() => useSidebar.getState().toggle()}>
        <PanelIcon open={!rail} size={rail ? 18 : undefined} />
      </IconButton>
    </Tooltip>
  )
}

export type BackupLook = { state: 'ok' | 'syncing' | 'attention' | 'error'; text: string; detail: string }
/** The backup's state in words, for the sidebar, the popup and Settings. */
export function useBackup(): BackupLook & BackupState {
  const config = useLiveQuery(() => db.backup.get('backup'), [])
  const conflicts = useLiveQuery(() => db.conflicts.count(), []) ?? 0
  const [sync, setSync] = useState<BackupState>({ running: false, waiting: false, nextAt: null })
  const { running, waiting, nextAt } = sync
  useNow(30_000)
  useEffect(() => {
    const poll = () => backupState().then(s => setSync(old => (old.running === s.running && old.waiting === s.waiting && old.nextAt === s.nextAt ? old : s)))
    poll()
    const t = setInterval(poll, 2000)
    return () => clearInterval(t)
  }, [config?.lastSyncAt])
  const detail = config ? `${config.owner}/${config.repo} · ${waiting ? `changes waiting${nextAt === null ? '' : `, next sync ${inTime(nextAt)}`}` : 'nothing waiting'}` : 'The backup repo isn’t set up yet'
  const look = (state: BackupLook['state'], text: string) => ({ state, text, detail, ...sync })
  if (!config) return look('attention', 'Not backed up')
  if (running) return look('syncing', 'Backing up…')
  if (config.paused) return look('error', 'Backup paused')
  if (config.lastError) return look('error', 'Backup failed')
  if (conflicts) return look('attention', `${plural(conflicts, 'conflict')} to settle`)
  return config.lastSyncAt ? look('ok', `Backed up ${ago(config.lastSyncAt)}`) : look('syncing', 'Waiting for first backup')
}

/** Counts down to the next sync. On its own, so only this is drawn again every second. */
function SyncTimer({ at, waiting }: { at: number; waiting: boolean }) {
  const now = useNow(1000)
  const what = waiting ? `Your changes are sent ${inTime(at, now)}` : `Next sync ${inTime(at, now)}. Nothing of yours is waiting`
  return <Tooltip content={what} side="top"><span className="sync-timer" data-waiting={waiting || undefined}><Timer size={12} aria-hidden="true" />{clockTo(at, now)}</span></Tooltip>
}

function BackupPill({ rail }: { rail: boolean }) {
  const { state, text, detail, running, waiting, nextAt } = useBackup()
  const [busy, setBusy] = useState(false)
  const sync = async () => { setBusy(true); try { await syncNow() } finally { setBusy(false) } }
  return (
    <div className="sync-pill" data-state={state}>
      <Tooltip content={rail ? `${text} · ${detail}` : detail} side={rail ? 'right' : 'top'}>
        <a href={href('settings/backup')} aria-label={rail ? text : undefined}><span className="dot" /><span className="nav-text">{text}</span></a>
      </Tooltip>
      {!rail && !running && nextAt !== null && <SyncTimer at={nextAt} waiting={waiting} />}
      {!rail && <IconButton small label="Sync now" tooltipSide="top" disabled={busy || running} onClick={sync}><RefreshCw size={13} className={busy || running ? 'spin' : ''} /></IconButton>}
    </div>
  )
}

/**
 * Drag to resize; drag past the snap point to collapse into the rail (and out again). Double-click toggles.
 * Keyboard: it's a focusable separator — ← → resize, Enter collapses or expands, Home/End jump to min/max.
 */
function ResizeHandle() {
  const { width, collapsed, setWidth, setCollapsed, setResizing } = useSidebar()
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    const handle = e.currentTarget
    handle.setPointerCapture(e.pointerId)
    const left = handle.parentElement!.getBoundingClientRect().left
    // Collapsing by dragging keeps the width from before the drag, so expanding brings that back.
    const startWidth = useSidebar.getState().width
    let moved = false
    const move = (ev: PointerEvent) => {
      const w = ev.clientX - left
      if (!moved && Math.abs(ev.clientX - e.clientX) < 3) return
      if (!moved) { moved = true; setResizing(true) }
      const state = useSidebar.getState()
      if (w < SIDEBAR_SNAP) { if (!state.collapsed) { setWidth(startWidth); setCollapsed(true) } }
      else { if (state.collapsed) setCollapsed(false); setWidth(w) }
    }
    const up = () => {
      handle.removeEventListener('pointermove', move)
      handle.removeEventListener('pointerup', up)
      handle.removeEventListener('pointercancel', up)
      setResizing(false)
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', up)
    handle.addEventListener('pointercancel', up)
  }
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 48 : 16
    const keys: Record<string, () => void> = {
      ArrowLeft: () => (width - step < SIDEBAR_MIN ? setCollapsed(true) : setWidth(width - step)),
      ArrowRight: () => (collapsed ? setCollapsed(false) : setWidth(width + step)),
      Home: () => { setCollapsed(false); setWidth(SIDEBAR_MIN) },
      End: () => { setCollapsed(false); setWidth(SIDEBAR_MAX) },
      Enter: () => setCollapsed(!collapsed),
    }
    if (keys[e.key]) { e.preventDefault(); keys[e.key]() }
  }
  return (
    <div className="resize-handle" role="separator" aria-orientation="vertical" aria-label="Resize sidebar" tabIndex={0}
      aria-valuemin={SIDEBAR_MIN} aria-valuemax={SIDEBAR_MAX} aria-valuenow={collapsed ? SIDEBAR_MIN : width}
      aria-valuetext={collapsed ? 'Collapsed' : `${width} pixels`}
      onPointerDown={onPointerDown} onDoubleClick={() => setCollapsed(!collapsed)} onKeyDown={onKeyDown} />
  )
}

/** Every page's header: one slim line with the icon (or a path), the title, its views and compact actions. */
export function Page({ title, icon: Icon, subtitle, crumbs, actions, views, count, meta, tabs, children, narrow, hero }: {
  title: ReactNode; icon?: LucideIcon; subtitle?: ReactNode; crumbs?: { label: string; href: string }[]; actions?: ReactNode
  /** The page's views (a small Segmented), at the right, before the actions. */
  views?: ReactNode
  count?: number
  /** Short inline facts after the title. */
  meta?: ReactNode
  /** A row of tabs under the header. */
  tabs?: ReactNode
  children: ReactNode
  /** Reading and forms: a readable column instead of the full width. */
  narrow?: boolean
  /** On the phone: what stands on the dark top, over the page's sheet. */
  hero?: ReactNode
}) {
  const setNav = useUi(s => s.setNav)
  return (
    <div className={`page ${narrow ? 'narrow' : ''}`}>
      <div className="page-top sticky-head">
        <header className="page-head" data-tabs={tabs ? true : undefined}>
          {onPhone() ? <PhoneLead /> : <IconButton small label="Open navigation" className="menu-toggle" onClick={() => setNav(true)}><MenuIcon size={16} /></IconButton>}
          {!onPhone() && <BackButton />}
          {crumbs && !onPhone() ? (
            <nav className="page-path" aria-label="Breadcrumbs">
              {crumbs.map(c => <React.Fragment key={c.href}><a href={c.href}>{c.label}</a><ChevronRight size={14} aria-hidden="true" /></React.Fragment>)}
            </nav>
          ) : Icon && <Icon size={17} strokeWidth={1.8} className="page-icon" aria-hidden="true" />}
          <h1>{title}</h1>
          {count !== undefined && <span className="page-count" aria-label={`${count} items`}>{count}</span>}
          {meta && <span className="page-meta">{meta}</span>}
          <span className="page-spacer" />
          {views && <div className="page-views">{views}</div>}
          {views && actions && <span className="page-sep" aria-hidden="true" />}
          {actions && <div className="page-actions">{actions}</div>}
          {onPhone() && <PhoneSettings />}
          {subtitle && <div className="page-sub">{subtitle}</div>}
        </header>
        {tabs}
      </div>
      {onPhone() ? <>{hero}<div className="phone-sheet">{children}</div></> : children}
    </div>
  )
}

/** Back to the page this tab was on before, named in its tooltip; not there when this tab started here. */
function BackButton() {
  const back = useBack()
  const projects = useProjects()
  if (!back) return null
  const [section, id] = back.path
  const name = section === 'projects' && id ? projects?.find(p => p.id === id)?.name
    : [...NAV, APPROVALS, SETTINGS].find(n => n.path === navPath(back.path))?.label
  return (
    <IconButton small label={name ? `Back to ${name}` : 'Back'} variant="secondary" className="page-back" tooltipSide="bottom" onClick={goBack}>
      <ChevronLeft size={17} strokeWidth={2.25} />
    </IconButton>
  )
}

/** A titled part of a page. */
export function Section({ title, count, actions, children, hint }: { title: ReactNode; count?: ReactNode; actions?: ReactNode; children: ReactNode; hint?: ReactNode }) {
  const heading = <h2>{title}{count !== undefined && <span className="count">{count}</span>}</h2>
  return (
    <section className="section">
      <div className="section-head">{hint ? <div className="section-title">{heading}<p className="section-hint">{hint}</p></div> : heading}{actions && <div className="section-actions">{actions}</div>}</div>
      {children}
    </section>
  )
}
