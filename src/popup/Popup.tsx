import React, { useEffect, useRef, useState } from 'react'
import { Check, CirclePlus, FolderKanban, Home, Inbox, Link2, Maximize2, PanelRight, RefreshCw, ShieldCheck, X, type LucideIcon } from 'lucide-react'
import { bootstrap } from '../core/bootstrap'
import { requestBackup } from '../core/sync/backup'
import { parseGitHubUrl } from '../core/github/repo'
import { activeClaim, isClosed, isReady, progressOf, rankReady, taskKey } from '../core/model/plan'
import type { Project, Task } from '../core/model/schemas'
import { openPage } from '../background/pages'
import { useBackup } from '../app/Shell'
import { ProjectMark, projectOptions } from '../app/options'
import { act, projectHref, undo, useApprovals, useBusy, useProjects, useRecords, useTasks } from '../app/hooks'
import { dueLabel, plural, useAuth } from '../app/format'
import { STAND_IN, TASKS } from '../app/samples'
import { useUi } from '../app/state'
import { parseQuickAdd, toggleDone } from '../features/tasks/TaskRow'
import { Button, Dropdown, EmptyState, Ghost, IconButton, Input, Pill, ScrollArea, TaskCheck } from '../ui'
import logo from '../image/logo-48.png'

/** The toolbar popup: write something down, see what's next, and get to the right page. Everything else is in the app. */import { customStatusOf } from '../core/model/status'
import { useStatuses } from '../features/statuses/status'

const go = async (path: string, params?: Record<string, string>) => { await openPage(`${path}${params ? `?${new URLSearchParams(params)}` : ''}`); window.close() }
const openTask = (t: Task) => go(t.projectId ? projectHref(t.projectId, 'tasks') : 'inbox', { task: t.id })

const TABS: { id: 'home' | 'inbox' | 'projects'; label: string; icon: LucideIcon }[] = [
  { id: 'home', label: 'Home', icon: Home }, { id: 'inbox', label: 'Unsorted', icon: Inbox }, { id: 'projects', label: 'Projects', icon: FolderKanban },
]
type Tab = (typeof TABS)[number]['id']
const TAB_KEY = 'devflow-popup-tab', DEST_KEY = 'devflow-popup-dest'

export function Popup() {
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const auth = useAuth()
  useEffect(() => { bootstrap().then(() => setReady(true), e => setError((e as Error).message)) }, [])
  if (error) return <div className="popup"><main className="p-stage p-center"><p className="notice red">DevFlow couldn’t open its database: {error}</p></main></div>
  if (!ready || auth === undefined) return <div className="popup" aria-busy="true"><main className="p-stage" /></div>
  if (!auth) {
    return <div className="popup"><main className="p-stage p-center"><img src={logo} alt="" width={48} height={48} /><h1>Sign in to start</h1><p className="muted">DevFlow keeps your projects in a private GitHub repo of yours.</p>
      <Button variant="primary" onClick={() => go('home')}>Open DevFlow</Button></main></div>
  }
  return <Body />
}

function Body() {
  const [tab, setTabState] = useState<Tab>(() => TABS.find(t => t.id === localStorage.getItem(TAB_KEY))?.id ?? 'home')
  const setTab = (t: Tab) => { setTabState(t); localStorage.setItem(TAB_KEY, t) }
  const tasks = useTasks()
  const projects = useProjects()
  const inbox = tasks?.list.filter(t => !t.projectId && !isClosed(t)) ?? []
  const index = TABS.findIndex(t => t.id === tab)
  return (
    <div className="popup">
      <Header />
      <main className="p-stage">
        <Waiting />
        <Capture projects={projects ?? []} />
        <ScrollArea className="p-body" innerClassName="p-body-inner" focusable={false} key={tab}>
          {!tasks || !projects
            ? <Ghost>{tab === 'home' ? <HomeTab tasks={{ list: TASKS, byId: new Map(TASKS.map(t => [t.id, t])) }} projects={STAND_IN.project} /> : tab === 'inbox' ? <InboxTab items={TASKS.filter(t => !t.projectId)} projects={STAND_IN.project} /> : <ProjectsTab projects={STAND_IN.project} tasks={TASKS} />}</Ghost>
            : <Ghost on={false}>{tab === 'home' ? <HomeTab tasks={tasks} projects={projects} /> : tab === 'inbox' ? <InboxTab items={inbox} projects={projects} /> : <ProjectsTab projects={projects} tasks={tasks.list} />}</Ghost>}
        </ScrollArea>
      </main>
      <nav className="p-tabs" aria-label="Popup" style={{ '--i': index } as React.CSSProperties}>
        <span className="p-tab-thumb" aria-hidden="true" />
        {TABS.map(t => (
          <button key={t.id} type="button" className="p-tab" data-active={tab === t.id || undefined} aria-current={tab === t.id ? 'page' : undefined} onClick={() => setTab(t.id)}>
            <span className="p-tab-icon"><t.icon size={17} />{t.id === 'inbox' && inbox.length > 0 && <span className="p-badge">{inbox.length > 99 ? '99+' : inbox.length}</span>}</span>{t.label}
          </button>
        ))}
      </nav>
      <Toasts />
    </div>
  )
}

function Header() {
  const backup = useBackup()
  const panel = async () => {
    const win = await chrome.windows.getCurrent()
    await chrome.sidePanel.open({ windowId: win.id! })
    window.close()
  }
  const backUp = async () => {
    if (backup.state === 'attention' || backup.state === 'error') return go('settings/backup')
    const r = await requestBackup()
    useUi.getState().toast(r.ok ? { text: 'Backed up' } : { text: r.error, tone: 'error' })
  }
  return (
    <header className="p-head">
      <button type="button" className="p-brand" onClick={() => go('home')}><img src={logo} alt="" />DevFlow</button>
      <span className="page-spacer" />
      <IconButton small label={backup.text} className="p-sync" data-state={backup.state} disabled={backup.running} onClick={backUp}><RefreshCw size={14} className={backup.running ? 'spin' : ''} /><span className="p-sync-dot" /></IconButton>
      <IconButton small label="Open side panel" onClick={panel}><PanelRight size={14} /></IconButton>
      <IconButton small label="Open DevFlow in a tab" tooltipSide="left" onClick={() => go('home')}><Maximize2 size={14} /></IconButton>
    </header>
  )
}

/** Deciding needs the whole change in view, so the popup only leads there. */
function Waiting() {
  const list = useApprovals()
  if (!list.length) return null
  return (
    <div className="p-waiting" role="status"><ShieldCheck size={16} />
      <p><strong>{list.length === 1 ? `${list[0].agent} wants to change a repo` : `${list.length} requests are waiting`}</strong><span>{list[0].items[0].title}</span></p>
      <Button small variant="primary" onClick={() => go('approvals', { id: list[0].id })}>Review</Button></div>
  )
}

const THIS = { issue: 'this issue', pr: 'this pull request', branch: 'this branch', commit: 'this commit', repo: 'this repo' }

function Capture({ projects }: { projects: Project[] }) {
  const [text, setText] = useState('')
  const [dest, setDestState] = useState<string | null>(() => localStorage.getItem(DEST_KEY))
  const [withPage, setWithPage] = useState(false)
  const [page, setPage] = useState<string | null>(null)
  const [busy, run] = useBusy()
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { chrome.tabs?.query({ active: true, currentWindow: true }).then(([t]) => setPage(t?.url?.startsWith('http') ? t.url : null)).catch(() => {}) }, [])
  const project = projects.find(p => p.id === dest)
  const target = page ? parseGitHubUrl(page) : null
  const parsed = parseQuickAdd(text)
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!parsed.title) return
    run(async () => {
      if (await act('task.create', { ...parsed.fields, title: parsed.title, projectId: project?.id ?? null, sourceUrl: withPage ? page : null })) { setText(''); setWithPage(false); input.current?.focus() }
    })
  }
  return (
    <form className="p-capture" onSubmit={submit}>
      <Input ref={input} autoFocus size="l" wrapperClassName="p-capture-box" className="p-capture-input" value={text} onChange={e => setText(e.target.value)} placeholder="Write something down…" aria-label="New task"
        trailing={<>
          {page && <IconButton small type="button" label={withPage ? 'Don’t keep the page’s address' : 'Keep this page’s address with it'} className="p-attach" aria-pressed={withPage} onClick={() => setWithPage(w => !w)}><Link2 size={14} /></IconButton>}
          <Dropdown variant="ghost" size="s" className="p-dest" label="Where it goes" value={project?.id ?? null} allowEmpty="Unsorted" options={projectOptions(projects)}
            onChange={v => { setDestState(v); if (v) localStorage.setItem(DEST_KEY, v); else localStorage.removeItem(DEST_KEY) }} />
        </>} />
      {text ? <p className="p-capture-foot"><span className="p-parsed">{Object.values(parsed.fields).map(v => <span key={String(v)} className="p-token">{String(v)}</span>)}</span><span className="page-spacer" /><Button small type="submit" variant="primary" loading={busy}>Add</Button></p>
        : target && <button type="button" className="p-this" onClick={() => go('add', { url: page! })}><CirclePlus size={15} /><span>Add {THIS[target.kind]}</span><span className="faint mono">{target.repo.split('/')[1]}{target.kind === 'issue' || target.kind === 'pr' ? `#${target.ref}` : ''}</span></button>}
    </form>
  )
}

function Row({ task: t, project, trailing }: { task: Task; project?: Project; trailing?: React.ReactNode }) {
  const due = dueLabel(t.dueDate, false, t.dueTime)
  const claim = activeClaim(t)
  const custom = customStatusOf(t, useStatuses())
  return (
    <div className="row">
      <button type="button" className="row-open" aria-label={`Open ${t.title}`} onClick={() => openTask(t)} />
      <TaskCheck status={t.status} color={custom?.color} title={t.title} onToggle={() => toggleDone(t)} />
      <div className="gh-main"><span className="row-title">{t.title}</span>{project && <span className="faint">{taskKey(t, project)} · {claim ? `${claim.agent} is on it` : custom ? custom.title : t.status === 'Todo' ? project.name : t.status}</span>}</div>
      <div className="row-meta">{due?.tone && <Pill tone={due.tone}>{due.text}</Pill>}{trailing}</div>
    </div>
  )
}

function HomeTab({ tasks, projects }: { tasks: { list: Task[]; byId: Map<string, Task> }; projects: Project[] }) {
  const milestones = useRecords('milestone') ?? [], phases = useRecords('phase') ?? []
  const active = new Map(projects.filter(p => p.status === 'Active').map(p => [p.id, p]))
  const mine = tasks.list.filter(t => t.projectId && active.has(t.projectId))
  const doing = mine.filter(t => t.status === 'In Progress' || t.status === 'In Review').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 6)
  const parents = new Set(mine.filter(t => !isClosed(t)).map(t => t.parentId))
  const next = rankReady(mine.filter(t => isReady(t, tasks.byId) && !activeClaim(t) && !parents.has(t.id)), milestones, phases).slice(0, 6)
  if (!projects.length) return <EmptyState art="projects" title="No projects yet" actions={<Button small variant="primary" onClick={() => go('projects')}>Open DevFlow</Button>}>Make one from a GitHub repo, or without.</EmptyState>
  if (!doing.length && !next.length) return <EmptyState art="clear" title="Nothing is waiting for you">Every task is finished or waits for something else.</EmptyState>
  return <>
    {doing.length > 0 && <section className="p-group"><h2>In progress</h2><div className="rows">{doing.map(t => <Row key={t.id} task={t} project={active.get(t.projectId!)} />)}</div></section>}
    {next.length > 0 && <section className="p-group"><h2>Ready to start</h2><div className="rows">{next.map(t => <Row key={t.id} task={t} project={active.get(t.projectId!)} />)}</div></section>}
  </>
}

function InboxTab({ items, projects }: { items: Task[]; projects: Project[] }) {
  if (!items.length) return <EmptyState art="tasks" title="Nothing to sort">What you write above lands here unless you pick a project.</EmptyState>
  return <div className="rows">{items.sort((a, b) => b.id.localeCompare(a.id)).map(t => <Row key={t.id} task={t} trailing={projects.length > 0 &&
    <Dropdown variant="ghost" size="s" className="p-dest" label={`Put “${t.title}” in a project`} placeholder="Put in…" value={null} options={projectOptions(projects)} onChange={projectId => projectId && act('task.update', { id: t.id, projectId })} />} />)}</div>
}

function ProjectsTab({ projects, tasks }: { projects: Project[]; tasks: Task[] }) {
  const open = projects.filter(p => p.status !== 'Done')
  if (!open.length) return <EmptyState art="projects" title="No projects yet" actions={<Button small variant="primary" onClick={() => go('projects')}>Open DevFlow</Button>}>Make one from a GitHub repo, or without.</EmptyState>
  return <div className="rows">{open.map(p => {
    const mine = tasks.filter(t => t.projectId === p.id)
    return (
      <div key={p.id} className="row"><button type="button" className="row-open" aria-label={`Open ${p.name}`} onClick={() => go(projectHref(p))} />
        <ProjectMark project={p} size="m" /><div className="gh-main"><span className="row-title">{p.name}</span><span className="faint">{plural(mine.filter(t => !isClosed(t)).length, 'open task')}</span></div>
        <div className="row-meta"><span className="num">{progressOf(mine).percent}%</span></div></div>
    )
  })}</div>
}

function Toasts() {
  const toasts = useUi(s => s.toasts)
  const dismiss = useUi(s => s.dismiss)
  return (
    <div className="toasts p-toasts" role="status" aria-live="polite">
      {toasts.map(t => (
        <div key={t.id} className={`toast ${t.tone ?? ''}`}>{t.tone !== 'error' && <Check size={13} />}<span className="p-toast-text">{t.text}</span>
          {!!t.undo?.length && <Button small variant="ghost" onClick={() => { dismiss(t.id); undo(t.undo!) }}>Undo</Button>}
          <IconButton small label="Dismiss" onClick={() => dismiss(t.id)}><X size={12} /></IconButton></div>
      ))}
    </div>
  )
}
