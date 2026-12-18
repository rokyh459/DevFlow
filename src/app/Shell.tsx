import React, { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Check, ChevronRight, FlaskConical, Menu as MenuIcon, PanelLeftClose, PanelLeftOpen, Pencil, Search, ShieldCheck, type LucideIcon } from 'lucide-react'
import type { GlassScrollAreaHandle } from 'glass-scroll'
import { db } from '../database/db'
import { backupState } from '../core/sync/backup'
import { Avatar, ButtonLink, IconButton, Kbd, ScrollArea, Tooltip } from '../ui'
import logo from '../image/logo-48.png'
import { ago, plural, useAuth, useNow } from './format'
import { projectHref, useApprovals, useMedia, useProjects, useRecords } from './hooks'
import { APPROVALS, NAV, SETTINGS, type NavItem, navPath } from './nav'
import { href, useRoute } from './router'
import { SIDEBAR_MAX, SIDEBAR_MIN, SIDEBAR_SNAP, useNavLayout, useSidebar } from './sidebar'
import { SidebarNav, editSidebar, type NavEntries } from './SidebarNav'
import { useUi } from './state'
import { useGoogle } from './google'
import { ProjectMark } from './options'

/** A project's mark: its key on its colour. */
export { ProjectMark }

export function Shell({ children }: { children: ReactNode }) {
  const navOpen = useUi(s => s.navOpen)
  const setNav = useUi(s => s.setNav)
  const route = useRoute()
  // Settings is one page: it scrolls to its sections itself.
  const key = route.path[0] === 'settings' ? 'settings' : route.path.join('/')
  useEffect(() => setNav(false), [route.path.join('/')])
  const main = useRef<GlassScrollAreaHandle>(null)
  // The page the app opened on doesn't animate in (a reload shows it in place); later pages do.
  // A project's tabs are one page: its header stays and only what's under it changes (ProjectPage).
  // Docs are one page too: switching docs keeps the docs list still and only the doc fades in (DocPage).
  const page = route.path[0] === 'projects' && !route.path[3] ? route.path.slice(0, 2).join('/')
    : route.path[0] === 'settings' ? 'settings'
    : route.path[0] === 'google' ? route.path.slice(0, 2).join('/') // a service is one page: a folder or a mail opens inside it
    : route.path[0] === 'projects' && route.path[2] === 'docs' && route.path[3] && !route.path[4] ? `${route.path.slice(0, 3).join('/')}/doc`
    : route.path[0] === 'inbox' && route.path[1] === 'docs' && route.path[2] ? 'inbox/docs/doc'
      : key
  const firstPage = useRef(page)
  useEffect(() => { main.current?.scrollTo({ top: 0 }) }, [key])

  // "[" collapses or expands the sidebar (when not typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '[' || e.metaKey || e.ctrlKey || e.altKey) return
      if ((e.target as HTMLElement).closest('input, textarea, select, [contenteditable="true"]')) return
      e.preventDefault()
      useSidebar.getState().toggle()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div className={['shell', navOpen && 'nav-open'].filter(Boolean).join(' ')}>
      <Sidebar />
      <div className="stage">
        <ScrollArea ref={main} as="main" className="main" innerClassName="main-inner" id="main" focusable={false}>
          {route.path[0] !== 'approvals' && <ApprovalBanner />}
          <div className={page === firstPage.current ? undefined : 'page-enter'} key={page}>{children}</div>
        </ScrollArea>
      </div>
      <div className="scrim" onClick={() => setNav(false)} />
    </div>
  )
}

/** On every page, so a waiting agent isn't missed. Deciding happens on the approvals page, where the change is shown. */
function ApprovalBanner() {
  const waiting = useApprovals()
  useNow(30_000)
  if (!waiting.length) return null
  const [first] = waiting
  return (
    <div className="approval-banner" role="status">
      <ShieldCheck size={16} />
      <p><strong>{waiting.length === 1 ? `${first.agent} wants to change ${first.repo}` : `${waiting.length} requests are waiting for you`}</strong>
        <span>{waiting.length === 1 ? (first.items.length === 1 ? first.items[0].title : plural(first.items.length, 'change')) : waiting.map(w => w.repo).filter((r, i, a) => a.indexOf(r) === i).join(', ')}</span></p>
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
  const openId = section === 'projects' ? route.path[1] : undefined
  // The rail is only for wide screens; in the drawer the sidebar always shows labels.
  const drawer = useMedia('(max-width: 56rem)')
  const rail = collapsed && !drawer
  const setProjects = useNavLayout(s => s.setProjects)
  const paths = loaded && projects.map(p => projectHref(p)).join()
  useLayoutEffect(() => { if (paths !== undefined) setProjects(paths ? paths.split(',') : []) }, [paths])
  const entry = (i: NavItem, count = 0, attention = false) => ({ label: i.label, icon: <i.icon size={18} strokeWidth={1.8} />, count, attention })
  const entries: NavEntries = {
    ...Object.fromEntries(NAV.filter(i => !i.path.startsWith('google/') || google?.services.some(s => i.path === `google/${s}`)).map(i => [i.path, entry(i, i.path === 'inbox' ? open : 0)])),
    ...Object.fromEntries(projects.map(p => [projectHref(p), { label: p.name, icon: <ProjectMark project={p} />, project: true }])),
  }

  return (
    <aside className="sidebar" aria-label="Sidebar" data-rail={rail || undefined}>
      <div className="sidebar-head">
        <a className="brand" href={href('home')} aria-label="DevFlow home"><img src={logo} alt="" /><span className="ws-name">DevFlow</span></a>
        {!rail && !editing && <IconButton small className="edit-nav-btn" label="Edit sidebar" tooltipSide="bottom" onClick={() => editSidebar()}><Pencil size={15} /></IconButton>}
        {!rail && <CollapseButton rail={false} />}
      </div>

      <Tooltip content="Search or run a command" side="right" shortcut="⌘K" labelOnly disabled={!rail}>
        <button type="button" className="search-trigger" onClick={() => useUi.getState().setPalette(true)} aria-label="Search and run commands">
          <Search size={16} /><span className="nav-text">Search or run…</span><Kbd>⌘K</Kbd>
        </button>
      </Tooltip>

      <ScrollArea className="nav-scroll" focusable={false}>
        <SidebarNav rail={rail} current={openId ? projectHref(openId) : navPath(route.path)} entries={entries} noProjects={!!loaded && !projects.length}
          pinned={waiting ? [APPROVALS.path, entry(APPROVALS, waiting, true)] : undefined} />
      </ScrollArea>

      <div className="sidebar-foot">
        {rail && <CollapseButton rail />}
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

function CollapseButton({ rail }: { rail: boolean }) {
  return (
    <Tooltip content={rail ? 'Expand sidebar' : 'Collapse sidebar'} side="right" shortcut="[" labelOnly>
      <IconButton small className="collapse-btn" label={rail ? 'Expand sidebar' : 'Collapse sidebar'} tooltip={false}
        aria-expanded={!rail} onClick={() => useSidebar.getState().toggle()}>
        {rail ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
      </IconButton>
    </Tooltip>
  )
}

export type BackupLook = { state: 'ok' | 'syncing' | 'attention' | 'error'; text: string; detail: string }
/** The backup's state in words, for the sidebar, the popup and Settings. */
export function useBackup(): BackupLook & { running: boolean } {
  const config = useLiveQuery(() => db.backup.get('backup'), [])
  const conflicts = useLiveQuery(() => db.conflicts.count(), []) ?? 0
  const [running, setRunning] = useState(false)
  useNow(30_000)
  useEffect(() => {
    const poll = () => backupState().then(s => setRunning(s.running))
    poll()
    const t = setInterval(poll, 2000)
    return () => clearInterval(t)
  }, [config?.lastSyncAt])
  const detail = config ? `${config.owner}/${config.repo}` : 'The backup repo isn’t set up yet'
  const look = (state: BackupLook['state'], text: string) => ({ state, text, detail, running })
  if (!config) return look('attention', 'Not backed up')
  if (running) return look('syncing', 'Backing up…')
  if (config.paused) return look('error', 'Backup paused')
  if (config.lastError) return look('error', 'Backup failed')
  if (conflicts) return look('attention', `${plural(conflicts, 'conflict')} to settle`)
  return config.lastSyncAt ? look('ok', `Backed up ${ago(config.lastSyncAt)}`) : look('syncing', 'Waiting for first backup')
}

function BackupPill({ rail }: { rail: boolean }) {
  const { state, text, detail } = useBackup()
  return (
    <Tooltip content={rail ? `${text} · ${detail}` : detail} side={rail ? 'right' : 'top'}>
      <a className="sync-pill" data-state={state} href={href('settings/backup')} aria-label={rail ? text : undefined}>
        <span className="dot" /><span className="nav-text">{text}</span>{state === 'ok' && <Check size={12} className="faint nav-text" />}
      </a>
    </Tooltip>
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
export function Page({ title, icon: Icon, subtitle, crumbs, actions, views, count, meta, tabs, children, narrow }: {
  title: ReactNode; icon?: LucideIcon; subtitle?: ReactNode; crumbs?: { label: string; href: string }[]; actions?: ReactNode
  /** The page's views (a small Segmented), shown right after the title. */
  views?: ReactNode
  count?: number
  /** Short inline facts after the title. */
  meta?: ReactNode
  /** A row of tabs under the header. */
  tabs?: ReactNode
  children: ReactNode
  /** Reading and forms: a readable column instead of the full width. */
  narrow?: boolean
}) {
  const setNav = useUi(s => s.setNav)
  return (
    <div className={`page ${narrow ? 'narrow' : ''}`}>
      <div className="page-top">
        <header className="page-head" data-tabs={tabs ? true : undefined}>
          <IconButton small label="Open navigation" className="menu-toggle" onClick={() => setNav(true)}><MenuIcon size={16} /></IconButton>
          {crumbs ? (
            <nav className="page-path" aria-label="Breadcrumbs">
              {crumbs.map(c => <React.Fragment key={c.href}><a href={c.href}>{c.label}</a><ChevronRight size={14} aria-hidden="true" /></React.Fragment>)}
            </nav>
          ) : Icon && <Icon size={17} strokeWidth={1.8} className="page-icon" aria-hidden="true" />}
          <h1>{title}</h1>
          {count !== undefined && <span className="page-count" aria-label={`${count} items`}>{count}</span>}
          {meta && <span className="page-meta">{meta}</span>}
          {views && <><span className="page-sep" aria-hidden="true" /><div className="page-views">{views}</div></>}
          <span className="page-spacer" />
          {actions && <div className="page-actions">{actions}</div>}
          {subtitle && <div className="page-sub">{subtitle}</div>}
        </header>
        {tabs}
      </div>
      {children}
    </div>
  )
}

/** A titled part of a page. */
export function Section({ title, count, actions, children, hint }: { title: ReactNode; count?: ReactNode; actions?: ReactNode; children: ReactNode; hint?: ReactNode }) {
  return (
    <section className="section">
      <div className="section-head"><h2>{title}{count !== undefined && <span className="count">{count}</span>}</h2>{actions && <div className="section-actions">{actions}</div>}</div>
      {hint && <p className="section-hint">{hint}</p>}
      {children}
    </section>
  )
}
