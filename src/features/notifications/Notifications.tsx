import React, { useMemo } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Bell, Bot, CalendarClock, CalendarDays, Check, CircleDot, CloudAlert, Flag, GitMerge, GitPullRequest, Github, HardDrive, Mail, MessageSquare, Settings as SettingsIcon, ShieldAlert, ShieldCheck, Undo2, X, type LucideIcon } from 'lucide-react'
import type { NotificationRow } from '../../database/db'
import { shared } from '../../database/shared'
import { currentWorkspace } from '../../core/workspace/scope'
import type { Workspace } from '../../core/workspace/registry'
import { openWorkspace, useWorkspaces } from '../../app/workspace'
import { WorkspaceMark } from '../../app/WorkspaceMark'
import { dismiss, markAllRead, markRead } from '../../core/notify/notify'
import { SOURCE_LABEL, type NotifySource } from '../../core/notify/catalog'
import { Page } from '../../app/Shell'
import { ago, plural } from '../../app/format'
import { useProjects } from '../../app/hooks'
import { href, setParams, useRoute } from '../../app/router'
import { useUi } from '../../app/state'
import { ButtonLink, Button, EmptyState, IconButton, Segmented } from '../../ui'
import './notifications.css'

/*
 * Everything DevFlow told the person, newest first and by day: what pops up and what is only listed. Opening one
 * marks it read; the list keeps a month.
 */

const ICON: [RegExp, LucideIcon][] = [
  [/^app\.(approval)/, ShieldCheck], [/^app\.(handoff|agent_change)/, Bot], [/^app\.(task_due|task_overdue)/, CalendarClock], [/^app\.milestone_due/, Flag],
  [/^app\.automation_moved/, GitPullRequest], [/^app\.(backup_failed|conflict)/, CloudAlert],
  [/^github\.security_alert/, ShieldAlert], [/^repo\.pr_merged/, GitMerge], [/^repo\.issue_opened/, CircleDot], [/^repo\./, GitPullRequest], [/^github\./, Github],
  [/^google\.calendar/, CalendarDays], [/^google\.gmail/, Mail], [/^google\.drive_comment/, MessageSquare], [/^google\.drive/, HardDrive],
]
export const kindIcon = (kind: string) => ICON.find(([re]) => re.test(kind))?.[1] ?? Bell

type Show = 'all' | 'unread'
type From = 'all' | NotifySource

/** Opens what a notification is about: a page of DevFlow, or the page on GitHub or Google. */
export function openNotification(n: NotificationRow) {
  if (!n.read) markRead([n.id])
  // About another workspace: DevFlow switches to it, and opens the page there.
  if (n.route && !n.workspaceIds.includes(currentWorkspace())) void openWorkspace(n.workspaceIds[0], n.route)
  else if (n.route) location.hash = `#/${n.route}`
  else if (n.url) window.open(n.url, '_blank', 'noopener')
}

const dayOf = (iso: string) => {
  const d = new Date(iso), today = new Date()
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const days = Math.round((start(today) - start(d)) / 86_400_000)
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : d.toLocaleDateString(undefined, { weekday: days < 7 ? 'long' : undefined, day: 'numeric', month: 'long' })
}

export function NotificationsPage() {
  const route = useRoute()
  const show = (route.params.get('show') as Show) ?? 'all'
  const from = (route.params.get('from') as From) ?? 'all'
  const workspaces = useWorkspaces() ?? []
  const many = workspaces.length > 1
  const inWs = many ? route.params.get('ws') : null
  const all = useLiveQuery(() => shared.notifications.orderBy('at').reverse().filter(n => !n.hidden).toArray(), [])
  const projects = useProjects() ?? []
  const names = useMemo(() => new Map(projects.map(p => [p.id, p.name])), [projects])
  const list = (all ?? []).filter(n => (show === 'all' || !n.read) && (from === 'all' || n.source === from) && (!inWs || n.workspaceIds.includes(inWs)))
  const unread = (all ?? []).filter(n => !n.read).length
  const days = useMemo(() => {
    const out: [string, NotificationRow[]][] = []
    for (const n of list) { const d = dayOf(n.at); if (out.at(-1)?.[0] === d) out.at(-1)![1].push(n); else out.push([d, [n]]) }
    return out
  }, [list])

  const unreadFrom = (f: From) => (all ?? []).filter(n => !n.read && (f === 'all' || n.source === f)).length
  const fromLabel = (f: From, label: string) => { const c = unreadFrom(f); return <>{label}{c > 0 && <span className="notif-count">{c}</span>}</> }

  return (
    <Page title="Notifications" icon={Bell} count={unread || undefined} narrow
      actions={<>
        <Button size="s" icon={<Check size={13} />} disabled={!unread} onClick={() => markAllRead()}>Mark all read</Button>
        <ButtonLink size="s" variant="ghost" icon={<SettingsIcon size={13} />} href={href('settings/notifications')}>Settings</ButtonLink>
      </>}>
      <div className="notif-bar">
        <Segmented<From> size="s" label="From" value={from} onChange={v => setParams({ from: v === 'all' ? null : v }, true)}
          options={[{ value: 'all', label: fromLabel('all', 'Everything') }, ...(['app', 'github', 'google'] as const).map(s => ({ value: s, label: fromLabel(s, SOURCE_LABEL[s]) }))]} />
        {many && <Segmented<string> size="s" label="Workspace" value={inWs ?? 'all'} onChange={v => setParams({ ws: v === 'all' ? null : v }, true)}
          options={[{ value: 'all', label: 'Every workspace' }, ...workspaces.map(w => ({ value: w.id, label: <span className="notif-ws-opt"><WorkspaceMark ws={w} size="s" />{w.name}</span> }))]} />}
        <Segmented<Show> size="s" label="Show" value={show} onChange={v => setParams({ show: v === 'all' ? null : v }, true)} options={[{ value: 'all', label: 'All' }, { value: 'unread', label: 'Unread' }]} />
      </div>
      {all && !list.length && (
        <EmptyState art="clear" title={show === 'unread' ? 'You’re all caught up' : 'Nothing here yet'}>
          {show === 'unread' ? 'Nothing unread. Older notifications are under All.' : 'Agents asking for approval, tasks coming due, reviews asked of you on GitHub, events about to start: they show up here. Choose what in Settings.'}
        </EmptyState>
      )}
      {days.length > 0 && (
        <div className="notif-list">
          {days.map(([day, items]) => (
            <section key={day} className="notif-day" aria-label={day}>
              <h2 className="notif-day-head"><span>{day}</span><span className="notif-day-count">{plural(items.length, 'notification')}</span></h2>
              <div className="notif-rows">{items.map(n => <NotificationItem key={n.id} n={n} project={n.projectId && n.workspaceIds[0] === currentWorkspace() ? names.get(n.projectId) : undefined}
                workspaces={many ? workspaces.filter(w => n.workspaceIds.includes(w.id)) : []} />)}</div>
            </section>
          ))}
        </div>
      )}
    </Page>
  )
}

function NotificationItem({ n, project, workspaces }: { n: NotificationRow; project?: string; /** With several workspaces: the ones it is for. */ workspaces: Workspace[] }) {
  const Icon = kindIcon(n.kind)
  const about = [project, n.body].filter(Boolean)
  return (
    <div className="row notif-row" data-unread={!n.read || undefined} data-high={n.priority === 'high' || undefined}>
      <button type="button" className="row-open" aria-label={`Open: ${n.title}`} onClick={() => openNotification(n)} />
      <span className="notif-dot" aria-label={n.read ? undefined : 'Unread'} />
      <span className="notif-icon" data-source={n.source} title={SOURCE_LABEL[n.source]} aria-hidden="true"><Icon size={16} /></span>
      <div className="notif-text">
        <span className="notif-title">{n.title}</span>
        {workspaces.length > 0 && <span className="notif-ws">{workspaces.map(w => <span key={w.id} className="notif-ws-tag"><WorkspaceMark ws={w} size="s" />{w.name}</span>)}</span>}
        <span className="notif-body">{about.length ? about.map((x, i) => <span key={i}>{x}</span>) : SOURCE_LABEL[n.source]}</span>
      </div>
      <div className="row-meta">
        <time dateTime={n.at} title={new Date(n.at).toLocaleString()}>{ago(n.at)}</time>
        <span className="notif-actions">
          <IconButton small label={n.read ? 'Mark unread' : 'Mark read'} onClick={() => markRead([n.id], !n.read)}>{n.read ? <Undo2 size={14} /> : <Check size={14} />}</IconButton>
          <IconButton small label="Remove" onClick={() => dismiss([n.id])}><X size={14} /></IconButton>
        </span>
      </div>
    </div>
  )
}

/**
 * While DevFlow is open in front of the person, what arrives without a popup still gets a moment on screen: a toast,
 * with a way to it. Quiet kinds (low priority) stay in the list only.
 */
export function useNotificationToasts() {
  const since = React.useRef(new Date().toISOString())
  const fresh = useLiveQuery(() => shared.notifications.where('at').above(since.current).toArray(), [])
  React.useEffect(() => {
    if (!fresh?.length) return
    since.current = fresh.reduce((m, n) => (n.at > m ? n.at : m), since.current)
    if (document.visibilityState !== 'visible') return
    for (const n of fresh.filter(x => !x.popup && !x.read && x.priority !== 'low').slice(-2)) {
      useUi.getState().toast({ text: n.title, action: { label: 'Open', run: () => openNotification(n) } })
    }
  }, [fresh])
}
