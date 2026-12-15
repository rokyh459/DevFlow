import React, { useEffect } from 'react'
import { CalendarDays, CircleDot, GitBranch, GitPullRequest, KeyRound, Palette, Target, Unplug, Workflow } from 'lucide-react'
import { isClosed, isReady, progressOf, rankReady } from '../../core/model/plan'
import { refreshRepo } from '../../core/github/automation'
import { PROJECT_STATUS, type Project } from '../../core/model/schemas'
import { Section } from '../../app/Shell'
import { EditableText } from '../../app/EditableText'
import { ago, plural } from '../../app/format'
import { act, projectHref, usePlan, useRecords, useSnapshot, useTasks } from '../../app/hooks'
import { confirmAction } from '../../app/FormDialog'
import { href } from '../../app/router'
import { Button, ButtonLink, ColorField, DateField, EmptyState, Select, Skeleton, Switch } from '../../ui'
import { MarkdownField } from '../tasks/TaskDetail'
import { TaskRow } from '../tasks/TaskRow'
import { NoteItem } from '../notes/NoteItem'
import { connectRepo } from './NewProject'
import { Progress } from './Projects'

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
  const pinned = useRecords('note', n => n.projectId === project.id && n.pinned, [project.id])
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
          <EditableText className="goal" value={project.goal} label="Goal" placeholder="What is this project for, and when has it succeeded?" onSave={goal => update({ goal })} />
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
          <EmptyState icon={<Target size={18} />} title="Start with a plan" actions={<ButtonLink variant="primary" href={href(projectHref(project, 'roadmap'))}>Build the roadmap</ButtonLink>}>
            Break the goal into phases, milestones and tasks, or ask your agent: “plan {project.name} in DevFlow”.</EmptyState>
        )}
        {!!pinned?.length && <Section title="Pinned notes"><div className="note-list">{pinned.sort((a, b) => b.id.localeCompare(a.id)).map(n => <NoteItem key={n.id} note={n} project={project} task={n.taskId ? all.byId.get(n.taskId) : null} />)}</div></Section>}
        <MarkdownField value={project.description} label="About" placeholder="Background, links, how to run it…" onSave={description => update({ description })} />
      </div>

      <aside className="stack" aria-label="Project details">
        <section className="card side-card">
          <h2>GitHub</h2>
          {!project.repo ? <><p className="muted">Connect a repo to see its issues, pull requests and commits here, and to let tasks follow them.</p><Button icon={<GitBranch size={14} />} onClick={() => connectRepo(project)}>Connect a repo</Button></> : (
            <>
              <a className="repo-name mono" href={`https://github.com/${project.repo}`} target="_blank" rel="noreferrer">{project.repo}</a>
              {snap?.error && <p className="notice amber">{snap.error}</p>}
              {snap ? <ul className="repo-facts">
                <li><a href={href(projectHref(project, 'github'), { show: 'pulls' })}><GitPullRequest size={14} /><strong>{snap.openPulls}</strong> open pull {snap.openPulls === 1 ? 'request' : 'requests'}</a>{pulls.some(p => p.checks === 'failing') && <span className="late">checks failing</span>}</li>
                <li><a href={href(projectHref(project, 'github'), { show: 'issues' })}><CircleDot size={14} /><strong>{snap.openIssues}</strong> open {snap.openIssues === 1 ? 'issue' : 'issues'}</a></li>
                {snap.commits[0] && <li className="last-commit"><span>{snap.commits[0].message.split('\n')[0]}</span><span className="faint">{snap.commits[0].author} · {ago(snap.commits[0].date)}</span></li>}
              </ul> : <Skeleton rows={2} />}
            </>
          )}
        </section>
        <section className="card side-card">
          <h2>Details</h2>
          <dl className="props">
            <dt><CircleDot size={13} />Status</dt><dd><Select label="Status" value={project.status} options={PROJECT_STATUS} onChange={v => v && update({ status: v })} /></dd>
            <dt><CalendarDays size={13} />Target</dt><dd><DateField wrapperClassName="prop-date" aria-label="Target date" value={project.targetDate ?? ''} onChange={e => update({ targetDate: e.target.value || null })} /></dd>
            <dt><Palette size={13} />Colour</dt><dd><ColorField label="Project colour" value={project.color ?? COLORS[0]} swatches={COLORS} onChange={color => update({ color })} /></dd>
            <dt><KeyRound size={13} />Key</dt><dd><span className="key">{project.key}</span></dd>
          </dl>
          {project.repo && <>
            <div className="side-switch"><Workflow size={14} /><div><strong>Follow GitHub</strong><p className="muted">Branches, pull requests and closed issues move their tasks.</p></div>
              <Switch label="Follow GitHub" checked={project.automation} onChange={automation => update({ automation })} /></div>
            <Button small variant="quiet" icon={<Unplug size={13} />} onClick={() => confirmAction(`Disconnect ${project.repo}?`, 'Tasks keep their links, but stop following the repo. Nothing changes on GitHub.', 'Disconnect', () => act('project.update', { id: project.id, repo: null }))}>Disconnect repo</Button>
          </>}
        </section>
      </aside>
    </div>
  )
}
