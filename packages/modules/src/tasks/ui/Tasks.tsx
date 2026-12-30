import { isOn } from '@devflow/core/modules/flags'
import React, { useMemo, useState } from 'react'
import { Columns3, List } from 'lucide-react'
import { isClosed, isReady, taskKey } from '@devflow/core/model/plan'
import { DAY_BLOCK, PRIORITY, SIZE, type Milestone, type Project, type Task } from '@devflow/core/model/schemas'
import { customStatusOf } from '@devflow/core/model/status'
import { Button, DataTable, EmptyState, Ghost, Paged, pageViewKey, TaskCheck, type TableColumn, type TableFilter } from '@devflow/ui'
import { Section } from '@devflow/kit/layout/Section'
import { act, inScope, usePlan, useAllMilestones, useProjects, useTasks, type Scope } from '@devflow/kit/data/hooks'
import { setParam } from '@devflow/kit/routing/router'
import { StatusSelect, statusValue, useStatusChoices, useStatuses } from '@devflow/kit/layout/status'
import { Board, TaskCard } from './Board'
import { TaskActions } from '@devflow/kit/tasks/TaskActions'
import { TaskOptions } from '@devflow/kit/tasks/TaskOptions'
import { taskBulkActions } from './bulk'
import { placeTask, useReorder } from '@devflow/kit/data/useReorder'
import { AddTask, TaskRow, toggleDone } from '@devflow/kit/tasks/TaskRow'
import { ANY_TIME, blockOf } from '@devflow/core/model/dayBlock'
import { plusDays } from '@devflow/kit/calendar/time'
import { isDoneToday, doneLabel, useTodayIso } from '@devflow/kit/data/format'
import { blockOptions, priorityOptions } from '@devflow/kit/forms/options'
import { TASKS } from '@devflow/kit/data/samples'

/** What is worked on first, then what can be, then the rest. */
const ORDER = ['In Progress', 'In Review', 'Todo', 'Backlog', 'Done', 'Cancelled']
const NOUN = ['task', 'tasks'] as const

export function ProjectTasks({ project }: { project: Project }) {
  const data = usePlan(project.id)
  if (!data) return <Ghost><ProjectTasks project={project} /></Ghost>
  return <Ghost on={false}><TaskTable project={project} tasks={data.tasks} milestones={data.plan.flatMap(p => p.milestones.map(m => m.milestone))}
    empty="Add the first one above." /></Ghost>
}

/** Tasks as a list by status, a board, a table or cards, with one search, set of filters and order for all four. Without `project`: tasks of any project and of none (those in `scope`). */
export function TaskTable({ project, scope = 'all', tasks, milestones = [], empty, placeholder }: { project?: Project; scope?: Scope; tasks: Task[]; milestones?: Milestone[]; empty: string; placeholder?: string }) {
  const all = useTasks()
  const projects = useProjects()
  const everyMilestone = useAllMilestones(!project)
  const mine = useStatuses(), today = useTodayIso()
  const choices = useStatusChoices('task')
  const projectOf = useMemo(() => { const byId = new Map(projects?.map(p => [p.id, p])); return (t: Task) => project ?? byId.get(t.projectId ?? '') }, [project, projects])

  const rows = useMemo(() => [...tasks].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status)
    || (isClosed(a) ? (b.completedAt ?? b.updatedAt).localeCompare(a.completedAt ?? a.updatedAt) : project ? a.order - b.order : b.id.localeCompare(a.id))), [tasks, project])
  const columns = useMemo<TableColumn<Task>[]>(() => {
    const update = (t: Task, patch: object) => act('task.update', { id: t.id, ...patch }, { quiet: true })
    const option = (only: 'priority' | 'size' | 'dueDate' | 'dueBlock') => (t: Task) => <TaskOptions only={only} value={t} of={` of “${t.title}”`} variant="ghost" onPick={patch => update(t, patch)} />
    const place = (t: Task) => choices.findIndex(c => c.value === statusValue(t, mine))
    const milestone = (t: Task) => milestones.find(m => m.id === t.milestoneId)?.title
    return [
      { id: 'title', header: 'Task', hideable: false, card: 'title', sortValue: t => t.title, searchValue: t => [t.title, ...t.labels, t.number && taskKey(t, projectOf(t)), !project && projectOf(t)?.name].join(' '),
        cell: t => <span className="task-cell"><TaskCheck status={t.status} color={customStatusOf(t, mine)?.color} title={t.title} onToggle={() => toggleDone(t)} />
          <button type="button" className={isClosed(t) ? 'cell-open done' : 'cell-open'} onClick={() => setParam('task', t.id)}>{t.title}</button></span> },
      ...(project || (scope !== 'none' && isOn('projects')) ? [{ id: 'key', header: 'Key', width: '5.5rem', sortValue: (t: Task) => (project ? t.number : t.number && `${projectOf(t)?.key}-${String(t.number).padStart(6, '0')}`), cell: (t: Task) => (t.number ? <span className="key">{taskKey(t, projectOf(t))}</span> : <span className="faint">—</span>) }] : []),
      ...(!project && scope !== 'none' && isOn('projects') ? [{ id: 'project', header: 'Project', width: '10rem', sortValue: (t: Task) => projectOf(t)?.name, searchValue: () => '', cell: (t: Task) => projectOf(t)?.name ?? <span className="faint">None</span> }] : []),
      { id: 'status', header: 'Status', width: '10rem', sortValue: place, cell: t => <StatusSelect size="s" variant="ghost" label={`Status of “${t.title}”`} record={t} of="task" onChange={patch => update(t, patch)} /> },
      { id: 'priority', header: 'Priority', width: '8rem', sortValue: t => (t.priority === 'None' ? null : PRIORITY.indexOf(t.priority)), cell: option('priority') },
      { id: 'size', header: 'Size', width: '7rem', sortValue: t => (t.size ? SIZE.indexOf(t.size) : null), cell: option('size') },
      { id: 'due', header: 'Due', width: '9.5rem', sortValue: t => t.dueDate, cell: option('dueDate') },
      { id: 'block', header: 'Day block', width: '9rem', hiddenByDefault: true, cell: option('dueBlock'),
        sortValue: t => { const b = t.dueDate && blockOf(t); return b ? DAY_BLOCK.indexOf(b) : null } },
      { id: 'done', header: 'Done', width: '11rem', hiddenByDefault: true, sortValue: t => (t.status === 'Done' ? t.completedAt : null), cell: t => (t.status === 'Done' && t.completedAt ? <time dateTime={t.completedAt}>{doneLabel(t.completedAt)}</time> : null) },
      ...(milestones.length ? [{ id: 'milestone', header: 'Milestone', width: '10rem', hiddenByDefault: true, sortValue: milestone, searchValue: () => '', cell: (t: Task) => milestone(t) ?? <span className="faint">None</span> }] : []),
    ]
  }, [project, projectOf, scope, milestones, choices, mine])
  const filters = useMemo<TableFilter<Task>[]>(() => {
    const labels = [...new Set(tasks.flatMap(t => t.labels))].sort()
    const tomorrow = plusDays(today, 1), week = plusDays(today, 6)
    return [
      { id: 'show', label: 'Show', options: [{ value: 'open', label: 'Open' }, { value: 'ready', label: 'Ready to start' }, { value: 'blocked', label: 'Waiting for others' }, { value: 'finished', label: 'Finished' }, { value: 'today', label: 'Done today' }],
        value: t => {
          if (isClosed(t)) return isDoneToday(t) ? ['finished', 'today'] : ['finished']
          const ready = !!all && isReady(t, all.byId)
          return ['open', ...(ready ? ['ready'] : t.status === 'Todo' || t.status === 'Backlog' ? ['blocked'] : [])]
        } },
      { id: 'due', label: 'Due', options: [{ value: 'late', label: 'Late' }, { value: 'today', label: 'Today' }, { value: 'tomorrow', label: 'Tomorrow' }, { value: 'week', label: 'In the next 7 days' },
        { value: 'later', label: 'Later' }, { value: 'none', label: 'No date' }],
        value: t => {
          if (!t.dueDate) return ['none']
          if (t.dueDate < today) return isClosed(t) ? [] : ['late']
          if (t.dueDate > week) return ['later']
          return ['week', ...(t.dueDate === today ? ['today'] : t.dueDate === tomorrow ? ['tomorrow'] : [])]
        } },
      { id: 'block', label: 'Day block', options: [...blockOptions, { value: 'any', label: ANY_TIME }], value: t => (t.dueDate ? blockOf(t) ?? 'any' : []) },
      { id: 'status', label: 'Status', options: choices.map(c => ({ value: c.value, label: c.label })), value: t => statusValue(t, mine) },
      { id: 'priority', label: 'Priority', options: priorityOptions({ none: false, highestFirst: true }), value: t => t.priority },
      ...(milestones.length ? [{ id: 'milestone', label: 'Milestone', options: [...milestones.map(m => ({ value: m.id, label: m.title })), { value: 'none', label: 'No milestone' }], value: (t: Task) => t.milestoneId ?? 'none' }] : []),
      ...(labels.length ? [{ id: 'label', label: 'Label', options: labels.map(l => ({ value: l, label: l })), value: (t: Task) => t.labels }] : []),
    ]
  }, [tasks, milestones, choices, mine, all, today])
  // A project's tasks have an order of their own: among those of one status, and among a task's subtasks.
  const whole = useMemo(() => (project && all ? all.list.filter(t => t.projectId === project.id) : []), [project, all])
  const listed = useMemo(() => new Set(tasks.map(t => t.id)), [tasks])
  const listOf = (t: Task) => (t.parentId && listed.has(t.parentId) ? whole.filter(x => x.parentId === t.parentId && x.status !== 'Cancelled')
    : whole.filter(x => !(x.parentId && listed.has(x.parentId)) && !isClosed(x) && statusValue(x, mine) === statusValue(t, mine))).sort((a, b) => a.order - b.order)
  const [ordered, setOrdered] = useState(true)
  const reorder = useReorder(!!project && ordered, whole, listOf, placeTask)
  if (!all || !projects) return <Ghost><TaskTable project={project} scope={scope} tasks={TASKS} empty={empty} placeholder={placeholder} /></Ghost>

  const add = <div className="rows"><AddTask placeholder={placeholder} autoFocus={!project && !tasks.length} defaults={project ? { projectId: project.id } : {}} projects={project ? undefined : projects} milestones={project ? milestones : everyMilestone} listed={project ? undefined : id => inScope(scope, id)} /></div>
  if (!tasks.length) return <Ghost on={false}><div className="stack">{add}<EmptyState art="tasks" title="No tasks yet">{empty}</EmptyState></div></Ghost>
  const actions = (t: Task, menuOnly = false) => <TaskActions task={t} project={projectOf(t)} projects={projects} milestones={milestones} menuOnly={menuOnly} step={menuOnly || isClosed(t) ? undefined : reorder.step(t)} />
  return (
    <Ghost on={false}><DataTable label="Tasks" noun={NOUN} data={rows} columns={columns} filters={filters} getRowId={t => t.id} searchPlaceholder="Find a task…" persistKey={project ? pageViewKey('tasks', project.id) : 'loose-tasks'} pageKey={scope}
      savable onStateChange={s => setOrdered(!s.sort)} bulkActions={some => taskBulkActions({ rows: some, projects, choices, byId: all.byId, labels: [...new Set(tasks.flatMap(t => t.labels))].sort() })}
      defaultView="list" defaultState={{ pageSize: 25 }} top={add} onRowOpen={t => setParam('task', t.id)} rowActions={t => actions(t, true)}
      renderCard={(t, tick) => <TaskCard task={t} project={projectOf(t)} byId={all.byId} showStatus tick={tick} />} cardsClassName="task-cards"
      views={[
        { id: 'list', label: 'List', icon: <List size={14} />, render: (shown, { narrowed, tick }) => {
          // A subtask goes under its task, which folds open, when that task is in the list too; theirs under them, as deep as they go.
          const ids = new Set(shown.map(t => t.id))
          const row = (t: Task, nested = false): React.ReactNode => <TaskRow key={t.id} task={t} project={projectOf(t)} showProject={!project && !nested} byId={all.byId} showStatus={isClosed(t)} facts={false} trailing={actions(t)} tick={tick(t)} drag={isClosed(t) && !nested ? undefined : reorder.drag(t)}
            milestone={nested ? undefined : milestones.find(m => m.id === t.milestoneId)} subtasks={k => row(k, true)} />
          return <TaskList tasks={shown.filter(t => !t.parentId || !ids.has(t.parentId))} narrowed={narrowed} row={t => row(t)} />
        }  },
        { id: 'board', label: 'Board', icon: <Columns3 size={14} />, render: (shown, { tick, sorted }) => <Board tasks={shown} projectOf={projectOf} byId={all.byId} tick={tick}
          whole={project && !sorted ? whole : undefined} add={project ? { projectId: project.id } : scope === 'project' ? undefined : {}} /> },
      ]} /></Ghost>
  )
}

const idOf = (t: Task) => t.id
/** Under their status, each with pages of its own. What is finished folds away, unless it was looked for. */
function TaskList({ tasks, narrowed, row }: { tasks: Task[]; narrowed: boolean; row: (t: Task) => React.ReactNode }) {
  const mine = useStatuses()
  const choices = useStatusChoices('task')
  const [unfold, setUnfold] = useState(false)
  const groups = ORDER.flatMap(base => choices.filter(c => c.base === base))
  const done = tasks.filter(isClosed)
  const of = (value: string) => tasks.filter(t => statusValue(t, mine) === value)
  const open = groups.flatMap(g => of(g.value)).filter(t => !isClosed(t))
  const showDone = unfold || (narrowed && !open.length)
  return <>
    {open.length > 0 && <div className="stack">{groups.map(g => {
      const here = of(g.value).filter(t => !isClosed(t))
      return here.length ? <Section key={g.value} title={<span className="status-label">{g.icon}{g.label}</span>} count={here.length}>
        <Paged items={here} size={10} noun={NOUN} label={`Pages of ${g.label}`} idOf={idOf}>{page => <div className="rows">{page.map(row)}</div>}</Paged>
      </Section> : null
    })}</div>}
    {done.length > 0 && (
      <Section title="Finished" count={done.length} actions={!(narrowed && !open.length) && <Button small variant="ghost" aria-expanded={showDone} onClick={() => setUnfold(s => !s)}>{showDone ? 'Hide' : 'Show'}</Button>}>
        {showDone && <Paged items={done} size={10} noun={NOUN} label="Pages of Finished">{page => <div className="rows">{page.map(row)}</div>}</Paged>}
      </Section>
    )}
  </>
}
