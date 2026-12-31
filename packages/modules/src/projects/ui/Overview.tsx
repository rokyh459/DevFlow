import { Flag, } from 'lucide-react'
import { isClosed, isReady, progressOf, rankReady, weightOf } from '@devflow/core/model/plan'
import { StatusLabel, StatusSelect } from '@devflow/kit/layout/status'
import type { Project, Task } from '@devflow/core/model/schemas'
import { EditableText } from '@devflow/kit/forms/EditableText'
import { dueLabel, plural } from '@devflow/kit/data/format'
import { act, projectHref, usePlan, useRecords, useTasks } from '@devflow/kit/data/hooks'
import { href, setParam } from '@devflow/kit/routing/router'
import { Button, ButtonLink, Card, Ghost, DateField, EmptyState, Pill, } from '@devflow/ui'
import { ListCard, ListItem } from '@devflow/kit/layout/lists'
import { MarkdownField } from '@devflow/kit/forms/MarkdownField'
import { TaskRow } from '@devflow/kit/tasks/TaskRow'
import { DayTasks } from '@devflow/kit/tasks/DayTasks'
import { NoteItem } from '@devflow/kit/notes/NoteItem'
import { isOn } from '@devflow/core/modules/flags'
import { Slot } from '@devflow/kit/registry/slots'
import { every } from '@devflow/kit/registry/registry'

export const COLORS = ['#4f6ef7', '#7c5ce0', '#c24fa0', '#d9534f', '#c9822b', '#2f9e6b', '#1f93a8', '#5c6675']

/**
 * Where the project stands and what to do next. Only what there is something to say about: an empty part isn't shown,
 * and what is set once (name, colour, about) is under Edit project in the page's menu.
 */
/** Tasks in progress shown here, as on Home; the rest are a link away. */
const DOING = 8

export function Overview({ project }: { project: Project }) {
  const data = usePlan(project.id)
  const all = useTasks()
  const pinned = useRecords('note', n => isOn('notes') && n.projectId === project.id && n.pinned && n.kind !== 'handoff', [project.id])
  if (!data || !all) return <Ghost><Overview project={project} /></Ghost>
  const update = (patch: Partial<Project>) => act('project.update', { id: project.id, ...patch }, { quiet: true })
  const doing = data.tasks.filter(t => t.status === 'In Progress' || t.status === 'In Review').sort((a, b) => a.status.localeCompare(b.status) || a.order - b.order)
  const parents = new Set(data.tasks.filter(t => !isClosed(t)).map(t => t.parentId))
  const ready = rankReady(data.tasks.filter(t => isReady(t, all.byId) && !parents.has(t.id)), data.milestones, data.phases), next = ready.slice(0, 8)
  const milestones = data.plan.flatMap(p => p.milestones.map(m => ({ ...m, phase: p.phase })))
  const ahead = milestones.filter(m => m.state !== 'done')
  const beside = every('projectAside').some(x => x.shown(project))
  const empty = isOn('tasks') && !data.tasks.length && !data.plan.length
  const tasks = { label: 'All tasks', href: href(projectHref(project, 'tasks')) }

  return (
    <Ghost on={false}><div className="stack">
      <EditableText className="goal" value={project.goal} label="Goal" placeholder="Add a goal" onSave={goal => update({ goal })} />
      {empty ? (
        <EmptyState compact art="roadmap" title="Start with a plan" actions={<><ButtonLink variant="primary" href={href(projectHref(project, isOn('roadmap') ? 'roadmap' : 'tasks'))}>{isOn('roadmap') ? 'Build the roadmap' : 'Add tasks'}</ButtonLink>
          <Offers project={project} /></>}>
          {isOn('roadmap') ? 'Add phases and tasks' : 'Write down what there is to do'}{isOn('agents') && `, or ask your agent: “plan ${project.name} in DevFlow”`}.</EmptyState>
      ) : <Standing project={project} tasks={data.tasks} update={update} />}

      {/* As on Home: what to do, beside what it belongs to. */}
      <div className="home-grid">
        <div className="stack">
          <DayTasks tasks={data.tasks} byId={all.byId} projectOf={() => project} />
          {doing.length > 0 && <ListCard title="In progress" count={doing.length} all={tasks}>{doing.slice(0, DOING).map(t => <TaskRow key={t.id} task={t} project={project} byId={all.byId} />)}</ListCard>}
          {next.length > 0 && <ListCard title="Ready to start" count={ready.length} all={tasks}>{next.map(t => <TaskRow key={t.id} task={t} project={project} byId={all.byId} showStatus={false} />)}</ListCard>}
          <Slot name="overview" project={project} />
          {project.description && <Card><MarkdownField value={project.description} label="About" placeholder="Background, links, how to run it…" onSave={description => update({ description })} /></Card>}
        </div>
        <aside className="stack" aria-label="GitHub, milestones and pinned notes">
          {beside && <Slot name="projectAside" project={project} />}
          {ahead.length > 0 && (
            <ListCard title="Milestones" count={ahead.length} all={{ label: 'Roadmap', href: href(projectHref(project, 'roadmap')) }}>
              {ahead.slice(0, 3).map(({ milestone: m, phase, progress: p, state }) => {
                const due = dueLabel(m.targetDate)
                return <ListItem key={m.id} sign={<Flag size={16} />} tone={state === 'late' ? 'red' : state === 'active' ? 'accent' : undefined} title={m.title} label={`Open milestone ${m.title}`} onOpen={() => setParam('milestone', m.id)}
                  sub={[phase?.title, p.total ? `${p.done} of ${plural(p.total, 'task')} done` : 'No tasks yet'].filter(Boolean).join(' · ')}
                  end={due && (due.tone ? <Pill tone={due.tone}>{due.text}</Pill> : <span>{due.text}</span>)} />
              })}
            </ListCard>
          )}
          {!!pinned?.length && <div className="note-list">{pinned.sort((a, b) => b.id.localeCompare(a.id)).map(n => <NoteItem key={n.id} note={n} project={project} task={n.taskId ? all.byId.get(n.taskId) : null} />)}</div>}
        </aside>
      </div>
    </div></Ghost>
  )
}

type Update = (patch: Partial<Project>) => unknown

/** What this project could still have: a repo. */
const Offers = ({ project, ...look }: { project: Project; size?: 's'; variant?: 'ghost' }) =>
  <>{every('projectActions').filter(a => a.offer(project)).map(a => { const Icon = a.icon(project); return <Button key={a.value} {...look} icon={<Icon size={14} />} onClick={() => void a.run(project)}>{a.label(project)}</Button> })}</>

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
        {isOn('tasks') && <p><strong>{percent}%</strong> done</p>}
        {update ? <div className="standing-set">
          <Offers project={project} size="s" variant="ghost" />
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
