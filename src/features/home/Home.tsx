import React from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Flag, Home as HomeIcon, Plus } from 'lucide-react'
import { db } from '../../database/db'
import { activeClaim, isClosed, isReady, rankReady } from '../../core/model/plan'
import { Page, Section } from '../../app/Shell'
import { ago, dueLabel, useAuth } from '../../app/format'
import { projectHref, useProjects, useRecords, useTasks } from '../../app/hooks'
import { href } from '../../app/router'
import { Button, ButtonLink, EmptyState, Pill, Skeleton } from '../../ui'
import { newProject } from '../projects/NewProject'
import { TaskRow } from '../tasks/TaskRow'
import { PullIcon } from '../github/rows'
import { TodaySection, useToday } from '../google/Today'
import { useDeadlineCalendarId } from '../google/links-ui'
import { placeHref } from '../../app/hooks'
import { taskKey } from '../../core/model/plan'
import { todayIso } from '../../app/format'

/** What needs you, across every active project: continue, start next, and what GitHub waits on. */
export function Home() {
  const auth = useAuth()
  const projects = useProjects()?.filter(p => p.status === 'Active')
  const tasks = useTasks()
  const milestones = useRecords('milestone')
  const phases = useRecords('phase')
  const repos = useLiveQuery(() => db.repoCache.toArray(), [])
  const today = useToday(useDeadlineCalendarId())
  const actions = <Button variant="primary" icon={<Plus size={14} />} onClick={newProject}>New project</Button>
  if (!projects || !tasks || !milestones || !phases || !repos || !auth) return <Page title="Home" icon={HomeIcon}><Skeleton /></Page>
  if (!projects.length) {
    return (
      <Page title="Home" icon={HomeIcon}>
        <EmptyState art="projects" title="Start with a project" actions={<>{actions}<ButtonLink href={href('settings/agents')}>Connect an agent</ButtonLink></>}>
          Pick one of your GitHub repos, or begin without one. Then plan it as a roadmap and work through the tasks.
        </EmptyState>
      </Page>
    )
  }
  const active = new Map(projects.map(p => [p.id, p]))
  const mine = tasks.list.filter(t => t.projectId && active.has(t.projectId))
  const doing = mine.filter(t => t.status === 'In Progress' || t.status === 'In Review').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const parents = new Set(mine.filter(t => !isClosed(t)).map(t => t.parentId))
  const ready = rankReady(mine.filter(t => isReady(t, tasks.byId) && !activeClaim(t) && !parents.has(t.id)), milestones, phases)
  // At most three per project, so one big roadmap doesn't hide the others.
  const seen = new Map<string, number>()
  const next = ready.filter(t => { const n = seen.get(t.projectId!) ?? 0; seen.set(t.projectId!, n + 1); return n < (projects.length > 1 ? 3 : 8) }).slice(0, 8)
  const late = milestones.filter(m => active.has(m.projectId) && !m.completedAt && m.targetDate && dueLabel(m.targetDate)?.tone === 'red').sort((a, b) => a.targetDate!.localeCompare(b.targetDate!))
  const pulls = projects.flatMap(project => (repos.find(r => r.repo.toLowerCase() === project.repo?.toLowerCase())?.pulls ?? []).filter(p => p.state === 'open').flatMap(p => {
    const me = auth.login.toLowerCase()
    const own = p.author?.toLowerCase() === me
    const why = p.reviewers.some(r => r.toLowerCase() === me) ? { text: 'Review asked of you', tone: 'accent' as const }
      : own && p.checks === 'failing' ? { text: 'Checks fail', tone: 'red' as const }
        : own && p.mergeable === false ? { text: 'Has conflicts', tone: 'red' as const }
          : own && p.review === 'changes' ? { text: 'Changes asked', tone: 'amber' as const }
            : own && p.review === 'approved' && p.checks !== 'running' ? { text: 'Ready to merge', tone: 'green' as const } : null
    return why ? [{ project, p, why }] : []
  }))
  // Due today or late, open, in an active project: the dates people tend to miss.
  const due = mine.filter(t => !isClosed(t) && t.dueDate && t.dueDate <= todayIso()).sort((a, b) => a.dueDate!.localeCompare(b.dueDate!)).slice(0, 5)
    .map(t => ({ task: t, late: t.dueDate! < todayIso(), label: `${taskKey(t, active.get(t.projectId!))} · ${active.get(t.projectId!)!.name}`, open: href(placeHref(t.projectId, 'tasks'), { task: t.id }) }))
  const hasToday = !!today && (today.events.length > 0 || today.unread > 0) || due.length > 0
  const quiet = !doing.length && !next.length && !pulls.length && !late.length && !hasToday
  const side = hasToday || pulls.length > 0 || late.length > 0

  return (
    <Page title="Home" icon={HomeIcon} actions={actions}>
      {quiet ? <EmptyState art="clear" title="Nothing is waiting for you" actions={<ButtonLink variant="primary" href={href('projects')}>Open a project</ButtonLink>}>Every task is finished or waits for something else.</EmptyState> : (
        <div className={side && (doing.length || next.length) ? 'home-grid' : 'stack'}>
          <div className="stack">
            {doing.length > 0 && <Section title="In progress" count={doing.length}><div className="rows">{doing.slice(0, 10).map(t => <TaskRow key={t.id} task={t} project={active.get(t.projectId!)} byId={tasks.byId} showProject={projects.length > 1} />)}</div></Section>}
            {next.length > 0 && <Section title="Ready to start"><div className="rows">{next.map(t => <TaskRow key={t.id} task={t} project={active.get(t.projectId!)} byId={tasks.byId} showProject={projects.length > 1} showStatus={false} />)}</div></Section>}
          </div>
          {side && <div className="stack">
            <TodaySection today={today} due={due} />
            {pulls.length > 0 && <Section title="Pull requests" count={pulls.length}><div className="rows">{pulls.map(({ project, p, why }) => (
              <div key={`${project.id}${p.number}`} className="row gh-row">
                <a className="row-open" href={href(projectHref(project, 'github'), { pr: String(p.number) })} aria-label={`Open pull request ${p.number}: ${p.title}`} />
                <PullIcon pull={p} /><div className="gh-main"><span className="row-title">{p.title}</span><span className="faint">{project.name} #{p.number} · {ago(p.updatedAt)}</span></div>
                <div className="row-meta"><Pill tone={why.tone}>{why.text}</Pill></div>
              </div>))}</div></Section>}
            {late.length > 0 && <Section title="Late milestones" count={late.length}><div className="rows">{late.map(m => (
              <div key={m.id} className="row gh-row">
                <a className="row-open" href={href(projectHref(m.projectId, 'roadmap'), { milestone: m.id })} aria-label={`Open milestone ${m.title}`} />
                <Flag size={15} className="faint" /><div className="gh-main"><span className="row-title">{m.title}</span><span className="faint">{active.get(m.projectId)!.name}</span></div>
                <div className="row-meta"><Pill tone="red">{dueLabel(m.targetDate)!.text}</Pill></div>
              </div>))}</div></Section>}
          </div>}
        </div>
      )}
    </Page>
  )
}
