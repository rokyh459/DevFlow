import React, { useEffect, useRef, useState, type ReactNode } from 'react'
import type { GlassScrollAreaHandle } from 'glass-scroll'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  Timer, Pencil, Search, ChevronRight, Info, ChevronsUpDown, Menu as MenuIcon, Square, Plus, Check, PanelLeftClose, PanelLeftOpen,
} from 'lucide-react'
import { useUnreadCount } from '../features/notifications/Notifications'
import { db } from '../database/db'
import { setActiveWorkspaceId } from '../core/session'
import { Avatar, IconButton, Kbd, Menu, ScrollArea, Tooltip } from '../ui'
import { SIDEBAR_MAX, SIDEBAR_MIN, SIDEBAR_SNAP, useNavLayout, useSidebar } from './sidebar'
import { SidebarNav, editSidebar, type NavCount } from './SidebarNav'
import { act, useRecords, useWorkspace } from './hooks'
import { href, navigate, useRoute } from './router'
import { useUi } from './state'
import { syncState } from '../core/sync/client'
import { openForm } from './FormDialog'
import { ago, formatDuration, useAuth, useNow, useRunningTimer } from './format'

export { ago, formatDuration, useAuth, useNow, useRunningTimer }

export { NAV, SYSTEM_NAV, type NavItem } from './nav'
import { NAV, SYSTEM_NAV } from './nav'

export function Shell({ children, detail }: { children: ReactNode; detail?: ReactNode }) {
  const navOpen = useUi(s => s.navOpen)
  const setNav = useUi(s => s.setNav)
  const route = useRoute()
  const key = route.path.join('/')
  useEffect(() => setNav(false), [key])
  const main = useRef<GlassScrollAreaHandle>(null)
  // The page the app opened on doesn't animate in (a reload shows it in place); later pages do.
  const pageKey = route.path.slice(0, 2).join('/')
  const firstPage = useRef(pageKey)
  // A new page starts at the top.
  useEffect(() => { main.current?.scrollTo({ top: 0 }) }, [route.path[0], route.path[1]])

  // "[" collapses or expands the sidebar (when not typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '[' || e.metaKey || e.ctrlKey || e.altKey) return
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, select, [contenteditable="true"]')) return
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
          <div className={pageKey === firstPage.current ? undefined : 'page-enter'} key={pageKey}>{children}</div>
        </ScrollArea>
        {detail && <ScrollArea className="detail-pane" focusable={false}>{detail}</ScrollArea>}
      </div>
      <div className="scrim" onClick={() => { setNav(false); if (detail) history.back() }} />
    </div>
  )
}

function Sidebar() {
  const route = useRoute()
  const ws = useUi(s => s.workspaceId)
  const collapsed = useSidebar(s => s.collapsed)
  const editing = useNavLayout(s => s.editing)
  const workspace = useWorkspace()
  const workspaces = useLiveQuery(() => db.workspaces.orderBy('name').toArray(), []) ?? []
  const inbox = useRecords('task', t => t.inbox && t.status !== 'Done')?.length ?? 0
  const unread = useUnreadCount()
  const pendingRuns = useLiveQuery(() => (ws ? db.agentRuns.where('workspaceId').equals(ws).filter(r => r.status === 'pending').count() : 0), [ws]) ?? 0
  const openPalette = () => useUi.getState().setPalette(true)
  const auth = useAuth()
  const section = route.path[0] ?? 'today'
  // The rail is only for wide screens; in the drawer the sidebar always shows labels.
  const narrow = useMedia('(max-width: 56rem)')
  const rail = collapsed && !narrow

  const switchTo = async (id: string) => {
    if (id === '__new') {
      openForm({
        title: 'New workspace',
        description: 'A separate set of projects and tasks. Each workspace can back up to its own GitHub repo, so one can be personal and another shared with a team.',
        fields: [{ key: 'name', label: 'Name', required: true, placeholder: 'e.g. Acme team' }],
        submitLabel: 'Create workspace',
        onSubmit: async ({ name }) => {
          const created = await act<{ id: string }>('workspace.create', { name }, { undo: false })
          if (created) await switchTo(created.id)
        },
      })
      return
    }
    await setActiveWorkspaceId(id)
    useUi.getState().setWorkspace(id)
    navigate('today')
  }

  const counts: Record<string, NavCount> = {
    inbox: { count: inbox },
    notifications: { count: unread, attention: true },
    activity: { count: pendingRuns, attention: true },
  }

  return (
    <aside className="sidebar" aria-label="Sidebar" data-rail={rail || undefined}>
      <div className="sidebar-head">
        <Menu label="Switch workspace" onPick={switchTo} placement={rail ? 'right-start' : 'bottom-start'}
          items={[
            ...workspaces.map(w => ({ value: w.id, label: w.name, checked: w.id === ws, icon: <span className="ws-mini" data-on={w.id === ws || undefined}>{w.key}</span> })),
            'divider' as const,
            { value: '__new', label: 'New workspace…', icon: <span className="ws-mini add"><Plus size={12} /></span> },
          ]}
          trigger={props => (
            <Tooltip content={`Workspace: ${workspace?.name ?? ''}`} side="right" labelOnly disabled={!rail}>
              <button type="button" className="ws-switch" aria-label={`Workspace: ${workspace?.name ?? ''}. Switch workspace`} {...props}>
                <span className="ws-mark">{workspace?.key ?? '··'}</span>
                <span className="ws-name">{workspace?.name ?? ' '}</span>
                <ChevronsUpDown size={14} className="ws-chevron" />
              </button>
            </Tooltip>
          )} />
        {!rail && !editing && (
          <IconButton small className="edit-nav-btn" label="Edit sidebar" tooltipSide="bottom" onClick={() => editSidebar()}>
            <Pencil size={15} />
          </IconButton>
        )}
        {!rail && <CollapseButton rail={false} />}
      </div>

      <Tooltip content="Search or run a command" side="right" shortcut="⌘K" labelOnly disabled={!rail}>
        <button type="button" className="search-trigger" onClick={openPalette} aria-label="Search and run commands">
          <Search size={16} /><span className="nav-text">Search or run…</span><Kbd>⌘K</Kbd>
        </button>
      </Tooltip>

      <ScrollArea className="nav-scroll" focusable={false}>
        <SidebarNav rail={rail} section={section} counts={counts} />
      </ScrollArea>

      <div className="sidebar-foot">
        {rail && <CollapseButton rail />}
        <TimerChip rail={rail} />
        <SyncPill rail={rail} />
        <Tooltip content={auth ? `${auth.name || auth.login} · @${auth.login}` : 'Local only · GitHub not connected'} side="right" labelOnly disabled={!rail}>
          <a className="profile" href={href('settings')} aria-label={`${auth?.name || auth?.login || 'Local only'}: account settings`}>
            <Avatar login={auth?.login ?? null} url={auth?.avatarUrl} size="l" />
            <span className="who nav-text">
              <strong>{auth?.name || auth?.login || 'Local only'}</strong>
              <span>{auth ? `@${auth.login}` : 'GitHub not connected'}</span>
            </span>
          </a>
        </Tooltip>
      </div>
      <ResizeHandle />
    </aside>
  )
}

/** Collapse (in the head) or expand (at the foot of the rail, so the rail's top is just the workspace mark). */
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

export function useMedia(query: string) {
  const [match, setMatch] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const m = matchMedia(query)
    const on = () => setMatch(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [query])
  return match
}


function TimerChip({ rail }: { rail: boolean }) {
  const running = useRunningTimer()
  const now = useNow()
  const tasks = useRecords('task')
  if (!running) return null
  const task = tasks?.find(t => t.id === running.taskId)
  const time = formatDuration(now - Date.parse(running.startAt))
  if (rail) return (
    <Tooltip content={`${time} · ${task?.title ?? running.note ?? 'Untitled'}`} side="right" labelOnly>
      <a className="timer-chip rail" href={task ? href('today', { task: task.id }) : href('time')} aria-label={`Timer running: ${time}`}>
        <Timer size={16} /><span className="timer-time">{time.split(':').slice(0, -1).join(':') || '0'}</span>
      </a>
    </Tooltip>
  )
  return (
    <div className="timer-chip" aria-live="off">
      <Timer size={14} className="faint" />
      <span className="timer-time">{formatDuration(now - Date.parse(running.startAt))}</span>
      <a className="timer-task" href={task ? href('today', { task: task.id }) : href('time')}>{task?.title ?? running.note ?? 'Untitled'}</a>
      <IconButton small label="Stop timer" onClick={() => act('timer.stop', {}, { quiet: true })}><Square size={12} /></IconButton>
    </div>
  )
}

function SyncPill({ rail }: { rail: boolean }) {
  const ws = useUi(s => s.workspaceId)
  const config = useLiveQuery(() => (ws ? db.syncConfig.get(ws) : undefined), [ws])
  const conflicts = useLiveQuery(() => (ws ? db.conflicts.where('workspaceId').equals(ws).count() : 0), [ws]) ?? 0
  const [syncing, setSyncing] = useState(false)
  useNow(30_000)
  useEffect(() => {
    if (!ws) return
    const poll = () => syncState(ws).then(s => setSyncing(s.syncing))
    poll()
    const t = setInterval(poll, 2000)
    return () => clearInterval(t)
  }, [ws, config?.lastSyncAt])

  let state = 'off'
  let text = 'Not backed up'
  if (config) {
    if (syncing) { state = 'syncing'; text = 'Syncing…' }
    else if (config.lastError) { state = 'error'; text = 'Sync failed' }
    else if (conflicts) { state = 'attention'; text = `${conflicts} conflict${conflicts === 1 ? '' : 's'} to resolve` }
    else if (config.lastSyncAt) { state = 'ok'; text = `Synced ${ago(config.lastSyncAt)}` }
    else { state = 'syncing'; text = 'Waiting for first sync' }
  }
  const detail = config ? `${config.owner}/${config.repo}` : 'Connect a GitHub repo to back up and share this workspace'
  return (
    <Tooltip content={rail ? `${text} · ${detail}` : detail} side={rail ? 'right' : 'top'}>
      <a className="sync-pill" data-state={state} href={href(config ? 'sync' : 'settings')} aria-label={rail ? text : undefined}>
        <span className="dot" /><span className="nav-text">{text}</span>{state === 'ok' && <Check size={12} className="faint nav-text" />}
      </a>
    </Tooltip>
  )
}

/**
 * Every page's header: one slim line (the Sandbox's "C2"). The page's sidebar icon (or a path, on nested pages),
 * the title, an optional count or short meta, a plain-text description behind ⓘ, the page's views as a small
 * switch, and compact actions on the right. A description that's interactive (editable, a link) can't hide in
 * a tooltip, so it stays as a quiet line under the header.
 */
export function Page({ title, subtitle, crumbs, actions, views, count, meta, children, wide }: {
  title: ReactNode; subtitle?: ReactNode; crumbs?: { label: string; href: string }[]; actions?: ReactNode
  /** The page's views (a small Segmented), shown right after the title. */
  views?: ReactNode
  count?: number
  /** Short inline facts after the title (a date). */
  meta?: ReactNode
  children: ReactNode; wide?: boolean
}) {
  const setNav = useUi(s => s.setNav)
  const route = useRoute()
  const Icon = !crumbs ? [...NAV, ...SYSTEM_NAV].flatMap(g => g.items).find(i => i.path === route.path[0])?.icon : undefined
  const plain = typeof subtitle === 'string'
  return (
    <div className={`page ${wide ? 'wide' : ''}`}>
      <header className="page-head">
        <IconButton small label="Open navigation" className="menu-toggle" onClick={() => setNav(true)}><MenuIcon size={16} /></IconButton>
        {crumbs ? (
          <nav className="page-path" aria-label="Breadcrumbs">
            {crumbs.map(c => <React.Fragment key={c.href}><a href={c.href}>{c.label}</a><ChevronRight size={14} aria-hidden="true" /></React.Fragment>)}
          </nav>
        ) : Icon && <Icon size={17} strokeWidth={1.8} className="page-icon" aria-hidden="true" />}
        <h1>{title}</h1>
        {count !== undefined && <span className="page-count" aria-label={`${count} items`}>{count}</span>}
        {meta && <span className="page-meta">{meta}</span>}
        {plain && (
          <Tooltip content={subtitle} side="bottom">
            <button type="button" className="page-about" aria-label="About this page"><Info size={14} /></button>
          </Tooltip>
        )}
        {views && <><span className="page-sep" aria-hidden="true" /><div className="page-views">{views}</div></>}
        <span className="page-spacer" />
        {actions && <div className="page-actions">{actions}</div>}
        {subtitle && !plain && <div className="page-sub">{subtitle}</div>}
      </header>
      {children}
    </div>
  )
}
