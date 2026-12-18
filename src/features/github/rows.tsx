import React from 'react'
import { CircleCheck, CircleDot, CircleSlash, CircleX, GitBranch, GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft, LoaderCircle, MessageSquare, Tag } from 'lucide-react'
import type { Release, RepoDetails } from '../../core/github/details'
import type { Branch, Commit, Issue, Pull, RepoSnapshot } from '../../core/github/repo'
import type { Project, Task } from '../../core/model/schemas'
import { taskKey } from '../../core/model/plan'
import { ago, plural } from '../../app/format'
import { setParam, setParams, useRoute } from '../../app/router'
import { Avatar, Pill, type Tone } from '../../ui'

/* One row per kind of thing on GitHub, the same in the summary and in the full lists. */

export function PullIcon({ pull: p, size = 16 }: { pull: Pick<Pull, 'state' | 'draft'>; size?: number }) {
  return p.state === 'merged' ? <GitMerge size={size} className="gh merged" aria-label="Merged" /> : p.state === 'closed' ? <GitPullRequestClosed size={size} className="gh closed" aria-label="Closed" />
    : p.draft ? <GitPullRequestDraft size={size} className="gh" aria-label="Draft" /> : <GitPullRequest size={size} className="gh open" aria-label="Open" />
}
export const IssueIcon = ({ issue: i, size = 16 }: { issue: { state: string; reason?: string | null }; size?: number }) =>
  i.state === 'open' ? <CircleDot size={size} className="gh open" aria-label="Open" /> : i.reason === 'not_planned' ? <CircleSlash size={size} className="gh" aria-label="Closed as not planned" /> : <CircleCheck size={size} className="gh merged" aria-label="Closed" />
/** `compact`: the icon alone, for lists where most rows have one. */
export function ChecksMark({ checks, compact }: { checks: Pull['checks']; compact?: boolean }) {
  if (!checks) return null
  const [kind, Icon, text] = checks === 'passing' ? ['ok', CircleCheck, 'Checks pass'] as const : checks === 'failing' ? ['bad', CircleX, 'Checks fail'] as const : ['', LoaderCircle, 'Checks running'] as const
  return <span className={`checks ${kind}`}><Icon size={compact ? 14 : 13} aria-hidden="true" />{compact ? <span className="visually-hidden">{text}</span> : text}</span>
}
export const REVIEW: Record<string, { text: string; tone: Tone }> = { approved: { text: 'Approved', tone: 'green' }, changes: { text: 'Changes asked', tone: 'amber' }, required: { text: 'Needs review', tone: undefined } }

/** Tasks that link to an issue or PR of this project's repo. */
export const linkedTasks = (tasks: Task[], project: Project, kind: 'issue' | 'pr', number: number) =>
  tasks.filter(t => t.links.some(l => l.kind === kind && l.ref === String(number) && l.repo.toLowerCase() === project.repo?.toLowerCase()))

const Keys = ({ tasks, project, kind, number }: { tasks: Task[]; project: Project; kind: 'issue' | 'pr'; number: number }) =>
  <>{linkedTasks(tasks, project, kind, number).map(t => <span key={t.id} className="key">{taskKey(t, project)}</span>)}</>

export const Labels = ({ labels }: { labels: Issue['labels'] }) => <>
  {labels.slice(0, 3).map(l => <span key={l.name} className="gh-label"><i style={{ background: `#${l.color}` }} />{l.name}</span>)}
  {labels.length > 3 && <span className="faint">+{labels.length - 3}</span>}
</>
export const Comments = ({ count }: { count: number }) => (count > 0 ? <span className="link-mark"><MessageSquare size={13} aria-hidden="true" />{count}<span className="visually-hidden">{count === 1 ? ' comment' : ' comments'}</span></span> : null)
export const DiffCount = ({ additions, deletions }: { additions: number; deletions: number }) => <span className="gh-diff"><span className="add">+{additions.toLocaleString()}</span> <span className="del">−{deletions.toLocaleString()}</span></span>

/** A commit's author. Only a real GitHub account gets a picture: a bare name could be anybody's. */
export function Author({ commit: c }: { commit: Commit }) {
  if (c.login) return <Avatar login={c.login} />
  return <span className="avatar" title={c.author ?? undefined}><span className="avatar-initials" aria-hidden="true">{(c.author ?? '?').slice(0, 2).toUpperCase()}</span></span>
}

/** A commit in a window (a compare, a pull request): opens its own. */
export const CommitLine = ({ commit: c }: { commit: Commit }) => (
  <div className="row gh-row commit-line">
    <button type="button" className="row-open" aria-label={`Open commit ${c.sha.slice(0, 7)}`} onClick={() => setParam('commit', c.sha)} />
    <Author commit={c} />
    <div className="gh-main"><span className="row-title">{c.message.split('\n')[0]}</span><span className="faint">{c.author ?? 'Someone'} · {ago(c.date)}</span></div>
    <div className="row-meta"><span className="key">{c.sha.slice(0, 7)}</span></div>
  </div>
)

export function PullRow({ pull: p, project, tasks }: { pull: Pull; project: Project; tasks: Task[] }) {
  const selected = useRoute().params.get('pr') === String(p.number)
  return (
    <div className="row gh-row" data-selected={selected}>
      <button className="row-open" aria-label={`Open pull request ${p.number}: ${p.title}`} onClick={() => setParam('pr', String(p.number))} />
      <PullIcon pull={p} />
      <div className="gh-main"><span className="row-title">{p.title}</span><span className="faint">#{p.number} by {p.author ?? 'someone'} · {p.head} → {p.base} · {ago(p.updatedAt)}</span></div>
      <div className="row-meta">
        <Keys tasks={tasks} project={project} kind="pr" number={p.number} /><Labels labels={p.labels ?? []} />
        {p.state === 'open' && <ChecksMark checks={p.checks} />}
        {p.state === 'open' && p.mergeable === false && <Pill tone="red">Conflicts</Pill>}
        {p.state === 'open' && p.review && <Pill tone={REVIEW[p.review].tone}>{REVIEW[p.review].text}</Pill>}
        <DiffCount additions={p.additions} deletions={p.deletions} /><Comments count={p.comments ?? 0} />
      </div>
    </div>
  )
}

export function IssueRow({ issue: i, project, tasks }: { issue: Issue; project: Project; tasks: Task[] }) {
  const selected = useRoute().params.get('issue') === String(i.number)
  return (
    <div className="row gh-row" data-selected={selected}>
      <button className="row-open" aria-label={`Open issue ${i.number}: ${i.title}`} onClick={() => setParam('issue', String(i.number))} />
      <IssueIcon issue={i} />
      <div className="gh-main"><span className="row-title">{i.title}</span><span className="faint">#{i.number} by {i.author ?? 'someone'} · {ago(i.updatedAt)}</span></div>
      <div className="row-meta">
        <Keys tasks={tasks} project={project} kind="issue" number={i.number} /><Labels labels={i.labels} /><Comments count={i.comments} />
        {i.assignees.length > 0 && <span className="avatars">{i.assignees.slice(0, 3).map(a => <Avatar key={a} login={a} />)}</span>}
      </div>
    </div>
  )
}

export function CommitRow({ commit: c, details }: { commit: Commit; details?: RepoDetails | null }) {
  const more = details?.commits[c.sha]
  return (
    <div className="row gh-row">
      <button type="button" className="row-open" aria-label={`Open commit ${c.sha.slice(0, 7)}: ${c.message.split('\n')[0]}`} onClick={() => setParam('commit', c.sha)} />
      <Author commit={c} />
      <div className="gh-main"><span className="row-title">{c.message.split('\n')[0]}</span><span className="faint">{c.author ?? 'Someone'} · {ago(c.date)}{more?.files ? ` · ${plural(more.files, 'file')}` : ''}</span></div>
      <div className="row-meta">{more && <DiffCount additions={more.additions} deletions={more.deletions} />}{more && <ChecksMark compact checks={more.checks} />}<span className="key">{c.sha.slice(0, 7)}</span></div>
    </div>
  )
}

export function BranchRow({ branch: b, snap, actions }: { branch: Branch; snap: RepoSnapshot; actions?: React.ReactNode }) {
  const isDefault = b.name === snap.defaultBranch
  const more = snap.details?.branches[b.name]
  const pull = isDefault ? undefined : snap.pulls.find(p => p.state === 'open' && p.head === b.name)
  return (
    <div className="row gh-row">
      {/* The default branch opens its code; any other, what it has that the default branch doesn't. */}
      <button type="button" className="row-open" aria-label={isDefault ? `Browse the code of ${b.name}` : `Compare ${b.name} with ${snap.defaultBranch}`}
        onClick={() => (isDefault ? setParams({ show: 'code', ref: b.name, path: null }) : setParam('compare', `${snap.defaultBranch}...${b.name}`))} />
      <GitBranch size={15} className="gh" aria-hidden="true" />
      <div className="gh-main"><span className="row-title mono">{b.name}</span><span className="faint">{b.date && `${ago(b.date)} · `}{b.message}</span></div>
      <div className="row-meta">
        {isDefault && <Pill outline>Default</Pill>}
        {pull && <span className="link-mark"><PullIcon pull={pull} size={13} />#{pull.number}</span>}
        {!isDefault && more && more.ahead !== null && more.behind !== null && <span>{more.ahead || more.behind ? [more.ahead && `${more.ahead.toLocaleString()} ahead`, more.behind && `${more.behind.toLocaleString()} behind`].filter(Boolean).join(', ') : `Same as ${snap.defaultBranch}`}</span>}
        {more && <ChecksMark compact checks={more.checks} />}
        {actions}
      </div>
    </div>
  )
}

export const ReleasePill = ({ release: r }: { release: Release }) =>
  r.draft ? <Pill outline>Draft</Pill> : r.latest ? <Pill tone="green">Latest</Pill> : r.prerelease ? <Pill tone="amber">Pre-release</Pill> : null

export const ReleaseRow = ({ release: r }: { release: Release }) => (
  <div className="row gh-row">
    <button type="button" className="row-open" aria-label={`Open release ${r.name}`} onClick={() => setParam('release', r.tag)} />
    <Tag size={15} className="gh" aria-hidden="true" />
    <div className="gh-main"><span className="row-title">{r.name}</span><span className="faint">{r.author && `${r.author} · `}{ago(r.at)}</span></div>
    <div className="row-meta"><ReleasePill release={r} />{r.tag !== r.name && <span className="key">{r.tag}</span>}</div>
  </div>
)
