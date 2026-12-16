import React, { useEffect } from 'react'
import { CalendarDays, CircleDot, ExternalLink, GitBranch, GitPullRequest, Github, KeyRound, MoreHorizontal, Palette, RefreshCw, SlidersHorizontal, Unplug, Workflow } from 'lucide-react'
import { isClosed, isReady, progressOf, rankReady } from '../../core/model/plan'
import { refreshRepo } from '../../core/github/automation'
import { StatusSelect } from '../statuses/status'
import type { Project } from '../../core/model/schemas'
import { Section } from '../../app/Shell'
import { EditableText } from '../../app/EditableText'
import { ago, plural } from '../../app/format'
import { act, projectHref, usePlan, useRecords, useSnapshot, useTasks } from '../../app/hooks'
import { confirmAction } from '../../app/FormDialog'
import { href } from '../../app/router'
import { Avatar, Button, ButtonLink, ColorField, IconButton, Menu, DateField, EmptyState, Select, Skeleton, Switch } from '../../ui'
import { MarkdownField } from '../tasks/TaskDetail'
import { TaskRow } from '../tasks/TaskRow'
import { NoteItem } from '../notes/NoteItem'
import { connectRepo } from './NewProject'
import { ProjectGoogle } from '../google/ProjectGoogle'

export const COLORS = ['#4f6ef7', '#7c5ce0', '#c24fa0', '#d9534f', '#c9822b', '#2f9e6b', '#1f93a8', '#5c6675']

/** Keep the repo fresh while someone looks at the project. */
export function useFreshRepo(project: Project) {
  const snap = useSnapshot(project.repo)
  useEffect(() => {
    if (snap === undefined || !project.repo) return
    if (!snap || Date.now() - Date.parse(snap.at) > 5 * 60_000) refreshRepo(project).catch(() => {})
  }, [project.id, project.repo, snap === undefined])
  return snap
}

/** Where the project stands and what to do next. */
export function Overview({ project }: { project: Project }) {
  const data = usePlan(project.id)
  const all = useTasks()
  const pinned = useRecords('note', n => n.projectId === project.id && n.pinned && n.kind !== 'handoff', [project.id])
  const snap = useFreshRepo(project)
  if (!data || !all) return <Skeleton />
  const update = (patch: Partial<Project>) => act('project.update', { id: project.id, ...patch }, { quiet: true })
  const progress = progressOf(data.tasks)
  const doing = data.tasks.filter(t => t.status === 'In Progress' || t.status === 'In Review').sort((a, b) => a.status.localeCompare(b.status) || a.order - b.order)
  const parents = new Set(data.tasks.filter(t => !isClosed(t)).map(t => t.parentId))
  const next = rankReady(data.tasks.filter(t => isReady(t, all.byId) && !parents.has(t.id)), data.milestones, data.phases).slice(0, 5)
  const open = data.tasks.filter(t => !isClosed(t)).length
  const pulls = snap?.pulls.filter(p => p.state === 'open') ?? []

  return (
    <div className="overview">
      <div className="stack">
        <header className="goal-block">
          <EditableText className="goal" value={project.goal} label="Goal" placeholder="Write the goal: what is this for, and when is it done?" onSave={goal => update({ goal })} />
          {data.tasks.length > 0 && <div className="goal-progress"><progress max={100} value={progress.percent} aria-label="Project progress" /><p><strong>{progress.percent}%</strong> done · {plural(open, 'open task')}</p></div>}
        </header>

        {data.plan.length > 0 && (
          <ol className="phase-strip" aria-label="Phases">
            {data.plan.map(({ phase, progress: p, milestones }) => {
              const done = milestones.length > 0 && milestones.every(m => m.state === 'done')
              const active = !done && milestones.some(m => m.state === 'active' || m.state === 'late' || m.state === 'done')
              return <li key={phase?.id ?? 'none'} data-state={done ? 'done' : active ? 'active' : 'upcoming'}><a href={href(projectHref(project, 'roadmap'))}><strong>{phase?.title ?? 'No phase'}</strong><span>{milestones.filter(m => m.state === 'done').length} of {plural(milestones.length, 'milestone')}</span><progress max={100} value={p.percent} aria-label={`${phase?.title ?? 'No phase'} progress`} /></a></li>
            })}
          </ol>
        )}

        {doing.length > 0 && <Section title="In progress" count={doing.length}><div className="rows">{doing.map(t => <TaskRow key={t.id} task={t} project={project} byId={all.byId} />)}</div></Section>}
        {next.length > 0 && <Section title="Up next" actions={<ButtonLink size="s" variant="quiet" href={href(projectHref(project, 'tasks'))}>All tasks</ButtonLink>}><div className="rows">{next.map(t => <TaskRow key={t.id} task={t} project={project} byId={all.byId} showStatus={false} />)}</div></Section>}
        {!data.tasks.length && !data.plan.length && (
          <EmptyState compact art="roadmap" title="Start with a plan" actions={<ButtonLink variant="primary" href={href(projectHref(project, 'roadmap'))}>Build the roadmap</ButtonLink>}>
            Break the goal into phases, milestones and tasks, or ask your agent: “plan {project.name} in DevFlow”.</EmptyState>
        )}
        <ProjectGoogle project={project} />
        {!!pinned?.length && <Section title="Pinned notes"><div className="note-list">{pinned.sort((a, b) => b.id.localeCompare(a.id)).map(n => <NoteItem key={n.id} note={n} project={project} task={n.taskId ? all.byId.get(n.taskId) : null} />)}</div></Section>}
        <MarkdownField value={project.description} label="About" placeholder="Background, links, how to run it…" onSave={description => update({ description })} />
      </div>

      <aside className="stack" aria-label="Project details">
        <section className="card side-card">
          <header className="side-head"><Github size={15} /><h2>GitHub</h2>
            {project.repo && <Menu label="GitHub actions" placement="bottom-end" onPick={v => (v === 'open' ? window.open(`https://github.com/${project.repo}`, '_blank', 'noopener') : v === 'read' ? refreshRepo(project) : confirmAction(`Disconnect ${project.repo}?`, 'Tasks keep their links, but stop following the repo. Nothing changes on GitHub.', 'Disconnect', () => act('project.update', { id: project.id, repo: null })))}
              items={[{ value: 'open', label: 'Open on GitHub', icon: <ExternalLink size={14} /> }, { value: 'read', label: 'Read the repo now', icon: <RefreshCw size={14} /> }, 'divider', { value: 'disconnect', label: 'Disconnect repo…', icon: <Unplug size={14} />, danger: true }]}
              trigger={p => <IconButton small label="GitHub actions" {...p}><MoreHorizontal size={15} /></IconButton>} />}
          </header>
          {!project.repo ? <><p className="muted">Connect a repo to see its issues, pull requests and commits here, and to let tasks follow them.</p><Button icon={<GitBranch size={14} />} onClick={() => connectRepo(project)}>Connect a repo</Button></> : (
            <>
              <a className="repo-chip" href={`https://github.com/${project.repo}`} target="_blank" rel="noreferrer">
                <Avatar login={project.repo.split('/')[0]} /><span><span className="faint">{project.repo.split('/')[0]} /</span> {project.repo.split('/')[1]}</span><ExternalLink size={13} className="faint" />
              </a>
              {snap?.error && <p className="notice amber">{snap.error}</p>}
              {snap ? <>
                <div className="repo-stats">
                  <a href={href(projectHref(project, 'github'), { show: 'pulls' })}><strong>{snap.openPulls}</strong><span><GitPullRequest size={13} />Pull {snap.openPulls === 1 ? 'request' : 'requests'}</span>{pulls.some(p => p.checks === 'failing') && <em className="late">Checks failing</em>}</a>
                  <a href={href(projectHref(project, 'github'), { show: 'issues' })}><strong>{snap.openIssues}</strong><span><CircleDot size={13} />Open {snap.openIssues === 1 ? 'issue' : 'issues'}</span></a>
                </div>
                {snap.commits[0] && <a className="last-commit" href={snap.commits[0].url} target="_blank" rel="noreferrer">
                  <span className="side-label">Latest commit</span>
                  <span className="last-commit-msg">{snap.commits[0].message.split('\n')[0]}</span>
                  <span className="last-commit-by"><Avatar login={snap.commits[0].author && !snap.commits[0].author.includes(' ') ? snap.commits[0].author : null} />{snap.commits[0].author} · {ago(snap.commits[0].date)}</span>
                </a>}
              </> : <Skeleton rows={2} />}
              <div className="side-switch"><Workflow size={14} /><div><strong>Follow GitHub</strong><p className="muted">Branches, pull requests and closed issues move their tasks.</p></div>
                <Switch label="Follow GitHub" checked={project.automation} onChange={automation => update({ automation })} /></div>
            </>
          )}
        </section>
        <section className="card side-card">
          <header className="side-head"><SlidersHorizontal size={15} /><h2>Details</h2></header>
          <dl className="props side-props">
            <dt><CircleDot size={13} />Status</dt><dd><StatusSelect record={project} of="project" onChange={update} /></dd>
            <dt><CalendarDays size={13} />Target</dt><dd><DateField className="prop-date" label="Target date" placeholder="No date" value={project.targetDate} onChange={targetDate => update({ targetDate })} /></dd>
            <dt><Palette size={13} />Colour</dt><dd><ColorField compact label="Project colour" value={project.color ?? COLORS[0]} swatches={COLORS} onChange={color => update({ color })} /></dd>
            <dt><KeyRound size={13} />Key</dt><dd><span className="prop-text key" title={`Tasks are numbered with it, like ${project.key}-1`}>{project.key}</span></dd>
          </dl>
        </section>
      </aside>
    </div>
  )
}
