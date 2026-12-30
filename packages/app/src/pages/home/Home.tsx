import { ArrowRight, CalendarCheck2, CalendarClock, Flag, FolderKanban, Home as HomeIcon, Plus } from 'lucide-react'
import { activeClaim, isClosed, isReady, rankReady } from '@devflow/core/model/plan'
import { openStats, taskFlow, tasksBehind } from '@devflow/core/model/stats'
import { Page } from '@devflow/kit/layout/Page'
import { onPhone } from '@devflow/kit/routing/surface'
import { BackgroundAsk } from '../../shell/Phone'
import { useArriving } from '@devflow/kit/routing/thisPhone'
import { PhoneHero, SyncPill } from '@devflow/kit/layout/PhoneHero'
import { dueLabel, plural, useAccount } from '@devflow/kit/data/format'
import { projectHref, useProjects, useRecords, useTasks } from '@devflow/kit/data/hooks'
import { href, setParam, setParams, useRoute } from '@devflow/kit/routing/router'
import { Button, ButtonLink, Card, EmptyState, Ghost, Pill, Segmented, StatCard, useGhosted } from '@devflow/ui'
import { newProject } from '@devflow/kit/forms/create'
import { ActivityCard, ProjectsCard, TodayCard } from './cards'
import { ListCard, ListItem } from '@devflow/kit/layout/lists'
import { FlowChart, StatusChart, TimeCard } from './charts'
import { CreateButtons } from './create'
import { TaskRow } from '@devflow/kit/tasks/TaskRow'
import { DayTasks } from '@devflow/kit/tasks/DayTasks'
import { openTasks } from './TaskList'
import { useToday } from '@devflow/kit/calendar/today'
import { useDeadlineCalendarId } from '@devflow/kit/calendar/deadlines'
import { useRepos } from '../../shell/repos'
import { isOn, shows } from '@devflow/core/modules/flags'
import { Slot } from '@devflow/kit/registry/slots'
import { every, moduleCommands } from '@devflow/kit/registry/registry'

type PhoneView = 'todo' | 'github' | 'progress'
const PHONE_VIEWS: { value: PhoneView; label: string }[] = [{ value: 'todo', label: 'To do' }, { value: 'github', label: 'GitHub' }, { value: 'progress', label: 'Progress' }]
const phoneViews = () => PHONE_VIEWS.filter(v => (v.value === 'github' ? isOn('github') : v.value === 'todo' || isOn('projects') || isOn('tasks')))
/** The phone's header is when it last synced; the page still has its name for a screen reader. */
const PHONE_HEAD = { title: <span className="visually-hidden">Overview</span>, meta: <SyncPill /> }

const SOMEONE = { login: 'someone' } as NonNullable<ReturnType<typeof useAccount>>
/** The dashboard over every active project: four numbers, then what needs you (today, continue, start next, GitHub), then how the work is going. */
export function Home() {
  const signedIn = useAccount(), auth = useGhosted() ? signedIn ?? SOMEONE : signedIn
  // Either can be off: what is about it isn't there then, and without projects every task counts.
  const inProjects = isOn('projects'), withTasks = isOn('tasks')
  const ghosted = useGhosted(), asked = useRoute().params.get('view'), view = phoneViews().find(v => v.value === asked)?.value ?? 'todo'
  const everyProject = useProjects(), projects = everyProject?.filter(p => p.status === 'Active')
  const tasks = useTasks()
  const milestones = useRecords('milestone')
  const phases = useRecords('phase')
  const repos = useRepos(projects)
  const today = useToday(useDeadlineCalendarId())
  const arriving = useArriving()
  if (!projects || !tasks || !milestones || !phases || !repos || !auth || (arriving && !ghosted)) {
    const phone = onPhone()
    return <Page {...(phone ? PHONE_HEAD : { title: 'Home' })} icon={HomeIcon} actions={!phone && <CreateButtons />}
      hero={<PhoneHero loading label="Finished in 7 days" value="12" rest=" tasks" say="Same as the week before" actions={<><Button>Start next</Button><Button>Projects</Button></>}><p className="hero-note">Nothing is late</p></PhoneHero>}>{phone && <PhoneViews view={view} />}<Ghost><Home /></Ghost></Page>
  }
  if (!inProjects && !withTasks) return <Bare today={today} />
  const active = new Map(projects.map(p => [p.id, p])), given = { projects, repos }
  // What was done is all of it: also what belongs to a project that was finished with it.
  const dayCard = withTasks && <DayTasks tasks={inProjects ? tasks.list.filter(t => !t.projectId || active.has(t.projectId)) : tasks.list} finished={tasks.list} byId={tasks.byId}
    projectOf={t => everyProject?.find(p => p.id === t.projectId)} />
  if (inProjects && !projects.length) {
    return (
      <Page {...(onPhone() ? PHONE_HEAD : { title: 'Home' })} icon={HomeIcon}>
        {onPhone() && <BackgroundAsk />}
        <Slot name="home" />{dayCard}
        <EmptyState art="projects" title={onPhone() ? 'No projects yet' : 'Start with a project'} actions={!onPhone() && <><Button variant="primary" icon={<Plus size={14} />} onClick={() => newProject()}>New project</Button>{shows('settings', 'agents') && <ButtonLink href={href('settings/agents')}>Connect an agent</ButtonLink>}<ButtonLink variant="ghost" href={href('settings/modules')}>Choose modules</ButtonLink></>}>
          {onPhone() ? 'Projects sync from your computer.' : isOn('github.repos') ? 'Start from a GitHub repo, or without one.' : 'Give what you work on a place.'}
        </EmptyState>
      </Page>
    )
  }
  const mine = tasks.list.filter(t => !inProjects || (t.projectId && active.has(t.projectId)))
  const doing = mine.filter(t => t.status === 'In Progress' || t.status === 'In Review').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const parents = new Set(mine.filter(t => !isClosed(t)).map(t => t.parentId))
  const ready = rankReady(mine.filter(t => isReady(t, tasks.byId) && !activeClaim(t) && !parents.has(t.id)), milestones, phases)
  // At most three per project, so one big roadmap doesn't hide the others.
  const seen = new Map<string, number>()
  const next = ready.filter(t => { const n = seen.get(t.projectId!) ?? 0; seen.set(t.projectId!, n + 1); return n < (projects.length > 1 ? 3 : 8) }).slice(0, 8)
  const late = milestones.filter(m => active.has(m.projectId) && !m.completedAt && m.targetDate && dueLabel(m.targetDate)?.tone === 'red').sort((a, b) => a.targetDate!.localeCompare(b.targetDate!))
  const stats = openStats(mine, tasks.byId), behind = tasksBehind(mine)
  const show = (title: string, list: typeof mine) => (list.length ? () => openTasks(title, list) : undefined)
  const agents = mine.filter(t => !isClosed(t) && activeClaim(t)).length
  const [before, week] = taskFlow(mine, 2, 'week').map(b => b.finished)
  const trend = week === before ? 'Same as the week before' : `${Math.abs(week - before)} ${week > before ? 'more' : 'fewer'} than the week before`

  const all = onPhone() ? undefined : { label: 'All tasks', href: href('inbox') }
  const doingCard = doing.length > 0 && <ListCard title="In progress" count={doing.length} all={all}>{doing.slice(0, 8).map(t => <TaskRow key={t.id} task={t} project={active.get(t.projectId!)} byId={tasks.byId} />)}</ListCard>
  const nextCard = next.length > 0 && <ListCard title="Ready to start" count={ready.length} all={all}>{next.map(t => <TaskRow key={t.id} task={t} project={active.get(t.projectId!)} byId={tasks.byId} showStatus={false} />)}</ListCard>
  const clear = mine.length > 0 && !doing.length && !next.length && <EmptyState compact art="clear" title="Nothing is waiting for you">Nothing is ready to start.</EmptyState>
  const lateCard = late.length > 0 && <ListCard title="Late milestones" count={late.length}>{late.map(m => (
    <ListItem key={m.id} sign={<Flag size={16} />} tone="red" title={m.title} sub={active.get(m.projectId)!.name} end={<Pill tone="red">{dueLabel(m.targetDate)!.text}</Pill>}
      label={`Open milestone ${m.title}`} to={href(projectHref(m.projectId, 'roadmap'), { milestone: m.id })} />))}</ListCard>

  if (onPhone()) {
    const noTasks = withTasks && !mine.length && <EmptyState compact art="tasks" title="No tasks yet">Tasks sync from your computer.</EmptyState>
    const sheet = (
      <div className="stack" key={view}>
        {view === 'todo' ? <>
          {!ghosted && <BackgroundAsk />}
          {noTasks || !withTasks ? noTasks : <Card className="phone-facts">
            {([['In progress', stats.doing, doing], ['Ready', ready.length, ready], ['Due in 7 days', stats.dueSoon, behind.soon]] as const).map(([label, n, list]) => (
              <button key={label} type="button" disabled={!list.length} onClick={show(label, [...list])}><b>{n}</b><span>{label}</span></button>))}
          </Card>}
          <TodayCard today={today} />{dayCard}
          {!ghosted && <Slot name="home" />}
          {doingCard}{nextCard}{lateCard}{clear}
        </> : view === 'github' ? <><Slot name="homeSide" {...given} /><Slot name="homeWide" {...given} /><Slot name="homeMore" {...given} /></>
          : <>{inProjects && <ProjectsCard projects={projects} tasks={mine} repos={repos} />}{noTasks || !withTasks ? noTasks : <><StatusChart tasks={mine} /><FlowChart tasks={mine} />{!ghosted && <TimeCard tasks={mine} />}</>}<ActivityCard projects={projects} /></>}
      </div>
    )
    if (ghosted) return sheet
    if (!withTasks) return <Page {...PHONE_HEAD} icon={HomeIcon}><PhoneViews view={view} /><Ghost on={false}>{sheet}</Ghost></Page>
    const first = doing[0] ?? next[0]
    return (
      <Page {...PHONE_HEAD} icon={HomeIcon} hero={<PhoneHero label="Finished in 7 days" value={week} rest={week === 1 ? ' task' : ' tasks'} onValue={show('Finished in 7 days', behind.finished)} say={trend}
        actions={<>{first && <Button icon={<ArrowRight size={16} />} onClick={() => setParam('task', first.id)}>{doing[0] ? 'Continue' : 'Start next'}</Button>}{inProjects && <ButtonLink href={href('projects')} icon={<FolderKanban size={16} />}>Projects</ButtonLink>}</>}>
        {stats.late ? <button type="button" className="hero-note" data-late onClick={() => openTasks('Late', behind.late)}><CalendarClock size={14} aria-hidden="true" />{plural(stats.late, 'task')} late</button>
          : <p className="hero-note"><CalendarClock size={14} aria-hidden="true" />Nothing is late</p>}
      </PhoneHero>}><PhoneViews view={view} /><Ghost on={false}>{sheet}</Ghost></Page>
    )
  }

  const body = (
    <>
      {!withTasks ? null : mine.length > 0 ? <>
        <div className="home-stats-box"><div className="home-stats">
          <StatCard label="Finished in 7 days" value={week} onClick={show('Finished in 7 days', behind.finished)} hint={trend} />
          <StatCard label="In progress" value={stats.doing} onClick={show('In progress', doing)} hint={[stats.review > 0 && `${stats.review} in review`, agents > 0 && `${agents} with an agent`].filter(Boolean).join(' · ') || (stats.doing ? 'None in review' : 'Nothing started')} />
          <StatCard label="Ready to start" value={ready.length} onClick={show('Ready to start', ready)} hint={stats.waiting ? `${stats.waiting} more ${stats.waiting === 1 ? 'waits' : 'wait'} for other tasks` : 'Nothing is blocked'} />
          <StatCard label="Due in 7 days" value={stats.dueSoon} onClick={show('Due in 7 days', behind.soon)} hint={stats.late ? <button type="button" className="home-late" onClick={() => openTasks('Late', behind.late)}>{plural(stats.late, 'task')} late</button> : 'Nothing is late'} />
        </div></div>
      </> : (
        <EmptyState compact art="tasks" title="No tasks yet" actions={<Button variant="primary" icon={<Plus size={14} />} onClick={() => void moduleCommands['new.task']()}>New task</Button>}>
          Add the first one.</EmptyState>
      )}
      {/* The work, beside the day and what the work belongs to. Each column ends with a feed, which takes the room that is left. */}
      <div className="home-grid">
        <div className="stack">
          <TodayCard today={today} />{dayCard}
          {doingCard}{nextCard}{clear}
          <Slot name="homeMore" {...given} />
        </div>
        <div className="stack">
          <Slot name="homeSide" {...given} />{lateCard}
          {!ghosted && <Slot name="home" />}
          {inProjects && <ProjectsCard projects={projects} tasks={mine} repos={repos} />}
          <ActivityCard projects={projects} />
        </div>
      </div>
      {mine.length > 0 && <div className="home-grid home-charts"><FlowChart tasks={mine} /><StatusChart tasks={mine} />
        {!ghosted && <TimeCard tasks={mine} action={shows('commands', 'new.review') && <Button size="s" icon={<CalendarCheck2 size={14} />} onClick={() => void moduleCommands['new.review']()}>Weekly review</Button>} />}</div>}
      <Slot name="homeWide" {...given} />
    </>
  )
  if (ghosted) return body
  return <Page title="Home" icon={HomeIcon} actions={<CreateButtons />}><Ghost on={false}>{body}</Ghost></Page>
}

/** Without projects and tasks: what the other modules put here, and what happened. */
function Bare({ today }: { today: ReturnType<typeof useToday> }) {
  const given = { projects: [], repos: [] }, phone = onPhone()
  return (
    <Page {...(phone ? PHONE_HEAD : { title: 'Home' })} icon={HomeIcon} actions={!phone && <CreateButtons />}><Ghost on={false}>
      <div className="home-grid">
        <div className="stack">
          {phone && <BackgroundAsk />}
          <TodayCard today={today} />
          {every('home').length ? <Slot name="home" /> : <EmptyState compact art="clear" title="Make this page yours" actions={!phone && <ButtonLink variant="primary" href={href('settings/modules')}>Choose modules</ButtonLink>}>
            Projects, tasks and your routine show up here once they are on.</EmptyState>}
          <Slot name="homeMore" {...given} />
        </div>
        <div className="stack"><Slot name="homeSide" {...given} /><ActivityCard projects={[]} /></div>
      </div>
      <Slot name="homeWide" {...given} />
    </Ghost></Page>
  )
}

const PhoneViews = ({ view }: { view: PhoneView }) => <Segmented<PhoneView> label="Show" value={view} onChange={v => setParams({ view: v === 'todo' ? null : v }, true)} options={phoneViews()} />
