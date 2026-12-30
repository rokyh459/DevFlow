import React, { useId, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Bell, Bot, CalendarClock, CalendarDays, Check, CheckCheck, CircleDot, CloudAlert, Flag, GitMerge, GitPullRequest, Github, HardDrive, Layers, Mail, MessageSquare, Settings as SettingsIcon, ShieldAlert, ShieldCheck, Undo2, X, type LucideIcon } from 'lucide-react'
import type { NotificationRow } from '../../database/db'
import { shared } from '../../database/shared'
import { currentWorkspace } from '../../core/workspace/scope'
import type { Workspace } from '../../core/workspace/registry'
import { openWorkspace, useWorkspaces } from '../../app/workspace'
import { WorkspaceMark } from '../../app/WorkspaceMark'
import { dismiss, markAllRead, markRead } from '../../core/notify/notify'
import { SOURCE_LABEL, type NotifySource } from '../../core/notify/catalog'
import { Page } from '../../app/Shell'
import { onPhone } from '../../app/surface'
import { ago, plural } from '../../app/format'
import { useProjects } from '../../app/hooks'
import { href, setParams, useRoute } from '../../app/router'
import { KeyHint, useCommands } from '../../app/shortcuts'
import { useUi } from '../../app/state'
import { ButtonLink, Button, Dropdown, EmptyState, Fold, FoldToggle, IconButton, Segmented, Tooltip, useTicks, Paged } from '../../ui'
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

/** The same thing told again (a mail that bounces five times) is one line that opens, where the newest of them is. */
export function alike(items: NotificationRow[]): NotificationRow[][] {
  const groups = new Map<string, NotificationRow[]>()
  for (const n of items) {
    const key = JSON.stringify([n.kind, n.title, n.body, n.projectId, [...n.workspaceIds].sort()])
    groups.set(key, [...(groups.get(key) ?? []), n])
  }
  return [...groups.values()]
}

/** Those on one page, under their days. `of`: how many the day has in all. */
type Line = { day: string; of: number; same: NotificationRow[] }
function byDay(lines: Line[]) {
  const out: { day: string; of: number; groups: NotificationRow[][] }[] = []
  for (const { day, of, same } of lines) { if (out.at(-1)?.day === day) out.at(-1)!.groups.push(same); else out.push({ day, of, groups: [same] }) }
  return out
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

  // Several alike are one line with one box, for all of them.
  const lines = useMemo<Line[]>(() => days.flatMap(([day, items]) => alike(items).map(same => ({ day, of: items.length, same }))), [days])
  const ticks = useTicks<NotificationRow[]>({ items: useMemo(() => lines.map(l => l.same), [lines]), idOf: same => same.at(-1)!.id, noun: ['notification', 'notifications'], name: 'Notifications', actions: rows => [
    rows.some(same => same.some(n => !n.read)) ? { id: 'read', label: 'Mark as read', icon: <Check size={15} />, run: (some, clear) => { markRead(some.flat().map(n => n.id)); clear() } }
      : { id: 'unread', label: 'Mark as unread', icon: <Undo2 size={15} />, run: (some, clear) => { markRead(some.flat().map(n => n.id), false); clear() } },
    { id: 'remove', label: 'Remove', icon: <X size={15} />, danger: true, run: (some, clear) => { dismiss(some.flat().map(n => n.id)); clear() } },
  ], table: { Title: s => s[0].title, Text: s => s[0].body ?? '', From: s => SOURCE_LABEL[s[0].source], Project: s => names.get(s[0].projectId ?? '') ?? '', When: s => new Date(s[0].at), Read: s => s.every(n => n.read), Times: s => s.length } })

  useCommands({
    'notifications.read': unread > 0 && (() => markAllRead()), 'notifications.unread': () => setParams({ show: show === 'unread' ? null : 'unread' }, true),
    ...Object.fromEntries((['all', 'app', 'github', 'google'] as const).map(f => [`notifications.${f}`, () => setParams({ from: f === 'all' ? null : f }, true)])),
  })
  const unreadFrom = (f: From) => (all ?? []).filter(n => !n.read && (f === 'all' || n.source === f) && (!inWs || n.workspaceIds.includes(inWs))).length
  const fromLabel = (f: From, label: string) => { const c = unreadFrom(f); return <>{label}{c > 0 && <span className="notif-count">{c}</span>}</> }

  const pickWs = many && <Dropdown<string> size="s" variant="ghost" className="notif-ws-pick" label="Workspace" value={inWs ?? 'all'} onChange={v => setParams({ ws: !v || v === 'all' ? null : v }, true)}
            options={[{ value: 'all', label: 'Every workspace', icon: <Layers size={14} /> }, ...workspaces.map(w => ({ value: w.id, label: w.name, icon: <WorkspaceMark ws={w} size="s" /> }))]} />

  return (
    <Page title="Notifications" icon={Bell} count={unread || undefined}
      actions={<>
        {(!onPhone() || unread > 0) && <KeyHint id="notifications.read"><Button size="s" icon={onPhone() ? <CheckCheck size={20} strokeWidth={1.8} /> : <Check size={13} />} disabled={!unread} onClick={() => markAllRead()}>Mark all read</Button></KeyHint>}
        {!onPhone() && <ButtonLink size="s" variant="ghost" icon={<SettingsIcon size={13} />} href={href('settings/notifications')}>Settings</ButtonLink>}
      </>}>
      {/* On the phone one choice: what is unread, or where it is from. */}
      {onPhone() ? <div className="notif-bar">
        <Segmented<From | 'unread'> label="Show" value={show === 'unread' ? 'unread' : from} onChange={v => setParams({ show: v === 'unread' ? v : null, from: v === 'app' || v === 'github' ? v : null }, true)}
          options={[{ value: 'all', label: 'All' }, { value: 'unread', label: <>Unread{unread > 0 && <span className="notif-count">{unread}</span>}</> }, { value: 'app', label: SOURCE_LABEL.app }, { value: 'github', label: SOURCE_LABEL.github }]} />
        {pickWs}
      </div> : <div className="notif-bar">
        <div className="notif-bar-end">{ticks.all}<Segmented<From> size="s" label="From" value={from} onChange={v => setParams({ from: v === 'all' ? null : v }, true)}
          options={[{ value: 'all', label: fromLabel('all', 'Everything') }, ...(['app', 'github', 'google'] as const).map(s => ({ value: s, label: fromLabel(s, SOURCE_LABEL[s]) }))]} /></div>
        <div className="notif-bar-end">
          {pickWs}
          <Segmented<Show> size="s" label="Show" value={show} onChange={v => setParams({ show: v === 'all' ? null : v }, true)} options={[{ value: 'all', label: 'All' }, { value: 'unread', label: 'Unread' }]} />
        </div>
      </div>}
      {all && !list.length && (
        <EmptyState art="clear" title={show === 'unread' ? 'You’re all caught up' : 'Nothing here yet'}>
          {show === 'unread' ? 'Older ones are under All.' : onPhone() ? 'Choose what you hear about in Settings.' : 'Choose what you hear about in Settings.'}
        </EmptyState>
      )}
      {days.length > 0 && (
        <div className="stack"><Paged items={lines} size={25} noun={['line', 'lines']}>{page => <div className="notif-list">
          {byDay(page).map(({ day, of, groups }) => (
            <section key={day} className="notif-day" aria-label={day}>
              <h2 className="notif-day-head"><span>{day}</span><span className="notif-day-count">{plural(of, 'notification')}</span></h2>
              <div className="notif-rows">{groups.map(same => { const n = same[0]; return <NotificationItem key={same.at(-1)!.id} box={onPhone() ? null : ticks.box(same)} same={same} project={n.projectId && n.workspaceIds[0] === currentWorkspace() ? names.get(n.projectId) : undefined}
                workspaces={many && !inWs ? workspaces.filter(w => n.workspaceIds.includes(w.id)) : []} /> })}</div>
            </section>
          ))}
        </div>}</Paged>{ticks.dock}</div>
      )}
    </Page>
  )
}

const timeOf = (at: string) => new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

/** `same`: the notification, or several alike with the newest first. `workspaces`: with several, the ones it is for. */
function NotificationItem({ same, project, workspaces, box }: { /** The box that ticks it. */ box: React.ReactNode; same: NotificationRow[]; project?: string; workspaces: Workspace[] }) {
  const n = same[0], many = same.length > 1, ids = same.map(x => x.id), unread = same.some(x => !x.read)
  const [open, setOpen] = useState(false), list = useId()
  const Icon = kindIcon(n.kind)
  // On the phone when it came is part of the line under the title, so the title has the row; opening it marks it read.
  const phone = onPhone(), about = [project, n.body, phone && ago(n.at)].filter(Boolean)
  const toggle = () => setOpen(!open)
  return (
    <div className="notif-item">
      <div className="row notif-row" data-unread={unread || undefined} data-high={n.priority === 'high' || undefined}>
        {many ? <button type="button" className="row-open" tabIndex={-1} aria-hidden="true" onClick={toggle} />
          : <button type="button" className="row-open" aria-label={`Open: ${n.title}`} onClick={() => openNotification(n)} />}
        {box}
        <span className="notif-dot" role={unread ? 'img' : undefined} aria-label={unread ? 'Unread' : undefined} />
        <span className="key-icon notif-icon" data-source={n.source} title={SOURCE_LABEL[n.source]} aria-hidden="true"><Icon size={16} /></span>
        <div className="notif-text">
          <span className="notif-head"><span className="notif-title">{n.title}</span>
            {many && <FoldToggle className="notif-more" open={open} onToggle={toggle} controls={list} label={`${open ? 'Hide' : 'Show'} all ${same.length}: ${n.title}`}>{same.length}</FoldToggle>}</span>
          <span className="notif-body">{about.length ? about.map((x, i) => <span key={i}>{x}</span>) : SOURCE_LABEL[n.source]}</span>
        </div>
        <div className="row-meta">
          {workspaces.length > 0 && <Tooltip content={workspaces.map(w => w.name).join(', ')} labelOnly>
            <span className="notif-ws" role="img" aria-label={`For ${workspaces.map(w => w.name).join(', ')}`}>{workspaces.map(w => <WorkspaceMark key={w.id} ws={w} size="s" />)}</span>
          </Tooltip>}
          <Acts ids={ids} read={!unread} many={many} />
          {!phone && <time dateTime={n.at} title={new Date(n.at).toLocaleString()}>{ago(n.at)}</time>}
        </div>
      </div>
      {many && (
        <Fold open={open} id={list}><ul className="notif-each">{same.map(x => (
          <li key={x.id} className="row notif-row" data-unread={!x.read || undefined}>
            <button type="button" className="row-open" aria-label={`Open: ${x.title}, ${timeOf(x.at)}`} onClick={() => openNotification(x)} />
            <span className="notif-dot" role={x.read ? undefined : 'img'} aria-label={x.read ? undefined : 'Unread'} />
            <span className="notif-title">{timeOf(x.at)}</span>
            <div className="row-meta"><Acts ids={[x.id]} read={!!x.read} /><time dateTime={x.at} title={new Date(x.at).toLocaleString()}>{ago(x.at)}</time></div>
          </li>
        ))}</ul></Fold>
      )}
    </div>
  )
}

/** Read or not, and off the list. For several alike, all of them at once. */
function Acts({ ids, read, many }: { ids: string[]; read: boolean; many?: boolean }) {
  const all = many ? ` all ${ids.length}` : ''
  return (
    <span className="notif-actions">
      {!onPhone() && <IconButton small label={`Mark${all} ${read ? 'unread' : 'read'}`} onClick={() => markRead(ids, !read)}>{read ? <Undo2 size={14} /> : <Check size={14} />}</IconButton>}
      <IconButton small label={`Remove${all}`} onClick={() => dismiss(ids)}><X size={14} /></IconButton>
    </span>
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
