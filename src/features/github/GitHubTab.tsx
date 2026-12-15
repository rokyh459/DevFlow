import React, { useState } from 'react'
import { CircleCheck, CircleDot, CircleSlash, CircleX, GitBranch, GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft, LoaderCircle, MessageSquare, Plus, TriangleAlert } from 'lucide-react'
import type { Issue, Pull } from '../../core/github/repo'
import type { Project, Task } from '../../core/model/schemas'
import { taskKey } from '../../core/model/plan'
import { ago, plural, useNow } from '../../app/format'
import { repoAct, useTasks } from '../../app/hooks'
import { openForm } from '../../app/FormDialog'
import { setParam, useRoute } from '../../app/router'
import { Avatar, Button, EmptyState, Pill, SearchField, Segmented, Skeleton, Switch, type Tone } from '../../ui'
import { Markdown } from '../../ui/Markdown'
import { connectRepo } from '../projects/NewProject'
import { useFreshRepo } from '../projects/Overview'

export function PullIcon({ pull: p, size = 16 }: { pull: Pull; size?: number }) {
  return p.state === 'merged' ? <GitMerge size={size} className="gh merged" aria-label="Merged" /> : p.state === 'closed' ? <GitPullRequestClosed size={size} className="gh closed" aria-label="Closed" />
    : p.draft ? <GitPullRequestDraft size={size} className="gh" aria-label="Draft" /> : <GitPullRequest size={size} className="gh open" aria-label="Open" />
}
export const IssueIcon = ({ issue: i, size = 16 }: { issue: Issue; size?: number }) =>
  i.state === 'open' ? <CircleDot size={size} className="gh open" aria-label="Open" /> : i.reason === 'not_planned' ? <CircleSlash size={size} className="gh" aria-label="Closed as not planned" /> : <CircleCheck size={size} className="gh merged" aria-label="Closed" />
export function ChecksMark({ checks }: { checks: Pull['checks'] }) {
  if (!checks) return null
  return checks === 'passing' ? <span className="checks ok"><CircleCheck size={13} />Checks pass</span> : checks === 'failing' ? <span className="checks bad"><CircleX size={13} />Checks fail</span> : <span className="checks"><LoaderCircle size={13} />Checks running</span>
}
export const REVIEW: Record<string, { text: string; tone: Tone }> = { approved: { text: 'Approved', tone: 'green' }, changes: { text: 'Changes asked', tone: 'amber' }, required: { text: 'Needs review', tone: undefined } }

/** Tasks that link to an issue or PR of this project's repo. */
export const linkedTasks = (tasks: Task[], project: Project, kind: 'issue' | 'pr', number: number) =>
  tasks.filter(t => t.links.some(l => l.kind === kind && l.ref === String(number) && l.repo.toLowerCase() === project.repo?.toLowerCase()))

type View = 'pulls' | 'issues' | 'commits' | 'branches' | 'readme'
const VIEWS: View[] = ['pulls', 'issues', 'commits', 'branches', 'readme']

export function GitHubTab({ project }: { project: Project }) {
  const snap = useFreshRepo(project)
  const tasks = useTasks()?.list.filter(t => t.projectId === project.id) ?? []
  const route = useRoute()
  const view = VIEWS.find(v => v === route.params.get('show')) ?? 'pulls'
  const selected = route.params
  const [search, setSearch] = useState('')
  const [closed, setClosed] = useState(false)
  useNow(60_000)
  if (!project.repo) {
    return <EmptyState icon={<GitBranch size={18} />} title="No repo connected" actions={<Button variant="primary" icon={<GitBranch size={14} />} onClick={() => connectRepo(project)}>Connect a repo</Button>}>
      With a repo, its issues, pull requests, commits and checks show up here, and tasks move along with their branches.</EmptyState>
  }
  if (snap === undefined) return null
  if (!snap) return <Skeleton rows={6} />
  const words = search.trim().toLowerCase().replace(/^#/, '')
  const match = (...s: (string | number | null)[]) => !words || s.join(' ').toLowerCase().includes(words)
  const marks = (kind: 'issue' | 'pr', n: number) => linkedTasks(tasks, project, kind, n).map(t => <span key={t.id} className="key">{taskKey(t, project)}</span>)
  const newIssue = () => openForm({
    title: 'New issue', description: `Opens on ${project.repo} right away.`, submitLabel: 'Open issue',
    fields: [{ key: 'title', label: 'Title', required: true }, { key: 'body', label: 'Description', type: 'textarea' }],
    onSubmit: async v => { if (!(await repoAct('issue.open', { projectId: project.id, title: v.title, body: v.body }))) return 'GitHub didn’t accept it.' },
  })
  const pulls = snap.pulls.filter(p => (closed || p.state === 'open') && match(p.number, p.title, p.head, p.author))
  const issues = snap.issues.filter(i => (closed || i.state === 'open') && match(i.number, i.title, i.author, ...i.labels.map(l => l.name)))
  const commits = snap.commits.filter(c => match(c.message, c.author, c.sha))
  const branches = snap.branches.filter(b => match(b.name, b.message))
  const none = (what: string) => <EmptyState icon={<CircleCheck size={18} />} title={words ? `No ${what} match` : closed ? `No ${what}` : `No open ${what}`} />

  return (
    <div className="stack">
      <p className="repo-line">
        <a className="mono" href={snap.url} target="_blank" rel="noreferrer">{snap.repo}</a>
        {[snap.private ? 'Private' : 'Public', snap.language?.name, snap.license, snap.stars ? plural(snap.stars, 'star') : null, snap.archived ? 'Archived' : null].filter(Boolean).join(' · ')}
        <span className="faint">checked {ago(snap.at)}</span>
      </p>
      {snap.error && <p className="notice amber"><TriangleAlert size={15} /><span>GitHub couldn’t be read just now, so this may be out of date. {snap.error}</span></p>}
      <div className="toolbar">
        <Segmented<View> size="s" label="Show" value={view} onChange={v => setParam('show', v)} options={[
          { value: 'pulls', label: `Pull requests ${snap.openPulls || ''}` }, { value: 'issues', label: `Issues ${snap.openIssues || ''}` }, { value: 'commits', label: 'Commits' }, { value: 'branches', label: 'Branches' }, { value: 'readme', label: 'README' }]} />
        {view !== 'readme' && <SearchField wrapperClassName="toolbar-search" value={search} onChange={setSearch} placeholder="Find…" aria-label={`Find in ${view}`} />}
        {(view === 'pulls' || view === 'issues') && <Switch label="Show closed" checked={closed} onChange={setClosed}>Closed too</Switch>}
        <span className="page-spacer" />
        {view === 'issues' && <Button small icon={<Plus size={14} />} onClick={newIssue}>New issue</Button>}
      </div>

      {view === 'pulls' ? (pulls.length ? <div className="rows">{pulls.map(p => (
        <div key={p.number} className="row gh-row" data-selected={selected.get('pr') === String(p.number)}>
          <button className="row-open" aria-label={`Open pull request ${p.number}: ${p.title}`} onClick={() => setParam('pr', String(p.number))} />
          <PullIcon pull={p} />
          <div className="gh-main"><span className="row-title">{p.title}</span><span className="faint">#{p.number} by {p.author ?? 'someone'} · {p.head} · {ago(p.updatedAt)}</span></div>
          <div className="row-meta">{marks('pr', p.number)}{p.state === 'open' && <ChecksMark checks={p.checks} />}{p.state === 'open' && p.review && <Pill tone={REVIEW[p.review].tone}>{REVIEW[p.review].text}</Pill>}</div>
        </div>))}</div> : none('pull requests'))
        : view === 'issues' ? (issues.length ? <div className="rows">{issues.map(i => (
          <div key={i.number} className="row gh-row" data-selected={selected.get('issue') === String(i.number)}>
            <button className="row-open" aria-label={`Open issue ${i.number}: ${i.title}`} onClick={() => setParam('issue', String(i.number))} />
            <IssueIcon issue={i} />
            <div className="gh-main"><span className="row-title">{i.title}</span><span className="faint">#{i.number} by {i.author ?? 'someone'} · {ago(i.updatedAt)}{i.labels.length > 0 && ` · ${i.labels.map(l => l.name).join(', ')}`}</span></div>
            <div className="row-meta">{marks('issue', i.number)}{i.comments > 0 && <span className="link-mark"><MessageSquare size={13} />{i.comments}</span>}{i.assignees.length > 0 && <span className="avatars">{i.assignees.slice(0, 3).map(a => <Avatar key={a} login={a} />)}</span>}</div>
          </div>))}</div> : none('issues'))
          : view === 'commits' ? (commits.length ? <div className="rows">{commits.map(c => (
            <div key={c.sha} className="row gh-row"><a className="row-open" href={c.url} target="_blank" rel="noreferrer" aria-label={`Open commit ${c.sha.slice(0, 7)} on GitHub`} />
              <Avatar login={c.author && !c.author.includes(' ') ? c.author : null} /><div className="row-main"><span className="row-title">{c.message.split('\n')[0]}</span></div>
              <div className="row-meta"><span className="hide-narrow">{c.author}</span><span>{ago(c.date)}</span><span className="key">{c.sha.slice(0, 7)}</span></div></div>))}</div> : none('commits'))
            : view === 'branches' ? (branches.length ? <div className="rows">{branches.map(b => (
              <div key={b.name} className="row gh-row"><a className="row-open" href={`${snap.url}/tree/${b.name}`} target="_blank" rel="noreferrer" aria-label={`Open branch ${b.name} on GitHub`} />
                <GitBranch size={15} className="gh" /><div className="gh-main"><span className="row-title mono">{b.name}</span><span className="faint">{b.message}</span></div>
                <div className="row-meta">{b.name === snap.defaultBranch && <Pill outline>Default</Pill>}{b.date && <span>{ago(b.date)}</span>}</div></div>))}</div> : none('branches'))
              : snap.readme ? <div className="card readme"><Markdown source={snap.readme} /></div> : <EmptyState icon={<GitBranch size={18} />} title="No README">This repo has no README.md on its default branch.</EmptyState>}
    </div>
  )
}
