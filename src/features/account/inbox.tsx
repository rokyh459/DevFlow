import React, { useMemo, useState } from 'react'
import { BellOff, Check, CheckCheck, CircleDot, Eye, ExternalLink, GitCommitHorizontal, GitPullRequest, MessagesSquare, ShieldAlert, Tag, Workflow } from 'lucide-react'
import * as work from '../../core/github/work'
import { ago } from '../../app/format'
import { projectHref } from '../../app/hooks'
import { confirmAction } from '../../app/FormDialog'
import { navigate, setParam, useRoute } from '../../app/router'
import { Button, EmptyState, Ghost, IconButton, Pill, Segmented, type TableColumn, type TableFilter } from '../../ui'
import { GhList } from '../github/lists'
import { Comments, IssueIcon, Labels, PullIcon } from '../github/rows'
import { ScopeNotice } from '../github/ScopeNotice'
import { usePages } from '../github/useRead'
import { choices, More, Row, visit } from './lists'
import { NOTIFICATIONS, WORK } from './samples'
import { accountAct, Problem, useAccountKey, useProjectOf, useSeen } from './shared'

/* What waits for the person in every repo: notifications, and the issues and pull requests that are theirs. */

/** Opens an issue or pull request where DevFlow can show it: beside its project. Any other opens on GitHub. */
export function useOpenWork() {
  const projectOf = useProjectOf()
  return (i: { repo: string; number: number | null; url: string }, pull: boolean) => {
    const project = projectOf(i.repo)
    if (project && i.number) navigate(projectHref(project, 'github'), { show: pull ? 'pulls' : 'issues', [pull ? 'pr' : 'issue']: String(i.number) })
    else visit(i.url)
  }
}

/* ── Notifications ── */

const ICONS: Record<string, typeof CircleDot> = { Issue: CircleDot, PullRequest: GitPullRequest, Release: Tag, Discussion: MessagesSquare, Commit: GitCommitHorizontal, CheckSuite: Workflow, WorkflowRun: Workflow, RepositoryVulnerabilityAlert: ShieldAlert, RepositoryDependabotAlertsThread: ShieldAlert }
/** Someone waits for an answer: these are said in colour. */
const ASKS: Record<string, string> = { review_requested: 'Review', mention: 'Mention', assign: 'Assigned', approval_requested: 'Approval', security_alert: 'Security' }
const reasonOf = (n: work.Notification) => work.REASONS[n.reason] ?? n.reason.replace(/_/g, ' ')

const noteColumns: TableColumn<work.Notification>[] = [
  { id: 'title', header: 'Title', hideable: false, card: 'title', sortValue: n => n.title.toLowerCase(), searchValue: n => `${n.title} ${n.repo} ${reasonOf(n)}`, cell: n => n.title },
  { id: 'updated', header: 'Updated', sortValue: n => new Date(n.at), searchValue: () => '', cell: n => ago(n.at) },
]

export function Notifications() {
  const all = useRoute().params.get('show') === 'all'
  const p = usePages(useAccountKey(all ? 'notifications-all' : 'notifications'), page => work.notifications(page, all))
  const seen = useSeen(all ? 'notifications-all' : 'notifications', p.loaded ? p.items : undefined, NOTIFICATIONS)
  // Gone from the screen at once; the list is read again behind it.
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set())
  const items = (p.loaded ? p.items : seen).filter(n => !gone.has(n.id))
  const open = useOpenWork()
  const filters = useMemo<TableFilter<work.Notification>[]>(() => [
    { id: 'repo', label: 'Repository', options: choices(items.map(n => n.repo)), value: n => n.repo }, { id: 'reason', label: 'Why', options: choices(items.map(reasonOf)), value: reasonOf },
  ], [items.length, p.loaded])
  const finish = async (n: work.Notification, name: 'read' | 'done' | 'mute') => {
    if (name !== 'read' || !all) setGone(g => new Set(g).add(n.id))
    const ok = name === 'mute' ? await accountAct('account.notification.mute', { id: n.id }) : await accountAct('account.notification.read', { ids: [n.id], done: name === 'done' })
    if (!ok) setGone(g => { const next = new Set(g); next.delete(n.id); return next })
  }
  const lead = <Segmented size="s" label="Show" value={all ? 'all' : 'unread'} onChange={v => setParam('show', v === 'all' ? 'all' : null)} options={[{ value: 'unread', label: 'Unread' }, { value: 'all', label: 'All' }]} />
  const row = (n: work.Notification) => {
    const Icon = ICONS[n.type] ?? CircleDot
    return (
      <Row key={n.id} icon={<Icon size={16} className={n.unread ? 'acc-unread' : 'gh'} />} label={`Open ${n.title}`} onOpen={() => { if (n.unread) void finish(n, 'read'); open(n, n.type === 'PullRequest') }}
        title={<><span className={n.unread ? undefined : 'muted'}>{n.title}</span>{ASKS[n.reason] && <Pill tone={n.reason === 'security_alert' ? 'red' : 'accent'}>{ASKS[n.reason]}</Pill>}</>} about={`${n.repo}${n.number ? ` #${n.number}` : ''} · ${reasonOf(n)}`}>
        <span className="acc-when">{ago(n.at)}</span>
        {n.unread && <IconButton small label={`Mark ${n.title} read`} onClick={() => void finish(n, 'read')}><Eye size={15} /></IconButton>}
        <IconButton small label={`Done with ${n.title}`} onClick={() => void finish(n, 'done')}><Check size={15} /></IconButton>
        <More<'open' | 'mute'> of={n.title} onPick={v => (v === 'open' ? visit(n.url) : void finish(n, 'mute'))} items={[
          { value: 'open', label: 'Open on GitHub', icon: <ExternalLink size={14} /> }, { value: 'mute', label: 'Mute this conversation', icon: <BellOff size={14} />, hint: 'Until someone mentions you' }]} />
      </Row>
    )
  }
  return <>
    <ScopeNotice scope="notifications" />
    {p.error && !p.items.length ? <Problem error={p.error} retry={p.retry} /> : <Ghost on={!p.loaded}>{!items.length
      ? p.loaded && <><div className="toolbar">{lead}</div><EmptyState art="approvals" title={all ? 'No notifications' : 'You’re all caught up'}>{all ? 'Reviews asked of you, mentions and answers show up here.' : 'New reviews, mentions and answers show up here.'}</EmptyState></>
      : <GhList id="notifications" projectId="account" noun={['notification', 'notifications']} items={items} columns={noteColumns} filters={filters} rowId={n => n.id} open={n => open(n, n.type === 'PullRequest')} lead={lead}
        actions={items.some(n => n.unread) && <Button small icon={<CheckCheck size={14} />} onClick={() => confirmAction('Mark every notification read?', 'Also those further down that aren’t loaded yet. They stay under All.', 'Mark all read', () => accountAct('account.notification.clear', {}))}>Mark all read</Button>}
        more={p.more ? { load: p.error ? p.retry : p.loadMore, loading: p.busy, failed: !!p.error } : null} icon={() => ({ icon: <CircleDot size={18} /> })} row={row} />}</Ghost>}
  </>
}

/* ── Issues and pull requests ── */

/** One issue or pull request of any repo. */
export function WorkRow({ item: i }: { item: work.WorkItem }) {
  const open = useOpenWork(), project = useProjectOf()(i.repo)
  return (
    <Row icon={i.pull ? <PullIcon pull={i} /> : <IssueIcon issue={i} />} label={`Open ${i.repo}#${i.number} ${i.title}`} onOpen={() => open(i, i.pull)}
      title={<>{i.title}{project && <Pill tone="accent">{project.name}</Pill>}</>} about={`${i.repo} #${i.number}${i.author ? ` · ${i.author}` : ''}`}>
      <Labels labels={i.labels} /><Comments count={i.comments} /><span className="acc-when">{ago(i.updatedAt)}</span>
      <IconButton small label={`Open ${i.repo}#${i.number} on GitHub`} onClick={() => visit(i.url)}><ExternalLink size={14} /></IconButton>
    </Row>
  )
}
const workColumns: TableColumn<work.WorkItem>[] = [
  { id: 'title', header: 'Title', hideable: false, card: 'title', sortValue: i => i.title.toLowerCase(), searchValue: i => `${i.title} ${i.repo} #${i.number} ${i.author} ${i.labels.map(l => l.name).join(' ')}`, cell: i => i.title },
  { id: 'updated', header: 'Updated', sortValue: i => new Date(i.updatedAt), searchValue: () => '', cell: i => ago(i.updatedAt) },
]
const NONE: Record<work.Role, string> = { created: 'you opened', assigned: 'assigned to you', review: 'waiting for your review', mentioned: 'that mention you' }

export function Work({ kind }: { kind: 'issue' | 'pr' }) {
  const params = useRoute().params, pulls = kind === 'pr', asked = params.get('show') as work.Role
  const role: work.Role = asked in work.ROLES && (pulls || asked !== 'review') ? asked : 'created'
  const state = params.get('state') === 'closed' ? 'closed' : 'open'
  const id = `${kind}-${role}-${state}`, noun = pulls ? 'pull request' : 'issue'
  const p = usePages(useAccountKey(id), page => work.mine(kind, role, state, page))
  const seen = useSeen(id, p.loaded ? p.items : undefined, WORK(pulls)), items = p.loaded ? p.items : seen
  const filters = useMemo<TableFilter<work.WorkItem>[]>(() => [
    { id: 'repo', label: 'Repository', options: choices(items.map(i => i.repo)), value: i => i.repo }, { id: 'label', label: 'Label', options: choices(items.flatMap(i => i.labels.map(l => l.name))), value: i => i.labels.map(l => l.name) },
  ], [items])
  return <>
    <div className="toolbar">
      <Segmented<work.Role> size="s" label="Which" value={role} onChange={v => setParam('show', v === 'created' ? null : v)} options={[
        { value: 'created', label: 'Created' }, { value: 'assigned', label: 'Assigned' }, ...(pulls ? [{ value: 'review' as const, label: 'Review requests' }] : []), { value: 'mentioned', label: 'Mentioned' }]} />
      <span className="page-spacer" />
      <Segmented<'open' | 'closed'> size="s" label="State" value={state} onChange={v => setParam('state', v === 'open' ? null : v)} options={[{ value: 'open', label: 'Open' }, { value: 'closed', label: 'Closed' }]} />
    </div>
    {p.error && !p.items.length ? <Problem error={p.error} retry={p.retry} /> : <Ghost key={id} on={!p.loaded}>{!items.length
      ? p.loaded && <EmptyState art="repo" title={`No ${state} ${noun}s ${NONE[role]}`}>From every repo you can see, not only your projects.</EmptyState>
      : <GhList id={`my-${kind}`} projectId="account" noun={[noun, `${noun}s`]} items={items} columns={workColumns} filters={filters} rowId={i => `${i.repo}#${i.number}`} open={i => visit(i.url)} pageKey={id}
        more={p.more ? { load: p.error ? p.retry : p.loadMore, loading: p.busy, failed: !!p.error } : null} icon={() => ({ icon: <CircleDot size={18} /> })} row={i => <WorkRow key={`${i.repo}#${i.number}`} item={i} />} />}</Ghost>}
  </>
}
