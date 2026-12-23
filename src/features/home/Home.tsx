import React from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { CalendarCheck2, Flag, Home as HomeIcon, Plus } from 'lucide-react'
import { db } from '../../database/db'
import { activeClaim, isClosed, isReady, rankReady } from '../../core/model/plan'
import { openStats, taskFlow, tasksBehind } from '../../core/model/stats'
import { Page } from '../../app/Shell'
import { onPhone } from '../../app/surface'
import { BackgroundAsk } from '../../app/Phone'
import { ago, dueLabel, plural, useAuth } from '../../app/format'
import { projectHref, useProjects, useRecords, useTasks } from '../../app/hooks'
import { href } from '../../app/router'
import { Button, ButtonLink, EmptyState, Ghost, Pill, StatCard, useGhosted } from '../../ui'
import { newProject } from '../projects/NewProject'
import { ActivityCard, ListCard, ListItem, ProjectsCard, TodayCard } from './cards'
import { FlowChart, StatusChart, TimeCard } from './charts'
import { openWeekReview } from './WeekReview'
import { GitHubCard, HeatmapCard, useFreshRepos } from './github'
import { CreateButtons, newTask } from './create'
import { TaskRow } from '../tasks/TaskRow'
import { openTasks } from './TaskList'
import { PullIcon } from '../github/rows'
import { useToday } from '../google/Today'
import { useDeadlineCalendarId } from '../google/links-ui'
import { placeHref } from '../../app/hooks'
import { taskKey } from '../../core/model/plan'
import { todayIso } from '../../app/format'
import { SNAP } from '../../app/samples'
import { RoutineCard } from '../routine/HomeCard'

const SOMEONE = { login: 'someone' } as NonNullable<ReturnType<typeof useAuth>>, REPOS = [SNAP]
/** The dashboard over every active project: four numbers, then what needs you (today, continue, start next, GitHub), then how the work is going. */
export function Home() {
  const signedIn = useAuth(), auth = useGhosted() ? signedIn ?? SOMEONE : signedIn
  const ghosted = useGhosted()
  const projects = useProjects()?.filter(p => p.status === 'Active')
  const tasks = useTasks()
  const milestones = useRecords('milestone')
  const phases = useRecords('phase')
  const read = useLiveQuery(() => db.repoCache.toArray(), []), repos = ghosted ? REPOS : read
  useFreshRepos(projects, repos)
  const today = useToday(useDeadlineCalendarId())
  // The phone starts empty and gets everything from the backup: until that is in, nothing here is known to be missing.
  const arriving = useLiveQuery(async () => onPhone() && !(await db.backup.get('backup'))?.lastSyncAt, [])
  if (!projects || !tasks || !milestones || !phases || !repos || !auth || (arriving !== false && onPhone() && !ghosted)) return <Page title={onPhone() ? 'Overview' : 'Home'} icon={HomeIcon} actions={!onPhone() && <CreateButtons projects={projects ?? []} />}><Ghost><Home /></Ghost></Page>
  if (!projects.length) {
    return (
      <Page title={onPhone() ? 'Overview' : 'Home'} icon={HomeIcon}>
        {onPhone() && <BackgroundAsk />}
        <RoutineCard />
        <EmptyState art="projects" title={onPhone() ? 'No projects yet' : 'Start with a project'} actions={!onPhone() && <><Button variant="primary" icon={<Plus size={14} />} onClick={newProject}>New project</Button><ButtonLink href={href('settings/agents')}>Connect an agent</ButtonLink></>}>
          {onPhone() ? 'Projects you make on your computer show here after the next sync.' : 'Pick one of your GitHub repos, or begin without one. Then plan it as a roadmap and work through the tasks.'}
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
  const stats = openStats(mine, tasks.byId), behind = tasksBehind(mine)
  const show = (title: string, list: typeof mine) => (list.length ? () => openTasks(title, list) : undefined)
  const agents = mine.filter(t => !isClosed(t) && activeClaim(t)).length
  const [before, week] = taskFlow(mine, 2, 'week').map(b => b.finished)
  const trend = week === before ? 'Same as the week before' : `${Math.abs(week - before)} ${week > before ? 'more' : 'fewer'} than the week before`

  const body = (
    <>
      {onPhone() && !ghosted && <BackgroundAsk />}
      {mine.length > 0 ? <>
        <div className="home-stats-box"><div className="home-stats">
          <StatCard label="Finished in 7 days" value={week} onClick={show('Finished in 7 days', behind.finished)} hint={trend} />
          <StatCard label="In progress" value={stats.doing} onClick={show('In progress', doing)} hint={[stats.review > 0 && `${stats.review} in review`, agents > 0 && `${agents} with an agent`].filter(Boolean).join(' · ') || (stats.doing ? 'None in review' : 'Nothing started')} />
          <StatCard label="Ready to start" value={ready.length} onClick={show('Ready to start', ready)} hint={stats.waiting ? `${stats.waiting} more ${stats.waiting === 1 ? 'waits' : 'wait'} for other tasks` : 'Nothing is blocked'} />
          <StatCard label="Due in 7 days" value={stats.dueSoon} onClick={show('Due in 7 days', behind.soon)} hint={stats.late ? <button type="button" className="home-late" onClick={() => openTasks('Late', behind.late)}>{plural(stats.late, 'task')} late</button> : 'Nothing is late'} />
        </div></div>
      </> : (
        <EmptyState compact art="tasks" title="No tasks yet" actions={!onPhone() && <Button variant="primary" icon={<Plus size={14} />} onClick={() => newTask(projects)}>New task</Button>}>
          {onPhone() ? 'Tasks you add on your computer show here after the next sync.' : 'Add the first one, or plan a project’s roadmap. The charts fill in as work gets done.'}</EmptyState>
      )}
      <div className="home-grid">
        <div className="stack">
          <TodayCard today={today} due={due} />
          {!ghosted && <RoutineCard />}
          {doing.length > 0 && <ListCard title="In progress" count={doing.length}>{doing.slice(0, 10).map(t => <TaskRow key={t.id} task={t} project={active.get(t.projectId!)} byId={tasks.byId} />)}</ListCard>}
          {next.length > 0 && <ListCard title="Ready to start" count={ready.length}>{next.map(t => <TaskRow key={t.id} task={t} project={active.get(t.projectId!)} byId={tasks.byId} showStatus={false} />)}</ListCard>}
          {mine.length > 0 && !doing.length && !next.length && <EmptyState compact art="clear" title="Nothing is waiting for you">Every task is finished or waits for something else.</EmptyState>}
          <GitHubCard projects={projects} repos={repos} />
        </div>
        <div className="stack">
          {pulls.length > 0 && <ListCard title="Pull requests" count={pulls.length}>{pulls.map(({ project, p, why }) => (
            <ListItem key={`${project.id}${p.number}`} sign={<PullIcon pull={p} />} title={p.title} sub={`${project.name} #${p.number} · ${ago(p.updatedAt)}`} end={<Pill tone={why.tone}>{why.text}</Pill>}
              label={`Open pull request ${p.number}: ${p.title}`} to={href(projectHref(project, 'github'), { pr: String(p.number) })} />))}</ListCard>}
          {late.length > 0 && <ListCard title="Late milestones" count={late.length}>{late.map(m => (
            <ListItem key={m.id} sign={<Flag size={16} />} tone="red" title={m.title} sub={active.get(m.projectId)!.name} end={<Pill tone="red">{dueLabel(m.targetDate)!.text}</Pill>}
              label={`Open milestone ${m.title}`} to={href(projectHref(m.projectId, 'roadmap'), { milestone: m.id })} />))}</ListCard>}
          <ProjectsCard projects={projects} tasks={mine} repos={repos} />
          <ActivityCard projects={projects} />
        </div>
      </div>
      {mine.length > 0 && <div className="home-grid home-charts"><FlowChart tasks={mine} /><StatusChart tasks={mine} />
        {!ghosted && <TimeCard tasks={mine} action={!onPhone() && <Button size="s" icon={<CalendarCheck2 size={14} />} onClick={() => void openWeekReview(projects)}>Weekly review</Button>} />}</div>}
      <HeatmapCard login={auth.login} />
    </>
  )
  if (ghosted) return body
  return <Page title={onPhone() ? 'Overview' : 'Home'} icon={HomeIcon} actions={!onPhone() && <CreateButtons projects={projects} />}><Ghost on={false}>{body}</Ghost></Page>
}
