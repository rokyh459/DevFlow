import React, { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Check, ChevronRight, Menu as MenuIcon, PanelLeftClose, PanelLeftOpen, Plus, Search, ShieldCheck, type LucideIcon } from 'lucide-react'
import type { GlassScrollAreaHandle } from 'glass-scroll'
import { db } from '../database/db'
import { backupState } from '../core/sync/backup'
import { Avatar, ButtonLink, IconButton, Kbd, ScrollArea, Tooltip } from '../ui'
import logo from '../image/logo-48.png'
import { newProject } from '../features/projects/NewProject'
import { ago, plural, useAuth, useNow } from './format'
import { projectHref, useApprovals, useMedia, useProjects, useRecords } from './hooks'
import { APPROVALS, NAV, SETTINGS } from './nav'
import { href, useRoute } from './router'
import { SIDEBAR_MAX, SIDEBAR_MIN, SIDEBAR_SNAP, useSidebar } from './sidebar'
import { useUi } from './state'

export function Shell({ children, detail }: { children: ReactNode; detail?: ReactNode }) {
  const navOpen = useUi(s => s.navOpen)
  const setNav = useUi(s => s.setNav)
  const route = useRoute()
  const key = route.path.join('/')
  useEffect(() => setNav(false), [key])
  const main = useRef<GlassScrollAreaHandle>(null)
  // The page the app opened on doesn't animate in (a reload shows it in place); later pages do.
  const firstPage = useRef(key)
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
    <div className={['shell', navOpen && 'nav-open', detail && 'detail-open'].filter(Boolean).join(' ')}>
      <Sidebar />
      <div className="stage">
        <ScrollArea ref={main} as="main" className="main" innerClassName="main-inner" id="main" focusable={false}>
          {route.path[0] !== 'approvals' && <ApprovalBanner />}
          <div className={key === firstPage.current ? undefined : 'page-enter'} key={key}>{children}</div>
        </ScrollArea>
        {detail && <ScrollArea className="detail-pane" focusable={false}>{detail}</ScrollArea>}
      </div>
      <div className="scrim" onClick={() => { setNav(false); if (detail) history.back() }} />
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

function NavLink({ path, label, icon, current, rail, count = 0, attention }: {
  path: string; label: string; icon: ReactNode; current: boolean; rail: boolean; count?: number; attention?: boolean
}) {
  return (
    <div className="nav-item">
      <Tooltip content={count ? `${label} · ${count}` : label} side="right" labelOnly disabled={!rail}>
        <a href={href(path)} className="nav-link" draggable={false} aria-current={current ? 'page' : undefined}
          aria-label={rail || count ? `${label}${count ? `, ${count}${attention ? ' waiting' : ''}` : ''}` : undefined}>
          <span className="nav-icon">{icon}{count ? <span className={`nav-dot ${attention ? 'attention' : ''}`} /> : null}</span>
          <span className="nav-text">{label}</span>
          {count ? <span className={`count ${attention ? 'attention' : ''}`} aria-hidden="true">{count > 99 ? '99+' : count}</span> : null}
        </a>
      </Tooltip>
    </div>
  )
}

/** A project's mark: its key on its colour. */
export const ProjectMark = ({ project, size = 's' }: { project: { key: string; color: string | null }; size?: 's' | 'm' }) =>
  <span className={`project-mark ${size}`} style={project.color ? { '--mark': project.color } as React.CSSProperties : undefined} aria-hidden="true">{project.key.slice(0, 3)}</span>

function Sidebar() {
  const route = useRoute()
  const collapsed = useSidebar(s => s.collapsed)
  const inbox = useRecords('task', t => !t.projectId && t.status !== 'Done' && t.status !== 'Cancelled')?.length ?? 0
  const projects = useProjects()?.filter(p => p.status !== 'Done') ?? []
  const waiting = useApprovals().length
  const auth = useAuth()
  const section = route.path[0] ?? 'home'
  const openId = section === 'projects' ? route.path[1] : undefined
  // The rail is only for wide screens; in the drawer the sidebar always shows labels.
  const drawer = useMedia('(max-width: 56rem)')
  const rail = collapsed && !drawer
  const list = useRef<HTMLElement>(null)
  const notch = useNotch(list, [section, openId, rail, projects.length, waiting], `${section}|${openId}|${rail}`)
  // The notch's first placement is instant (nothing slides in on load); after that it animates between items.
  const [notchMoves, setNotchMoves] = useState(false)
  useEffect(() => {
    if (!notch || notchMoves) return
    let r2 = 0
    const r1 = requestAnimationFrame(() => { r2 = requestAnimationFrame(() => setNotchMoves(true)) })
    return () => { cancelAnimationFrame(r1); cancelAnimationFrame(r2) }
  }, [notch, notchMoves])
  const item = (i: { path: string; label: string; icon: LucideIcon }, count?: number, attention?: boolean) =>
    <NavLink key={i.path} path={i.path} label={i.label} icon={<i.icon size={18} strokeWidth={1.8} />} rail={rail} count={count} attention={attention}
      current={section === i.path && !openId} />

  return (
    <aside className="sidebar" aria-label="Sidebar" data-rail={rail || undefined}>
      <div className="sidebar-head">
        <a className="brand" href={href('home')} aria-label="DevFlow home"><img src={logo} alt="" /><span className="ws-name">DevFlow</span></a>
        {!rail && <CollapseButton rail={false} />}
      </div>

      <Tooltip content="Search or run a command" side="right" shortcut="⌘K" labelOnly disabled={!rail}>
        <button type="button" className="search-trigger" onClick={() => useUi.getState().setPalette(true)} aria-label="Search and run commands">
          <Search size={16} /><span className="nav-text">Search or run…</span><Kbd>⌘K</Kbd>
        </button>
      </Tooltip>

      <ScrollArea className="nav-scroll" focusable={false}>
        <nav ref={list} className="nav" aria-label="Main">
          <span className="notch" aria-hidden="true" data-on={!!notch || undefined} data-animate={notchMoves || undefined}
            style={notch ? { transform: `translateY(${notch.top}px)`, height: notch.height } : undefined} />
          <div className="nav-group"><div className="nav-items">
            {waiting > 0 && item(APPROVALS, waiting, true)}
            {NAV.map(i => item(i, i.path === 'inbox' ? inbox : 0))}
          </div></div>
          <div className="nav-group">
            <div className="nav-heading">
              <span className="nav-text">Your projects</span>
              {!rail && <IconButton small label="New project" tooltipSide="right" onClick={newProject}><Plus size={15} /></IconButton>}
            </div>
            <div className="nav-items">
              {projects.map(p => <NavLink key={p.id} path={projectHref(p)} label={p.name} icon={<ProjectMark project={p} />} current={openId === p.id} rail={rail} />)}
              {!projects.length && !rail && <button type="button" className="nav-empty" onClick={newProject}>Create your first project</button>}
            </div>
          </div>
        </nav>
      </ScrollArea>

      <div className="sidebar-foot">
        {rail && <CollapseButton rail />}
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

/**
 * The notch: the active item takes the stage's colour and joins it with two inverted curves, so the page reads
 * as coming out of the selected item. It slides between items (measured from the DOM, animated by CSS).
 */
function useNotch(list: React.RefObject<HTMLElement | null>, deps: unknown[], revealKey: string) {
  const [box, setBox] = useState<{ top: number; height: number } | null>(null)
  // Only links that are laid out count (in edit mode the system pages are display: none).
  const activeLink = (root: HTMLElement) => {
    const a = root.querySelector<HTMLElement>('a.nav-link[aria-current="page"]')
    return a && a.offsetParent ? a : null
  }
  // Scroll the active page into view only when the page or the mode changes, never because the list was edited.
  useLayoutEffect(() => {
    const root = list.current
    const active = root && activeLink(root)
    const scroller = root?.closest<HTMLElement>('.scroll-area-inner')
    if (!active || !scroller) return
    const room = 20
    const a = active.getBoundingClientRect(), v = scroller.getBoundingClientRect()
    if (a.top - room < v.top) scroller.scrollBy({ top: a.top - room - v.top })
    else if (a.bottom + room > v.bottom) scroller.scrollBy({ top: a.bottom + room - v.bottom })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealKey])
  useLayoutEffect(() => {
    const root = list.current
    if (!root) return
    const measure = () => {
      const active = activeLink(root)
      const top = active ? active.getBoundingClientRect().top - root.getBoundingClientRect().top : 0
      setBox(active ? { top, height: active.offsetHeight } : null)
    }
    measure()
    // Re-measure whenever anything above the active link changes size: counts arriving, the web font loading,
    // the timer chip appearing. Observing the list alone misses moves that don't change its height.
    const ro = new ResizeObserver(measure)
    ro.observe(root)
    root.querySelectorAll('a, .nav-group, .nav-items').forEach(el => ro.observe(el))
    document.fonts?.ready.then(measure)
    return () => ro.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return box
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
