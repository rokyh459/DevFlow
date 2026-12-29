import React from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowRight, CalendarCheck2, CalendarClock, Flag, FolderKanban, Home as HomeIcon, Plus } from 'lucide-react'
import { db } from '../../database/db'
import { activeClaim, isClosed, isReady, rankReady } from '../../core/model/plan'
import { openStats, taskFlow, tasksBehind } from '../../core/model/stats'
import { Page } from '../../app/Shell'
import { onPhone } from '../../app/surface'
import { BackgroundAsk } from '../../app/Phone'
import { useArriving } from '../../app/thisPhone'
import { PhoneHero, SyncPill } from '../../app/PhoneHero'
import { ago, dueLabel, plural, useAuth } from '../../app/format'
import { projectHref, useProjects, useRecords, useTasks } from '../../app/hooks'
import { href, setParam, setParams, useRoute } from '../../app/router'
import { Button, ButtonLink, Card, EmptyState, Ghost, Pill, Segmented, StatCard, useGhosted } from '../../ui'
import { newProject } from '../projects/NewProject'
import { ActivityCard, ListCard, ListItem, ProjectsCard, TodayCard } from './cards'
import { FlowChart, StatusChart, TimeCard } from './charts'
import { openWeekReview } from './WeekReview'
import { GitHubCard, HeatmapCard, useFreshRepos } from './github'
import { CreateButtons, newTask } from './create'
import { TaskRow } from '../tasks/TaskRow'
import { DoneToday } from '../tasks/DoneToday'
import { openTasks } from './TaskList'
import { PullIcon } from '../github/rows'
import { useToday } from '../google/Today'
import { useDeadlineCalendarId } from '../google/links-ui'
import { placeHref } from '../../app/hooks'
import { taskKey } from '../../core/model/plan'
import { todayIso } from '../../app/format'
import { SNAP } from '../../app/samples'
import { RoutineCard } from '../routine/HomeCard'

type PhoneView = 'todo' | 'github' | 'progress'
const PHONE_VIEWS: { value: PhoneView; label: string }[] = [{ value: 'todo', label: 'To do' }, { value: 'github', label: 'GitHub' }, { value: 'progress', label: 'Progress' }]
/** The phone's header is when it last synced; the page still has its name for a screen reader. */
const PHONE_HEAD = { title: <span className="visually-hidden">Overview</span>, meta: <SyncPill /> }

const SOMEONE = { login: 'someone' } as NonNullable<ReturnType<typeof useAuth>>, REPOS = [SNAP]
/** The dashboard over every active project: four numbers, then what needs you (today, continue, start next, GitHub), then how the work is going. */
export function Home() {
  const signedIn = useAuth(), auth = useGhosted() ? signedIn ?? SOMEONE : signedIn
  const ghosted = useGhosted(), asked = useRoute().params.get('view'), view = PHONE_VIEWS.find(v => v.value === asked)?.value ?? 'todo'
  const everyProject = useProjects(), projects = everyProject?.filter(p => p.status === 'Active')
  const tasks = useTasks()
  const milestones = useRecords('milestone')
  const phases = useRecords('phase')
  const read = useLiveQuery(() => db.repoCache.toArray(), []), repos = ghosted ? REPOS : read
  useFreshRepos(projects, repos)
  const today = useToday(useDeadlineCalendarId())
  const arriving = useArriving()
  if (!projects || !tasks || !milestones || !phases || !repos || !auth || (arriving && !ghosted)) {
    const phone = onPhone()
    return <Page {...(phone ? PHONE_HEAD : { title: 'Home' })} icon={HomeIcon} actions={!phone && <CreateButtons projects={projects ?? []} />}
      hero={<PhoneHero loading label="Finished in 7 days" value="12" rest=" tasks" say="Same as the week before" actions={<><Button>Start next</Button><Button>Projects</Button></>}><p className="hero-note">Nothing is late</p></PhoneHero>}>{phone && <PhoneViews view={view} />}<Ghost><Home /></Ghost></Page>
  }
  if (!projects.length) {
    return (
      <Page {...(onPhone() ? PHONE_HEAD : { title: 'Home' })} icon={HomeIcon}>
        {onPhone() && <BackgroundAsk />}
        <RoutineCard />
        <EmptyState art="projects" title={onPhone() ? 'No projects yet' : 'Start with a project'} actions={!onPhone() && <><Button variant="primary" icon={<Plus size={14} />} onClick={newProject}>New project</Button><ButtonLink href={href('settings/agents')}>Connect an agent</ButtonLink></>}>
          {onPhone() ? 'Projects sync from your computer.' : 'Start from a GitHub repo, or without one.'}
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

  const heat = <HeatmapCard login={auth.login} />
  const all = onPhone() ? undefined : { label: 'All tasks', href: href('inbox') }
  const doingCard = doing.length > 0 && <ListCard title="In progress" count={doing.length} all={all}>{doing.slice(0, 8).map(t => <TaskRow key={t.id} task={t} project={active.get(t.projectId!)} byId={tasks.byId} />)}</ListCard>
  const nextCard = next.length > 0 && <ListCard title="Ready to start" count={ready.length} all={all}>{next.map(t => <TaskRow key={t.id} task={t} project={active.get(t.projectId!)} byId={tasks.byId} showStatus={false} />)}</ListCard>
  // All of it: also what belongs to no project, or to one that was finished with it.
  const doneCard = <DoneToday lunch={tasks.list.length > 0} tasks={tasks.list} byId={tasks.byId} projectOf={t => everyProject?.find(p => p.id === t.projectId)} />
  const clear = mine.length > 0 && !doing.length && !next.length && <EmptyState compact art="clear" title="Nothing is waiting for you">Nothing is ready to start.</EmptyState>
  const pullsCard = pulls.length > 0 && <ListCard title="Pull requests" count={pulls.length}>{pulls.map(({ project, p, why }) => (
    <ListItem key={`${project.id}${p.number}`} sign={<PullIcon pull={p} />} title={p.title} sub={`${project.name} #${p.number} · ${ago(p.updatedAt)}`} end={<Pill tone={why.tone}>{why.text}</Pill>}
      label={`Open pull request ${p.number}: ${p.title}`} to={href(projectHref(project, 'github'), { pr: String(p.number) })} />))}</ListCard>
  const lateCard = late.length > 0 && <ListCard title="Late milestones" count={late.length}>{late.map(m => (
    <ListItem key={m.id} sign={<Flag size={16} />} tone="red" title={m.title} sub={active.get(m.projectId)!.name} end={<Pill tone="red">{dueLabel(m.targetDate)!.text}</Pill>}
      label={`Open milestone ${m.title}`} to={href(projectHref(m.projectId, 'roadmap'), { milestone: m.id })} />))}</ListCard>

  if (onPhone()) {
    const noTasks = !mine.length && <EmptyState compact art="tasks" title="No tasks yet">Tasks sync from your computer.</EmptyState>
    const sheet = (
      <div className="stack" key={view}>
        {view === 'todo' ? <>
          {!ghosted && <BackgroundAsk />}
          {noTasks || <Card className="phone-facts">
            {([['In progress', stats.doing, doing], ['Ready', ready.length, ready], ['Due in 7 days', stats.dueSoon, behind.soon]] as const).map(([label, n, list]) => (
              <button key={label} type="button" disabled={!list.length} onClick={show(label, [...list])}><b>{n}</b><span>{label}</span></button>))}
          </Card>}
          <TodayCard today={today} due={due} />
          {!ghosted && <RoutineCard />}
          {doingCard}{doneCard}{nextCard}{lateCard}{clear}
        </> : view === 'github' ? <>{pullsCard}{heat}<GitHubCard projects={projects} repos={repos} /></>
          : <><ProjectsCard projects={projects} tasks={mine} repos={repos} />{noTasks || <><StatusChart tasks={mine} /><FlowChart tasks={mine} />{!ghosted && <TimeCard tasks={mine} />}</>}<ActivityCard projects={projects} /></>}
      </div>
    )
    if (ghosted) return sheet
    const first = doing[0] ?? next[0]
    return (
      <Page {...PHONE_HEAD} icon={HomeIcon} hero={<PhoneHero label="Finished in 7 days" value={week} rest={week === 1 ? ' task' : ' tasks'} onValue={show('Finished in 7 days', behind.finished)} say={trend}
        actions={<>{first && <Button icon={<ArrowRight size={16} />} onClick={() => setParam('task', first.id)}>{doing[0] ? 'Continue' : 'Start next'}</Button>}<ButtonLink href={href('projects')} icon={<FolderKanban size={16} />}>Projects</ButtonLink></>}>
        {stats.late ? <button type="button" className="hero-note" data-late onClick={() => openTasks('Late', behind.late)}><CalendarClock size={14} aria-hidden="true" />{plural(stats.late, 'task')} late</button>
          : <p className="hero-note"><CalendarClock size={14} aria-hidden="true" />Nothing is late</p>}
      </PhoneHero>}><PhoneViews view={view} /><Ghost on={false}>{sheet}</Ghost></Page>
    )
  }

  const body = (
    <>
      {mine.length > 0 ? <>
        <div className="home-stats-box"><div className="home-stats">
          <StatCard label="Finished in 7 days" value={week} onClick={show('Finished in 7 days', behind.finished)} hint={trend} />
          <StatCard label="In progress" value={stats.doing} onClick={show('In progress', doing)} hint={[stats.review > 0 && `${stats.review} in review`, agents > 0 && `${agents} with an agent`].filter(Boolean).join(' · ') || (stats.doing ? 'None in review' : 'Nothing started')} />
          <StatCard label="Ready to start" value={ready.length} onClick={show('Ready to start', ready)} hint={stats.waiting ? `${stats.waiting} more ${stats.waiting === 1 ? 'waits' : 'wait'} for other tasks` : 'Nothing is blocked'} />
          <StatCard label="Due in 7 days" value={stats.dueSoon} onClick={show('Due in 7 days', behind.soon)} hint={stats.late ? <button type="button" className="home-late" onClick={() => openTasks('Late', behind.late)}>{plural(stats.late, 'task')} late</button> : 'Nothing is late'} />
        </div></div>
      </> : (
        <EmptyState compact art="tasks" title="No tasks yet" actions={<Button variant="primary" icon={<Plus size={14} />} onClick={() => newTask(projects)}>New task</Button>}>
          Add the first one.</EmptyState>
      )}
      {/* The work, beside the day and what the work belongs to. Each column ends with a feed, which takes the room that is left. */}
      <div className="home-grid">
        <div className="stack">
          <TodayCard today={today} due={due} />
          {doingCard}{doneCard}{nextCard}{clear}
          <GitHubCard projects={projects} repos={repos} />
        </div>
        <div className="stack">
          {pullsCard}{lateCard}
          {!ghosted && <RoutineCard />}
          <ProjectsCard projects={projects} tasks={mine} repos={repos} />
          <ActivityCard projects={projects} />
        </div>
      </div>
      {mine.length > 0 && <div className="home-grid home-charts"><FlowChart tasks={mine} /><StatusChart tasks={mine} />
        {!ghosted && <TimeCard tasks={mine} action={<Button size="s" icon={<CalendarCheck2 size={14} />} onClick={() => void openWeekReview(projects)}>Weekly review</Button>} />}</div>}
      {heat}
    </>
  )
  if (ghosted) return body
  return <Page title="Home" icon={HomeIcon} actions={<CreateButtons projects={projects} />}><Ghost on={false}>{body}</Ghost></Page>
}

const PhoneViews = ({ view }: { view: PhoneView }) => <Segmented<PhoneView> label="Show" value={view} onChange={v => setParams({ view: v === 'todo' ? null : v }, true)} options={PHONE_VIEWS} />
