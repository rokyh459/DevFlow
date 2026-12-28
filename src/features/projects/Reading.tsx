import { CheckSquare, Flag, FolderKanban } from 'lucide-react'
import { isClosed, isReady, rankReady } from '../../core/model/plan'
import type { Project } from '../../core/model/schemas'
import { dueLabel, plural } from '../../app/format'
import { usePlan, useProjects, useRecord, useTasks } from '../../app/hooks'
import { Page } from '../../app/Shell'
import { Card, CardHeader, EmptyState, Ghost, Pill, useGhosted } from '../../ui'
import { useArriving } from '../../app/thisPhone'
import { Markdown } from '../../ui/Markdown'
import { ListCard, ListItem, ProjectItem } from '../home/cards'
import { TaskRow } from '../tasks/TaskRow'
import { Standing } from './Overview'

/* Projects on the phone: how they stand, to read and check off. Planning them is the computer's. */

export function ProjectReading({ id }: { id: string }) {
  const project = useRecord('project', id)
  if (project === undefined) return <Page title=""><Ghost><p className="goal">What this project is for</p></Ghost></Page>
  if (!project || project.deletedAt) return <Page title="Project"><EmptyState art="missing" title="This project isn’t here">It may have been deleted.</EmptyState></Page>
  return <Page title={project.name}><Body project={project} /></Page>
}

function Body({ project }: { project: Project }) {
  const data = usePlan(project.id), all = useTasks()
  if (!data || !all) return null
  const open = data.tasks.filter(t => !isClosed(t)), ids = new Set(data.tasks.map(t => t.id)), parents = new Set(open.map(t => t.parentId))
  const doing = open.filter(t => t.status === 'In Progress' || t.status === 'In Review'), shown = new Set(doing.map(t => t.id))
  const next = rankReady(open.filter(t => !shown.has(t.id) && isReady(t, all.byId) && !parents.has(t.id)), data.milestones, data.phases).slice(0, 5)
  next.forEach(t => shown.add(t.id))
  const rest = open.filter(t => !shown.has(t.id) && !(t.parentId && ids.has(t.parentId))).sort((a, b) => a.order - b.order)
  const milestones = data.plan.flatMap(p => p.milestones.map(m => ({ ...m, phase: p.phase }))).filter(m => m.state !== 'done')
  const card = (title: string, list: typeof open) => list.length > 0 && <ListCard title={title} count={list.length} noun={['task', 'tasks']}>{list.map(t => <TaskRow key={t.id} task={t} project={project} byId={all.byId} />)}</ListCard>
  return (
    <div className="stack">
      {project.goal && <p className="goal">{project.goal}</p>}
      {data.tasks.length > 0 ? <Standing project={project} tasks={data.tasks} /> : <EmptyState compact art="tasks" title="No tasks yet">Tasks sync from your computer.</EmptyState>}
      {card('In progress', doing)}
      {card('Ready to start', next)}
      {milestones.length > 0 && <ListCard title="Milestones" count={milestones.length} noun={['milestone', 'milestones']}>{milestones.map(({ milestone: m, phase, progress: p, state }) => {
        const due = dueLabel(m.targetDate)
        return <ListItem key={m.id} sign={<Flag size={16} />} tone={state === 'late' ? 'red' : state === 'active' ? 'accent' : undefined} title={m.title}
          sub={[phase?.title, p.total ? `${p.done} of ${plural(p.total, 'task')} done` : 'No tasks yet'].filter(Boolean).join(' · ')} end={due && (due.tone ? <Pill tone={due.tone}>{due.text}</Pill> : <span>{due.text}</span>)} />
      })}</ListCard>}
      {card('Other open tasks', rest)}
      {project.description && <Card><CardHeader title="About" /><Markdown source={project.description} /></Card>}
    </div>
  )
}

export function ProjectsReading() {
  const projects = useProjects()?.filter(p => !p.deletedAt), tasks = useTasks()
  const arriving = useArriving(), ghosted = useGhosted()
  if (!projects || !tasks || (arriving && !ghosted)) return <Page title="Projects" icon={FolderKanban}><Ghost><ProjectsReading /></Ghost></Page>
  const active = projects.filter(p => p.status === 'Active'), others = projects.filter(p => p.status !== 'Active')
  const card = (title: string, list: Project[]) => list.length > 0 && <ListCard title={title} count={list.length} noun={['project', 'projects']}>{list.map(p => <ProjectItem key={p.id} project={p} tasks={tasks.list} />)}</ListCard>
  const list = <div className="stack">
    {projects.length ? <>{card('Active', active)}{card('Not active', others)}</> : <EmptyState art="projects" title="No projects yet">Projects sync from your computer.</EmptyState>}
  </div>
  return ghosted ? list : <Page title="Projects" icon={FolderKanban}><Ghost on={false}>{list}</Ghost></Page>
}

/** Tasks in no project: where a reminder of one leads. */
export function UnsortedReading() {
  const tasks = useTasks(), open = tasks?.list.filter(t => !t.projectId && !t.parentId && !isClosed(t))
  return <Page title="Tasks" icon={CheckSquare}>{tasks && open && (open.length
    ? <ListCard title="Not in a project" count={open.length} noun={['task', 'tasks']}>{open.map(t => <TaskRow key={t.id} task={t} project={null} byId={tasks.byId} />)}</ListCard>
    : <EmptyState art="clear" title="Nothing here">Nothing unsorted.</EmptyState>)}</Page>
}
