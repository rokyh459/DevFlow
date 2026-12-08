import React, { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { GlassScrollAreaHandle } from 'glass-scroll'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  Sun, Inbox, UserCheck, Bell, GitBranch, CircleDot, FolderKanban, Flag, Bug, FileText, Code2, Timer, BarChart3, History, Trash2, Settings,
  Search, ChevronsUpDown, Menu as MenuIcon, Square, Plus, Check, PanelLeftClose, PanelLeftOpen, type LucideIcon,
} from 'lucide-react'
import { useUnreadCount } from '../features/notifications/Notifications'
import { db } from '../database/db'
import { getAuth, setActiveWorkspaceId, type GitHubAuth } from '../core/session'
import { Avatar, IconButton, Kbd, Menu, ScrollArea, Tooltip } from '../ui'
import { SIDEBAR_MAX, SIDEBAR_MIN, SIDEBAR_SNAP, useSidebar } from './sidebar'
import { act, useRecords, useWorkspace } from './hooks'
import { href, navigate, useRoute } from './router'
import { useUi } from './state'
import { syncState } from '../core/sync/client'
import { openForm } from './FormDialog'
import { onChange } from '../core/events'

export interface NavItem { path: string; label: string; icon: LucideIcon }

export const NAV: { group: string | null; items: NavItem[] }[] = [
  { group: null, items: [
    { path: 'today', label: 'Today', icon: Sun },
    { path: 'inbox', label: 'Inbox', icon: Inbox },
    { path: 'mine', label: 'My work', icon: UserCheck },
  ] },
  { group: 'Plan', items: [
    { path: 'projects', label: 'Projects', icon: FolderKanban },
    { path: 'roadmap', label: 'Roadmap', icon: Flag },
    { path: 'bugs', label: 'Bugs', icon: Bug },
  ] },
  { group: 'Code', items: [
    { path: 'repos', label: 'Repositories', icon: GitBranch },
    { path: 'issues', label: 'Issues & PRs', icon: CircleDot },
  ] },
  { group: 'Knowledge', items: [
    { path: 'notes', label: 'Notes & docs', icon: FileText },
    { path: 'snippets', label: 'Snippets', icon: Code2 },
  ] },
  { group: 'Track', items: [
    { path: 'time', label: 'Time', icon: Timer },
    { path: 'reports', label: 'Reports', icon: BarChart3 },
  ] },
]

/** Pinned to the bottom of the rail. */
export const SYSTEM_NAV: { group: string | null; items: NavItem[] }[] = [
  { group: null, items: [
    { path: 'notifications', label: 'Notifications', icon: Bell },
    { path: 'activity', label: 'Activity', icon: History },
    { path: 'settings', label: 'Settings', icon: Settings },
  ] },
]

export const useAuth = () => {
  const [auth, setAuth] = useState<GitHubAuth | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    const load = () => getAuth().then(a => { if (live) setAuth(a) })
    load()
    const listener = (changes: Record<string, unknown>) => { if ('devflow_github' in changes) load() }
    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) chrome.storage.onChanged.addListener(listener)
    const off = onChange(() => load())
    return () => { live = false; off(); if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) chrome.storage.onChanged.removeListener(listener) }
  }, [])
  return auth
}

export function Shell({ children, detail }: { children: ReactNode; detail?: ReactNode }) {
  const navOpen = useUi(s => s.navOpen)
  const setNav = useUi(s => s.setNav)
  const route = useRoute()
  const key = route.path.join('/')
  useEffect(() => setNav(false), [key])
  const main = useRef<GlassScrollAreaHandle>(null)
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
          <div className="page-enter" key={route.path.slice(0, 2).join('/')}>{children}</div>
        </ScrollArea>
        {detail && <ScrollArea className="detail-pane" focusable={false}>{detail}</ScrollArea>}
      </div>
      <div className="scrim" onClick={() => { setNav(false); if (detail) history.back() }} />
    </div>
  )
}

/** One nav link. In the icon rail its label becomes a tooltip; counts become a dot on the icon. */
function NavLink({ path, label, icon: Icon, current, count, attention, collapsed }: NavItem & { current: boolean; count?: number; attention?: boolean; collapsed: boolean }) {
  const countText = count ? `, ${count}${attention ? ' waiting' : ''}` : ''
  return (
    <Tooltip content={count ? `${label} · ${count}` : label} side="right" labelOnly disabled={!collapsed}>
      <a href={href(path)} className="nav-link" aria-current={current ? 'page' : undefined} aria-label={collapsed || count ? `${label}${countText}` : undefined}>
        <span className="nav-icon"><Icon size={18} strokeWidth={1.8} />{count ? <span className={`nav-dot ${attention ? 'attention' : ''}`} /> : null}</span>
        <span className="nav-text">{label}</span>
        {count ? <span className={`count ${attention ? 'attention' : ''}`} aria-hidden="true">{count > 99 ? '99+' : count}</span> : null}
      </a>
    </Tooltip>
  )
}

/**
 * The notch: the active item takes the stage's colour and joins it with two inverted curves, so the page reads
 * as coming out of the selected item. It slides between items (measured from the DOM, animated by CSS).
 */
function useNotch(list: React.RefObject<HTMLElement | null>, deps: unknown[]) {
  const [box, setBox] = useState<{ top: number; height: number } | null>(null)
  useLayoutEffect(() => {
    const root = list.current
    if (!root) return
    const measure = () => {
      const active = root.querySelector<HTMLElement>('a[aria-current="page"]')
      setBox(active ? { top: active.offsetTop, height: active.offsetHeight } : null)
    }
    measure()
    // Re-measure whenever anything above the active link changes size: counts arriving, the web font loading,
    // the timer chip appearing. Observing the list alone misses moves that don't change its height.
    const ro = new ResizeObserver(measure)
    ro.observe(root)
    root.querySelectorAll('a, .nav-group').forEach(el => ro.observe(el))
    document.fonts?.ready.then(measure)
    // Keep the active item in view when the list is taller than the sidebar.
    // Only the sidebar's own scroller moves, and only when the item (with room for the notch's corners) is cut off.
    const active = root.querySelector<HTMLElement>('a[aria-current="page"]')
    const scroller = root.closest<HTMLElement>('.scroll-area-inner')
    if (active && scroller) {
      const room = 20
      const a = active.getBoundingClientRect(), v = scroller.getBoundingClientRect()
      if (a.top - room < v.top) scroller.scrollBy({ top: a.top - room - v.top })
      else if (a.bottom + room > v.bottom) scroller.scrollBy({ top: a.bottom + room - v.bottom })
    }
    return () => ro.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return box
}

function Sidebar() {
  const route = useRoute()
  const ws = useUi(s => s.workspaceId)
  const collapsed = useSidebar(s => s.collapsed)
  const workspace = useWorkspace()
  const workspaces = useLiveQuery(() => db.workspaces.orderBy('name').toArray(), []) ?? []
  const inbox = useRecords('task', t => t.inbox && t.status !== 'Done')?.length ?? 0
  const unread = useUnreadCount()
  const pendingRuns = useLiveQuery(() => (ws ? db.agentRuns.where('workspaceId').equals(ws).filter(r => r.status === 'pending').count() : 0), [ws]) ?? 0
  const openPalette = () => useUi.getState().setPalette(true)
  const auth = useAuth()
  const section = route.path[0] ?? 'today'
  const list = useRef<HTMLDivElement>(null)
  const notch = useNotch(list, [section, collapsed])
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

  const counts: Record<string, { count: number; attention?: boolean }> = {
    inbox: { count: inbox },
    notifications: { count: unread, attention: true },
    activity: { count: pendingRuns, attention: true },
  }

  return (
    <aside className="sidebar" aria-label="Sidebar" data-rail={rail || undefined}>
      <div className="sidebar-head">
        <Menu label="Switch workspace" onPick={switchTo}
          items={[
            ...workspaces.map(w => ({ value: w.id, label: w.name, checked: w.id === ws, icon: <span className="key">{w.key}</span> })),
            'divider' as const,
            { value: '__new', label: 'New workspace…', icon: <Plus size={14} /> },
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
        <IconButton small className="collapse-btn" label={rail ? 'Expand sidebar' : 'Collapse sidebar'} tooltipSide="right"
          aria-expanded={!rail} onClick={() => useSidebar.getState().toggle()}>
          {rail ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
        </IconButton>
      </div>

      <Tooltip content="Search or run a command" side="right" shortcut="⌘K" labelOnly disabled={!rail}>
        <button type="button" className="search-trigger" onClick={openPalette} aria-label="Search and run commands">
          <Search size={16} /><span className="nav-text">Search or run…</span><Kbd>⌘K</Kbd>
        </button>
      </Tooltip>

      <ScrollArea className="nav-scroll" focusable={false}>
        <nav ref={list} className="nav" aria-label="Main">
          <span className="notch" aria-hidden="true" data-on={!!notch || undefined}
            style={notch ? { transform: `translateY(${notch.top}px)`, height: notch.height } : undefined} />
          {[...NAV, ...SYSTEM_NAV].map(({ group, items }, gi) => (
            <div className={`nav-group ${gi === NAV.length ? 'system' : ''}`} key={group ?? `g${gi}`}>
              {group && <div className="nav-label"><span>{group}</span></div>}
              {items.map(item => (
                <NavLink key={item.path} {...item} current={section === item.path} collapsed={rail}
                  count={counts[item.path]?.count} attention={counts[item.path]?.attention} />
              ))}
            </div>
          ))}
        </nav>
      </ScrollArea>

      <div className="sidebar-foot">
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

export function useRunningTimer() {
  const auth = useAuth()
  const entries = useRecords('timeEntry', e => !e.endAt, [auth?.login])
  return entries?.find(e => e.createdBy === (auth?.login ?? null)) ?? null
}

export const formatDuration = (ms: number, seconds = true) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  if (!seconds) return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`
  return `${h ? `${h}:` : ''}${String(m).padStart(h ? 2 : 1, '0')}:${String(sec).padStart(2, '0')}`
}

export function useNow(interval = 1000) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), interval)
    return () => clearInterval(t)
  }, [interval])
  return now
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

export function ago(iso: string) {
  const s = Math.round((Date.now() - Date.parse(iso)) / 1000)
  if (s < 45) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)}m ago`
  if (s < 86400) return `${Math.round(s / 3600)}h ago`
  const d = Math.round(s / 86400)
  return d < 7 ? `${d}d ago` : new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

export function Page({ title, subtitle, crumbs, actions, children, wide }: {
  title: ReactNode; subtitle?: ReactNode; crumbs?: { label: string; href: string }[]; actions?: ReactNode; children: ReactNode; wide?: boolean
}) {
  const setNav = useUi(s => s.setNav)
  return (
    <div className={`page ${wide ? 'wide' : ''}`}>
      <header className="page-head">
        <div style={{ display: 'flex', gap: 'var(--s-2)', alignItems: 'flex-start', minWidth: 0 }}>
          <IconButton label="Open navigation" className="menu-toggle" onClick={() => setNav(true)}><MenuIcon size={16} /></IconButton>
          <div className="titles">
            {crumbs && <nav className="crumbs" aria-label="Breadcrumbs">{crumbs.map(c => <React.Fragment key={c.href}><a href={c.href}>{c.label}</a><span>/</span></React.Fragment>)}</nav>}
            <h1>{title}</h1>
            {subtitle && <p className="subtitle">{subtitle}</p>}
          </div>
        </div>
        {actions && <div className="page-actions">{actions}</div>}
      </header>
      {children}
    </div>
  )
}
