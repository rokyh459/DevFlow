import React, { useEffect } from 'react'
import { ArrowLeftRight, CircleDot, ExternalLink, Flag, GitPullRequest, Github, MoreHorizontal, RefreshCw, Unplug, Workflow } from 'lucide-react'
import { isClosed, isReady, progressOf, rankReady, weightOf } from '../../core/model/plan'
import { refreshRepo } from '../../core/github/automation'
import { StatusLabel, StatusSelect } from '../statuses/status'
import type { Project, Task } from '../../core/model/schemas'
import { EditableText } from '../../app/EditableText'
import { doneToday, ago, dueLabel, plural } from '../../app/format'
import { act, projectHref, usePlan, useRecords, useSnapshot, useTasks } from '../../app/hooks'
import { confirmAction } from '../../app/FormDialog'
import { href, setParam } from '../../app/router'
import { Avatar, Button, ButtonLink, Card, CardHeader, Ghost, IconButton, Menu, DateField, EmptyState, Pill, useGhosted } from '../../ui'
import { ListCard, ListItem } from '../home/cards'
import { MarkdownField } from '../tasks/TaskDetail'
import { TaskRow } from '../tasks/TaskRow'
import { NoteItem } from '../notes/NoteItem'
import { ProjectGoogle } from '../google/ProjectGoogle'
import { SNAP } from '../../app/samples'
import { connectRepo } from './NewProject'

export const COLORS = ['#4f6ef7', '#7c5ce0', '#c24fa0', '#d9534f', '#c9822b', '#2f9e6b', '#1f93a8', '#5c6675']

/** Keep the repo fresh while someone looks at the project. */
export function useFreshRepo(project: Project) {
  const snap = useSnapshot(project.repo), ghosted = useGhosted()
  useEffect(() => {
    if (snap === undefined || !project.repo || ghosted) return
    if (!snap || Date.now() - Date.parse(snap.at) > 5 * 60_000) refreshRepo(project).catch(() => {})
  }, [project.id, project.repo, snap === undefined])
  return snap
}

/**
 * Where the project stands and what to do next. Only what there is something to say about: an empty part isn't shown,
 * and what is set once (name, colour, about) is under Edit project in the page's menu.
 */
export function Overview({ project }: { project: Project }) {
  const data = usePlan(project.id)
  const all = useTasks()
  const pinned = useRecords('note', n => n.projectId === project.id && n.pinned && n.kind !== 'handoff', [project.id])
  const snap = useFreshRepo(project)
  if (!data || !all) return <Ghost><Overview project={project} /></Ghost>
  const update = (patch: Partial<Project>) => act('project.update', { id: project.id, ...patch }, { quiet: true })
  const doing = data.tasks.filter(t => t.status === 'In Progress' || t.status === 'In Review').sort((a, b) => a.status.localeCompare(b.status) || a.order - b.order)
  const done = doneToday(data.tasks)
  const parents = new Set(data.tasks.filter(t => !isClosed(t)).map(t => t.parentId))
  const next = rankReady(data.tasks.filter(t => isReady(t, all.byId) && !parents.has(t.id)), data.milestones, data.phases).slice(0, 5)
  const milestones = data.plan.flatMap(p => p.milestones.map(m => ({ ...m, phase: p.phase })))
  const ahead = milestones.filter(m => m.state !== 'done')
  const aside = !!project.repo || !!pinned?.length
  const empty = !data.tasks.length && !data.plan.length
  const tasks = { label: 'All tasks', href: href(projectHref(project, 'tasks')) }

  return (
    <Ghost on={false}><div className="overview" data-aside={aside || undefined}>
      <div className="stack">
        <EditableText className="goal" value={project.goal} label="Goal" placeholder="Add a goal" onSave={goal => update({ goal })} />
        {empty ? (
          <EmptyState compact art="roadmap" title="Start with a plan" actions={<><ButtonLink variant="primary" href={href(projectHref(project, 'roadmap'))}>Build the roadmap</ButtonLink>
            {!project.repo && <Button icon={<Github size={14} />} onClick={() => connectRepo(project)}>Connect a repo</Button>}</>}>
            Add phases and tasks, or ask your agent: “plan {project.name} in DevFlow”.</EmptyState>
        ) : <Standing project={project} tasks={data.tasks} update={update} />}

        {doing.length > 0 && <ListCard title="In progress" count={doing.length} all={next.length ? undefined : tasks}>{doing.map(t => <TaskRow key={t.id} task={t} project={project} byId={all.byId} />)}</ListCard>}
        {done.length > 0 && <ListCard title="Done today" count={done.length}>
          {done.map(t => <TaskRow key={t.id} task={t} project={project} byId={all.byId} showStatus={false} />)}</ListCard>}
        {next.length > 0 && <ListCard title="Up next" all={tasks}>{next.map(t => <TaskRow key={t.id} task={t} project={project} byId={all.byId} showStatus={false} />)}</ListCard>}
        {ahead.length > 0 && (
          <ListCard title="Milestones" all={{ label: 'Roadmap', href: href(projectHref(project, 'roadmap')) }}>
            {ahead.slice(0, 3).map(({ milestone: m, phase, progress: p, state }) => {
              const due = dueLabel(m.targetDate)
              return <ListItem key={m.id} sign={<Flag size={16} />} tone={state === 'late' ? 'red' : state === 'active' ? 'accent' : undefined} title={m.title} label={`Open milestone ${m.title}`} onOpen={() => setParam('milestone', m.id)}
                sub={[phase?.title, p.total ? `${p.done} of ${plural(p.total, 'task')} done` : 'No tasks yet'].filter(Boolean).join(' · ')}
                end={due && (due.tone ? <Pill tone={due.tone}>{due.text}</Pill> : <span>{due.text}</span>)} />
            })}
          </ListCard>
        )}
        <ProjectGoogle project={project} />
        {project.description && <MarkdownField value={project.description} label="About" placeholder="Background, links, how to run it…" onSave={description => update({ description })} />}
      </div>

      {aside && <aside className="stack" aria-label="GitHub and pinned notes">
        {project.repo && <RepoCard project={project} repo={project.repo} snap={snap} update={update} />}
        {!!pinned?.length && <div className="note-list">{pinned.sort((a, b) => b.id.localeCompare(a.id)).map(n => <NoteItem key={n.id} note={n} project={project} task={n.taskId ? all.byId.get(n.taskId) : null} />)}</div>}
      </aside>}
    </div></Ghost>
  )
}

type Update = (patch: Partial<Project>) => unknown

/** How much is done, in one bar, with what goes with it: the project's status, its date, and a repo while it has none. */
export function Standing({ project, tasks, update }: { project: Project; tasks: Task[]; /** Without it, only to read. */ update?: Update }) {
  const { percent, done, total } = progressOf(tasks)
  const ids = new Set(tasks.map(t => t.id))
  const top = tasks.filter(t => t.status !== 'Cancelled' && (!t.parentId || !ids.has(t.parentId)))
  const doing = top.filter(t => t.status === 'In Progress' || t.status === 'In Review')
  const weight = (list: Task[]) => list.reduce((n, t) => n + weightOf(t), 0)
  const todo = total - done - doing.length
  return (
    <Card className="standing">
      <header>
        <p><strong>{percent}%</strong> done</p>
        {update ? <div className="standing-set">
          {!project.repo && <Button size="s" variant="ghost" icon={<Github size={14} />} onClick={() => connectRepo(project)}>Connect a repo</Button>}
          <StatusSelect record={project} of="project" size="s" variant="ghost" onChange={update} />
          <DateField size="s" variant="ghost" label="Target date" placeholder="Target date" value={project.targetDate} onChange={targetDate => update({ targetDate })} />
        </div> : <StatusLabel record={project} />}
      </header>
      {total > 0 && <>
        <div className="project-bar" role="img" aria-label={`${done} done, ${doing.length} in progress, ${todo} to do`}>
          {percent > 0 && <span data-part="done" style={{ width: `${percent}%` }} />}
          {doing.length > 0 && <span data-part="doing" style={{ width: `${Math.min(100 - percent, (weight(doing) / weight(top)) * 100)}%` }} />}
        </div>
        <ul className="project-legend">
          {done > 0 && <li data-part="done">{done} done</li>}{doing.length > 0 && <li data-part="doing">{doing.length} in progress</li>}{todo > 0 && <li data-part="todo">{todo} to do</li>}
        </ul>
      </>}
    </Card>
  )
}

/** The repo in short: what waits there, and the last thing that happened. */
function RepoCard({ project, repo, snap: read, update }: { project: Project; repo: string; snap: ReturnType<typeof useSnapshot>; update: Update }) {
  const snap = read ?? SNAP
  const failing = snap.pulls.some(p => p.state === 'open' && p.checks === 'failing')
  const commit = snap.commits[0]
  const pick = (v: string) => (v === 'open' ? window.open(`https://github.com/${repo}`, '_blank', 'noopener') : v === 'read' ? refreshRepo(project) : v === 'follow' ? update({ automation: !project.automation }) : v === 'change' ? connectRepo(project)
    : confirmAction(`Disconnect ${repo}?`, 'Tasks keep their links. Nothing changes on GitHub.', 'Disconnect', () => act('project.update', { id: project.id, repo: null })))
  return (
    <Card className="home-list repo-card">
      <CardHeader title={<><Github size={15} aria-hidden="true" /><span title={repo}>{repo.split('/')[1]}</span></>} actions={
        <Menu label="GitHub actions" placement="bottom-end" onPick={pick} items={[{ value: 'open', label: 'Open on GitHub', icon: <ExternalLink size={14} /> }, { value: 'read', label: 'Read the repo now', icon: <RefreshCw size={14} /> },
          { value: 'follow', label: 'Follow GitHub', icon: <Workflow size={14} />, checked: project.automation, hint: 'Moves tasks' }, 'divider', { value: 'change', label: 'Connect a different repo…', icon: <ArrowLeftRight size={14} /> }, { value: 'disconnect', label: 'Disconnect repo…', icon: <Unplug size={14} />, danger: true }]}
          trigger={p => <IconButton small label="GitHub actions" {...p}><MoreHorizontal size={15} /></IconButton>} />} />
      {snap.error && <p className="notice amber">{snap.error}</p>}
      <Ghost on={!read}><div className="rows">
        <ListItem sign={<GitPullRequest size={16} />} tone={failing ? 'red' : undefined} title={plural(snap.openPulls, 'pull request')} sub={failing ? 'Checks failing' : undefined} label="Open the pull requests" to={href(projectHref(project, 'github'), { show: 'pulls' })} />
        <ListItem sign={<CircleDot size={16} />} title={plural(snap.openIssues, 'open issue')} label="Open the issues" to={href(projectHref(project, 'github'), { show: 'issues' })} />
        {commit && <ListItem sign={<Avatar login={commit.author && !commit.author.includes(' ') ? commit.author : null} name={commit.author ?? 'Someone'} />} title={commit.message.split('\n')[0]} sub={`${commit.author} · ${ago(commit.date)}`} label="Open the latest commit on GitHub" to={commit.url} />}
      </div></Ghost>
    </Card>
  )
}
