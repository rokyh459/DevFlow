import React, { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  PanelRight, Maximize2, Check, Search, RefreshCw, ChevronDown, Sun, Inbox, FolderKanban, GitBranch, FileText,
  Link as LinkIcon, Settings, Plus, CloudOff, type LucideIcon,
} from 'lucide-react'
import { bootstrap } from '../core/bootstrap'
import { setActiveWorkspaceId } from '../core/session'
import { requestSync, syncState } from '../core/sync/client'
import { db } from '../database/db'
import { act, useRecords, useWorkspace } from '../app/hooks'
import { useUi } from '../app/state'
import { ago, useNow } from '../app/format'
import { IconButton, Input, Menu } from '../ui'
import { parseQuickAdd, todayIso } from '../features/tasks/TaskRow'
import type { Project, Task } from '../core/model/schemas'
import { TABS, open, openInApp, touchNav, useNav, type Screen, type Tab } from './nav'
import { Toasts, isOpenTask } from './parts'
import { InboxTab, TaskScreen, TodayTab } from './screens/Tasks'
import { BugScreen, ProjectScreen, ProjectsTab } from './screens/Projects'
import { CodeTab, RepoScreen } from './screens/Code'
import { NoteScreen, NotesTab } from './screens/Notes'
import { SearchScreen } from './screens/Search'
import { FocusDoneBanner, TimerChip } from './Timer'

/**
 * The toolbar popup: DevFlow in your pocket. Capture, plan today, sort the inbox, run projects, watch your
 * repos and write notes, all without opening the full app. The full app (tab or side panel) is still one
 * click away for boards, reports and settings.
 */
export function Popup() {
  const ready = useUi(s => !!s.workspaceId)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    bootstrap().then(id => useUi.getState().setWorkspace(id)).catch(e => setError((e as Error).message))
  }, [])
  if (error) return <div className="popup"><p className="notice red">DevFlow could not open its database: {error}</p></div>
  if (!ready) return <div className="popup" aria-busy="true" />
  return <PopupApp />
}

const TAB_META: Record<Tab, { label: string; icon: LucideIcon }> = {
  today: { label: 'Today', icon: Sun },
  inbox: { label: 'Inbox', icon: Inbox },
  projects: { label: 'Projects', icon: FolderKanban },
  code: { label: 'Code', icon: GitBranch },
  notes: { label: 'Notes', icon: FileText },
}

function PopupApp() {
  const tab = useNav(s => s.tab)
  const stack = useNav(s => s.stack)
  const top = stack[stack.length - 1]
  const body = useRef<HTMLDivElement>(null)

  // Each screen starts at the top.
  useEffect(() => { body.current?.scrollTo({ top: 0 }) }, [tab, stack.length])
  useEffect(() => { const t = setInterval(touchNav, 10_000); return () => clearInterval(t) }, [])
  // Opening the popup is a backstop for the focus alarm: end a session that's due now, and clear the ✓ badge.
  useEffect(() => {
    chrome.runtime?.sendMessage({ type: 'devflow:focus-check' }).catch(() => {})
    chrome.runtime?.sendMessage({ type: 'devflow:focus-seen' }).catch(() => {})
  }, [])

  // Keys: "/" searches, Alt+1…5 switch tabs, Backspace/Alt+← goes back (when not typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest('input, textarea, select, [contenteditable="true"]')
      if (e.altKey && /^[1-5]$/.test(e.key)) { e.preventDefault(); useNav.getState().setTab(TABS[Number(e.key) - 1]); return }
      // The capture field always has focus on a tab, so "/" in it while empty still means search.
      const emptyCapture = (e.target as HTMLElement).matches('.p-capture-input') && !(e.target as HTMLInputElement).value
      if (e.key === '/' && (!typing || emptyCapture)) { e.preventDefault(); open({ kind: 'search' }); return }
      if (typing) return
      if ((e.key === 'Backspace' || (e.altKey && e.key === 'ArrowLeft')) && useNav.getState().stack.length) { e.preventDefault(); useNav.getState().pop() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div className="popup">
      <Header />
      {/* The stage: the same rounded panel the full app sits its pages on, inside the frame. */}
      <main className="p-stage">
        {!top && <Capture />}
        <FocusDoneBanner />
        <div className="p-body" ref={body}>
          <div className="p-enter" key={top ? `${stack.length}:${JSON.stringify(top)}` : tab}>
            {top ? <ScreenView screen={top} /> : <TabView tab={tab} />}
          </div>
        </div>
      </main>
      <TabBar />
      <Toasts />
    </div>
  )
}

function TabView({ tab }: { tab: Tab }) {
  if (tab === 'inbox') return <InboxTab />
  if (tab === 'projects') return <ProjectsTab />
  if (tab === 'code') return <CodeTab />
  if (tab === 'notes') return <NotesTab />
  return <TodayTab />
}

function ScreenView({ screen }: { screen: Screen }) {
  switch (screen.kind) {
    case 'task': return <TaskScreen id={screen.id} />
    case 'project': return <ProjectScreen id={screen.id} />
    case 'bug': return <BugScreen id={screen.id} />
    case 'repo': return <RepoScreen fullName={screen.fullName} />
    case 'note': return <NoteScreen id={screen.id} />
    case 'search': return <SearchScreen />
  }
}

/* ─────────────── Header: workspace, search, sync, and the way out to the full app ─────────────── */

function Header() {
  const workspace = useWorkspace()
  const workspaces = useLiveQuery(() => db.workspaces.orderBy('name').toArray(), [])
  const switchTo = async (id: string) => {
    if (id === 'settings') return openInApp('settings')
    await setActiveWorkspaceId(id)
    useUi.getState().setWorkspace(id)
    useNav.getState().setTab(useNav.getState().tab)
  }
  const openPanel = async () => {
    const win = await chrome.windows.getCurrent()
    await chrome.sidePanel.open({ windowId: win.id! })
    window.close()
  }

  return (
    <header className="p-head">
      <Menu label="Switch workspace" onPick={switchTo}
        items={[
          ...(workspaces ?? []).map(w => ({ value: w.id, label: w.name, checked: w.id === workspace?.id, hint: w.key })),
          'divider' as const,
          { value: 'settings', label: 'Workspaces & settings', icon: <Settings size={14} /> },
        ]}
        trigger={props => (
          <button type="button" className="p-ws" {...props}>
            <span className="ws-mark">{workspace?.key ?? 'DF'}</span>
            <span className="p-ws-name">{workspace?.name ?? 'DevFlow'}</span>
            <ChevronDown size={13} className="faint" />
          </button>
        )} />
      <span style={{ flex: 1 }} />
      <TimerChip />
      <IconButton small label="Search  /" onClick={() => open({ kind: 'search' })}><Search size={14} /></IconButton>
      <SyncButton />
      <IconButton small label="Open side panel" onClick={openPanel}><PanelRight size={14} /></IconButton>
      <IconButton small label="Open DevFlow in a tab" tooltipSide="left" onClick={() => openInApp('today')}><Maximize2 size={14} /></IconButton>
    </header>
  )
}

function SyncButton() {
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

  if (config === undefined || !ws) {
    return <IconButton small label="Not backed up · connect a GitHub repo in Settings" onClick={() => openInApp('settings')}><CloudOff size={14} /></IconButton>
  }
  const state = syncing ? 'syncing' : config.lastError ? 'error' : conflicts ? 'attention' : config.lastSyncAt ? 'ok' : 'syncing'
  const label = syncing ? 'Syncing…'
    : config.lastError ? `Sync failed: ${config.lastError}. Click to retry`
      : conflicts ? `${conflicts} sync conflict${conflicts === 1 ? '' : 's'} to resolve`
        : config.lastSyncAt ? `Synced ${ago(config.lastSyncAt)} with ${config.owner}/${config.repo}. Click to sync now` : 'Waiting for first sync'
  const run = async () => {
    if (conflicts) return openInApp('sync')
    setSyncing(true)
    const res = await requestSync(ws).catch(e => ({ ok: false as const, error: (e as Error).message }))
    setSyncing(false)
    useUi.getState().toast(res.ok ? { text: 'Synced with GitHub' } : { text: `Sync failed: ${res.error}`, tone: 'error' })
  }
  return (
    <IconButton small label={label} className="p-sync" data-state={state} onClick={run} disabled={syncing}>
      <RefreshCw size={14} className={syncing ? 'spin' : ''} /><span className="p-sync-dot" />
    </IconButton>
  )
}

/* ─────────────── Capture: one line to Inbox, Today or a project, optionally with this page ─────────────── */

type Dest = 'inbox' | 'today' | string
const DEST_KEY = 'devflow-popup-dest'

function Capture() {
  const projects = useRecords('project', p => p.status !== 'Archived' && p.status !== 'Completed')
  const [text, setText] = useState('')
  const [dest, setDestState] = useState<Dest>(() => localStorage.getItem(DEST_KEY) ?? 'inbox')
  const [withPage, setWithPage] = useState(false)
  const [saved, setSaved] = useState<{ title: string; id: string } | null>(null)
  const [page, setPage] = useState<{ url?: string; title?: string } | null>(null)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    chrome.tabs?.query({ active: true, currentWindow: true }).then(([t]) => t && setPage({ url: t.url, title: t.title })).catch(() => {})
  }, [])

  const setDest = (d: Dest) => { setDestState(d); localStorage.setItem(DEST_KEY, d) }
  const project = projects?.find(p => p.id === dest)
  // A project that was archived or deleted falls back to Inbox.
  const effective: Dest = dest === 'inbox' || dest === 'today' || project ? dest : 'inbox'
  const destLabel = effective === 'inbox' ? 'Inbox' : effective === 'today' ? 'Today' : project!.name
  const canAttach = !!page?.url?.startsWith('http')
  const parsed = parseQuickAdd(text)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!parsed.title) return
    const sourceUrl = withPage && canAttach ? page!.url! : null
    const base = { ...parsed.fields, title: parsed.title, sourceUrl }
    const task = effective === 'inbox'
      ? await act<Task>('task.create', { ...base, inbox: true }, { quiet: true })
      : effective === 'today'
        ? await act<Task>('task.create', { ...base, today: true }, { quiet: true })
        : await act<Task>('task.create', { ...base, projectId: effective }, { quiet: true })
    if (!task) return
    setText('')
    setWithPage(false)
    setSaved({ title: task.title, id: task.id })
    setTimeout(() => setSaved(s => (s?.id === task.id ? null : s)), 2400)
    input.current?.focus()
  }

  return (
    <form className="p-capture" onSubmit={submit}>
      <Input ref={input} size="l" wrapperClassName="p-capture-box" className="p-capture-input" autoFocus value={text} onChange={e => setText(e.target.value)}
        placeholder={`Add to ${destLabel}…`} aria-label={`New task in ${destLabel}. Use !high, @login, due:fri`}
        leading={<Plus size={16} />}
        trailing={<>
        {canAttach && (
          <IconButton small variant="ghost" className="p-attach" aria-pressed={withPage} label={withPage ? `Linked to ${page?.title ?? 'this page'}` : 'Link this page to the task'}
            onClick={() => setWithPage(w => !w)}>
            <LinkIcon size={14} />
          </IconButton>
        )}
        <Menu<Dest> label="Add to" placement="bottom-end" onPick={setDest}
          items={[
            { value: 'inbox', label: 'Inbox', icon: <Inbox size={14} />, checked: effective === 'inbox' },
            { value: 'today', label: 'Today', icon: <Sun size={14} />, checked: effective === 'today' },
            ...((projects?.length ? ['divider' as const] : []) as 'divider'[]),
            ...(projects ?? []).sort((a: Project, b: Project) => a.name.localeCompare(b.name))
              .map(p => ({ value: p.id, label: p.name, icon: <FolderKanban size={14} />, checked: effective === p.id })),
          ]}
          trigger={props => <button type="button" className="dropdown-trigger dropdown-ghost small p-dest" {...props}><span className="dropdown-value">{destLabel}</span><ChevronDown size={13} className="dropdown-chevron" /></button>} />
        </>} />
      <div className="p-capture-foot">
        {saved ? (
          <span className="p-saved"><Check size={12} /> Added “{saved.title.length > 34 ? `${saved.title.slice(0, 32)}…` : saved.title}” ·{' '}
            <button type="button" className="link-btn" onClick={() => open({ kind: 'task', id: saved.id })}>Open</button>
          </span>
        ) : text ? (
          <span className="p-parsed">
            {Object.entries(parsed.fields).map(([k, v]) => <span key={k} className="p-token">{k === 'assignees' ? `@${(v as string[]).join(' @')}` : k === 'dueDate' ? `due ${v === todayIso() ? 'today' : v}` : String(v)}</span>)}
            {withPage && <span className="p-token">+ page link</span>}
            <span className="faint">Enter to add</span>
          </span>
        ) : (
          <span className="p-hints"><kbd className="kbd">!high</kbd><kbd className="kbd">@login</kbd><kbd className="kbd">due:fri</kbd><span className="faint">· Alt+Shift+D anywhere</span></span>
        )}
      </div>
    </form>
  )
}

/* ─────────────── Tab bar ─────────────── */

function TabBar() {
  const tab = useNav(s => s.tab)
  const depth = useNav(s => s.stack.length)
  const setTab = useNav(s => s.setTab)
  const today = todayIso()
  const counts = useRecords('task', t => isOpenTask(t) && !t.parentId)
  const n: Partial<Record<Tab, number>> = {
    today: counts?.filter(t => t.today || (t.dueDate && t.dueDate <= today)).length,
    inbox: counts?.filter(t => t.inbox).length,
  }
  return (
    <nav className="p-tabs" aria-label="Sections">
      <span className="p-tab-thumb" aria-hidden="true" style={{ '--i': TABS.indexOf(tab) } as React.CSSProperties} />
      {TABS.map((t, i) => {
        const { label, icon: Icon } = TAB_META[t]
        const current = t === tab
        return (
          <button key={t} type="button" className="p-tab" aria-current={current && !depth ? 'page' : undefined} data-active={current || undefined}
            onClick={() => setTab(t)} title={`${label} (Alt+${i + 1})`} aria-label={n[t] ? `${label}, ${n[t]}` : label}>
            <span className="p-tab-icon"><Icon size={18} strokeWidth={1.8} />{n[t] ? <span className={`p-badge ${t === 'inbox' ? 'attention' : ''}`}>{n[t]! > 99 ? '99+' : n[t]}</span> : null}</span>
            <span className="p-tab-label">{label}</span>
          </button>
        )
      })}
    </nav>
  )
}
