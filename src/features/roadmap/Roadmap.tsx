import React, { useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, CalendarDays, ChartGantt, Check, Flag, List, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react'
import { isClosed, type PlanMilestone, type PlanPhase } from '../../core/model/plan'
import type { Phase, Project, Task } from '../../core/model/schemas'
import { db } from '../../database/db'
import { act, actMany, useBusy, usePlan, useProjects, useTasks } from '../../app/hooks'
import { day, dueLabel, plural, todayIso } from '../../app/format'
import { openForm } from '../../app/FormDialog'
import { setParam, useRoute } from '../../app/router'
import { Button, DataTable, EmptyState, Ghost, IconButton, Menu, Paged, Pill, ScrollArea, pageViewKey, type TableColumn, type TableFilter, Fold, FoldToggle, useFolded } from '../../ui'
import { Section } from '../../app/Shell'
import { Progress } from '../projects/Projects'
import { TaskActions } from '../tasks/TaskActions'
import { DayPicker } from '../tasks/TaskOptions'
import { QuickAdd, TaskRow } from '../tasks/TaskRow'
import './roadmap.css'

export const editPhase = (projectId: string, phase?: Phase) => openForm({
  title: phase ? 'Edit phase' : 'New phase', submitLabel: phase ? 'Save' : 'Add phase',
  fields: [
    { key: 'title', label: 'Name', required: true, initial: phase?.title, placeholder: 'Build' },
    { key: 'goal', label: 'Goal', initial: phase?.goal, placeholder: 'What is true when this phase is over' },
  ],
  onSubmit: async v => { if (!(await act(phase ? 'phase.update' : 'phase.create', phase ? { id: phase.id, ...v } : { projectId, ...v }, { quiet: true }))) return 'That didn’t work.' },
})
/** A milestone with everything it can start with. On the roadmap itself a line adds one by its name. */
export async function newMilestone(project: Project) {
  const phases = (await db.phases.where('projectId').equals(project.id).toArray()).filter(p => !p.deletedAt).sort((a, b) => a.order - b.order)
  openForm({
    title: 'New milestone', description: `In ${project.name}.`, icon: <Flag size={16} />, submitLabel: 'Add milestone',
    fields: [
      { key: 'title', label: 'Name', required: true, placeholder: 'First public version' },
      { key: 'finishLine', label: 'Finish line', placeholder: 'What is true once it is reached' },
      ...(phases.length ? [{ key: 'phaseId', label: 'Phase', type: 'select' as const, half: true, initial: phases.at(-1)!.id, options: phases.map(p => ({ value: p.id, label: p.title })) }] : []),
      { key: 'targetDate', label: 'Target date', type: 'date', half: true },
    ],
    onSubmit: async v => {
      const made = await act<{ id: string }>('milestone.create', { projectId: project.id, phaseId: v.phaseId || null, title: v.title, targetDate: v.targetDate || null, ...(v.finishLine ? { finishLine: v.finishLine } : {}) })
      if (!made) return 'It wasn’t saved.'
    },
  })
}

export function Roadmap({ project }: { project: Project }) {
  const data = usePlan(project.id)
  const all = useTasks()
  const projects = useProjects()
  const [showLoose, setShowLoose] = useState(false)
  const rows = useMemo(() => (data?.plan ?? []).flatMap(p => p.milestones.map(m => ({ ...m, phase: p.phase }))), [data])
  const filters = useMemo<TableFilter<Row>[]>(() => [
    { id: 'state', label: 'State', options: Object.entries(STATE).map(([value, s]) => ({ value, label: s.text })), value: r => r.state },
    { id: 'phase', label: 'Phase', options: (data?.plan ?? []).filter(p => p.milestones.length).map(p => ({ value: p.phase?.id ?? 'none', label: p.phase?.title ?? 'Without a phase' })), value: r => r.phase?.id ?? 'none' },
    { kind: 'date-range', id: 'target', label: 'Target', value: r => r.milestone.targetDate },
  ], [data])
  if (!data || !all) return <Ghost><Roadmap project={project} /></Ghost>
  const { plan, tasks } = data
  const loose = tasks.filter(t => !t.milestoneId && !t.parentId && !isClosed(t)).sort((a, b) => a.order - b.order)
  if (!plan.length) {
    return (
      <Ghost on={false}><EmptyState art="roadmap" title="No roadmap yet" actions={<Button variant="primary" icon={<Plus size={14} />} onClick={() => editPhase(project.id)}>Add the first phase</Button>}>
        Phases are the stages of the project. Each holds milestones, and each milestone the tasks that get you there. An agent can write a first version: “plan {project.name} in DevFlow”.
      </EmptyState></Ghost>
    )
  }
  const milestones = plan.flatMap(p => p.milestones)
  const newPhase = <Button small icon={<Plus size={14} />} onClick={() => editPhase(project.id)}>New phase</Button>
  const everything = (tick?: Tick) => (
    <>
      <Phases tick={tick} plan={plan} project={project} byId={all.byId} />
      {loose.length > 0 && (
        <Section title="Not in a milestone" count={loose.length} actions={<Button small variant="ghost" aria-expanded={showLoose} onClick={() => setShowLoose(s => !s)}>{showLoose ? 'Hide' : 'Show'}</Button>}>
          {showLoose && <Paged items={loose} noun={['task', 'tasks']}>{page => <div className="rows">{page.map(t => <TaskRow key={t.id} task={t} project={project} byId={all.byId} facts={false}
            trailing={<TaskActions task={t} project={project} projects={projects ?? []} milestones={milestones.map(m => m.milestone)} />} />)}</div>}</Paged>}
        </Section>
      )}
    </>
  )
  // Nothing to search yet: only the phases, with the line that adds the first milestone.
  if (!milestones.length) return <Ghost on={false}><div className="stack"><div className="toolbar"><span className="page-spacer" />{newPhase}</div>{everything()}</div></Ghost>
  const asTick = (tick: (r: Row) => React.ReactNode): Tick => id => { const r = rows.find(x => x.milestone.id === id); return r && tick(r) }
  /** The plan with only what the search and filters leave. */
  const only = (shown: Row[]) => { const ids = new Set(shown.map(r => r.milestone.id)); return plan.map(p => ({ ...p, milestones: p.milestones.filter(m => ids.has(m.milestone.id)) })).filter(p => p.milestones.length) }
  return (
    <Ghost on={false}><DataTable label="Milestones" noun={['milestone', 'milestones']} data={rows} columns={COLUMNS} filters={filters} getRowId={r => r.milestone.id} searchPlaceholder="Find a milestone…" persistKey={pageViewKey('roadmap', project.id)}
      defaultView="list" actions={newPhase} bulkActions={() => [{ id: 'trash', label: 'Move to Trash', icon: <Trash2 size={15} />, danger: true, run: async (some, clear) => { if (await actMany('milestone.delete', some.map(r => ({ id: r.milestone.id })), n => `Moved ${plural(n, 'milestone')} to Trash`)) clear() } }]} onRowOpen={r => setParam('milestone', r.milestone.id)}
      views={[
        { id: 'list', label: 'List', icon: <List size={14} />, sortable: false, render: (shown, { narrowed, tick }) => (narrowed ? <Phases tick={asTick(tick)} plan={only(shown)} project={project} byId={all.byId} found /> : everything(asTick(tick))) },
        { id: 'timeline', label: 'Timeline', icon: <ChartGantt size={14} />, sortable: false, render: (shown, { tick }) => <Timeline tick={asTick(tick)} plan={only(shown)} /> },
      ]} /></Ghost>
  )
}

/** The box that ticks a milestone. */
type Tick = (id: string) => React.ReactNode
type Row = PlanMilestone & { phase: Phase | null }

export const STATE = { done: { text: 'Finished', tone: 'green' }, active: { text: 'In progress', tone: 'accent' }, late: { text: 'Late', tone: 'red' }, upcoming: { text: 'Upcoming', tone: undefined } } as const

const StatePill = ({ state }: { state: PlanMilestone['state'] }) => <Pill tone={STATE[state].tone}>{STATE[state].text}</Pill>
const COLUMNS: TableColumn<Row>[] = [
  { id: 'title', header: 'Milestone', hideable: false, card: 'title', sortValue: r => r.milestone.title, searchValue: r => `${r.milestone.title} ${r.milestone.finishLine}`, cell: r => <button type="button" className="cell-open" onClick={() => setParam('milestone', r.milestone.id)}>{r.milestone.title}</button> },
  { id: 'phase', header: 'Phase', width: '11rem', card: 'subtitle', sortValue: r => r.phase?.order, searchValue: r => r.phase?.title ?? '', cell: r => r.phase?.title ?? 'Without a phase' },
  { id: 'state', header: 'State', width: '8rem', card: 'badge', exportValue: r => STATE[r.state].text, sortValue: r => ['late', 'active', 'upcoming', 'done'].indexOf(r.state), cell: r => <StatePill state={r.state} /> },
  { id: 'progress', header: 'Progress', width: '12rem', card: 'plain', exportValue: r => `${r.state === 'done' ? 100 : r.progress.percent}%`, sortValue: r => (r.state === 'done' ? 100 : r.progress.percent), cell: r => <Progress percent={r.state === 'done' ? 100 : r.progress.percent} label={`${r.milestone.title}: progress`} /> },
  { id: 'tasks', header: 'Tasks', width: '6rem', align: 'end', card: 'meta', cardCell: r => (r.progress.total ? `${r.progress.done} of ${plural(r.progress.total, 'task')}` : 'No tasks'), exportValue: r => `${r.progress.done} of ${r.progress.total}`, sortValue: r => r.progress.total, cell: r => (r.progress.total ? `${r.progress.done} of ${r.progress.total}` : <span className="faint">None</span>) },
  { id: 'target', header: 'Target', width: '9rem', align: 'end', card: 'meta', cardCell: r => r.milestone.targetDate && `by ${day(r.milestone.targetDate)}`, sortValue: r => r.milestone.targetDate, cell: r => (r.milestone.targetDate ? day(r.milestone.targetDate) : <span className="faint">No date</span>) },
]

/** The phases from first to last, each a list of milestones on one line. The milestone to work on now is open. */
function Phases({ plan, project, byId, found, tick }: { tick?: Tick; plan: PlanPhase[]; project: Project; byId: Map<string, Task>; /** What a search left: all of it open, with nothing to add or move. */ found?: boolean }) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const phases = plan.filter(p => p.phase).map(p => p.phase!.id)
  const current = found ? undefined : plan.flatMap(p => p.milestones).find(m => m.state !== 'done')?.milestone.id
  const move = (id: string, by: number) => {
    const i = phases.indexOf(id), ids = [...phases]
    ids.splice(i, 1); ids.splice(i + by, 0, id)
    act('phase.reorder', { ids }, { quiet: true })
  }
  return <>{plan.map(({ phase, milestones }, i) => {
    const key = phase?.id ?? 'none'
    const reached = milestones.filter(m => m.state === 'done').length
    // A finished phase folds away: what is left to do is what people come for.
    const finished = milestones.length > 0 && reached === milestones.length
    const shown = found || !finished || open.has(key)
    return (
      <section key={key} className="rm-phase" aria-label={phase?.title ?? 'Milestones without a phase'}>
        <header>
          <div className="rm-phase-title">
            <h2>{phase?.title ?? 'Without a phase'}</h2>
            {phase?.goal && <p>{phase.goal}</p>}
          </div>
          {milestones.length > 0 && !found && (finished
            ? <Button small variant="ghost" aria-expanded={shown} icon={shown ? undefined : <Check size={14} className="rm-check" />} onClick={() => setOpen(o => { const n = new Set(o); if (!n.delete(key)) n.add(key); return n })}>{shown ? 'Hide' : `${plural(reached, 'milestone')} reached`}</Button>
            : <span className="rm-count">{reached} of {milestones.length}</span>)}
          {phase && !found && <Menu label={`Actions for ${phase.title}`} placement="bottom-end" onPick={(v: string) => (v === 'edit' ? editPhase(project.id, phase) : v === 'trash' ? act('phase.delete', { id: phase.id }) : move(phase.id, v === 'up' ? -1 : 1))}
            items={[{ value: 'edit', label: 'Edit', icon: <Pencil size={14} /> }, { value: 'up', label: 'Move earlier', icon: <ArrowUp size={14} />, disabled: i === 0 }, { value: 'down', label: 'Move later', icon: <ArrowDown size={14} />, disabled: i === phases.length - 1 }, 'divider', { value: 'trash', label: 'Move to Trash', icon: <Trash2 size={14} />, danger: true }]}
            trigger={p => <IconButton small label={`Actions for ${phase.title}`} {...p}><MoreHorizontal size={16} /></IconButton>} />}
        </header>
        {shown && (
          <div className="card rm-card">
            {milestones.length > 0 && <ol>{milestones.map(m => <MilestoneItem key={m.milestone.id} tick={tick?.(m.milestone.id)} item={m} current={m.milestone.id === current} project={project} byId={byId} />)}</ol>}
            {!found && <AddMilestone projectId={project.id} phaseId={phase?.id ?? null} />}
          </div>
        )}
      </section>
    )
  })}</>
}

const TASKS_SHOWN = 6

function MilestoneItem({ item: { milestone: m, tasks, progress, state }, current, project, byId, tick }: { tick?: React.ReactNode; item: PlanMilestone; current: boolean; project: Project; byId: Map<string, Task> }) {
  const selected = useRoute().params.get('milestone') === m.id
  const [expanded, toggle] = useFolded(`milestone:${m.id}`, current)
  const open = () => setParam('milestone', m.id)
  const top = tasks.filter(t => !t.parentId)
  const left = top.filter(t => !isClosed(t)).sort((a, b) => Number(b.status === 'In Progress') - Number(a.status === 'In Progress'))
  // A reached milestone shows what was done in it; otherwise what is left.
  const shown = left.length ? left : top.filter(isClosed)
  const body = `milestone-tasks-${m.id}`
  return (
    <li className="rm-item" data-state={state} data-current={current || undefined} data-expanded={expanded || undefined}>
      <div className="rm-row" data-selected={selected || undefined}>
        <button type="button" className="row-open" aria-label={`Open milestone ${m.title}`} onClick={() => { if (!expanded) toggle(); open() }} />
        {tick}
        <Ring percent={state === 'done' ? 100 : progress.percent} done={state === 'done'} />
        <div className="rm-main">
          <h3>{m.title}</h3>
          {m.finishLine && state !== 'done' && <p>{m.finishLine}</p>}
        </div>
        <div className="rm-meta">
          {progress.total > 0 && state !== 'done' && <span>{progress.done} of {plural(progress.total, 'task')}</span>}
          {state === 'late' ? <Pill tone="red">{dueLabel(m.targetDate)!.text}</Pill> : state === 'done' ? <span>{day(m.completedAt!.slice(0, 10))}</span> : m.targetDate && <span>by {day(m.targetDate)}</span>}
          <FoldToggle className="rm-fold" open={expanded} onToggle={toggle} controls={body} label={expanded ? `Hide the tasks of ${m.title}` : `Show the tasks of ${m.title}`} />
        </div>
      </div>
      <Fold open={expanded} id={body}>
        <div className="rm-now">
          {shown.slice(0, TASKS_SHOWN).map(function row(t: Task): React.ReactNode { return <TaskRow key={t.id} task={t} project={project} byId={byId} subtasks={row} /> })}
          {shown.length > TASKS_SHOWN && <button type="button" className="rm-more" onClick={open}>{plural(shown.length - TASKS_SHOWN, 'more task')}</button>}
          {state !== 'done' && <QuickAdd defaults={{ projectId: project.id, milestoneId: m.id }} placeholder={tasks.length ? 'Add a task…' : 'What has to be done for it? Add a task…'} />}
          {state === 'done' && !shown.length && <p className="rm-none">No tasks in it.</p>}
        </div>
      </Fold>
    </li>
  )
}

/** How far a milestone is, as a ring that fills; a check once it is reached. */
function Ring({ percent, done }: { percent: number; done: boolean }) {
  return (
    <span className="rm-ring" data-done={done || undefined} role="img" aria-label={done ? 'Reached' : `${percent}% done`}>
      {done ? <Check size={13} strokeWidth={3} aria-hidden="true" /> : <svg viewBox="0 0 22 22" aria-hidden="true"><circle cx="11" cy="11" r="9" />{percent > 0 && <circle cx="11" cy="11" r="9" className="on" pathLength={100} strokeDasharray={`${percent} 100`} />}</svg>}
    </span>
  )
}

/** A milestone in one line: its name, and a date once you type. The rest (finish line, start) is in the milestone itself. */
function AddMilestone({ projectId, phaseId }: { projectId: string; phaseId: string | null }) {
  const [title, setTitle] = useState('')
  const [date, setDate] = useState<string | null>(null)
  const [busy, run] = useBusy()
  const input = useRef<HTMLInputElement>(null)
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim() || busy) return
    run(async () => { if (await act('milestone.create', { projectId, phaseId, title: title.trim(), targetDate: date }, { quiet: true })) { setTitle(''); setDate(null); input.current?.focus() } })
  }
  return (
    <form className="quick-add rm-add" onSubmit={submit}>
      <span className="quick-add-plus" aria-hidden="true">+</span>
      <input ref={input} className="input bare" value={title} onChange={e => setTitle(e.target.value)} placeholder="Add a milestone…" aria-label="Add a milestone" />
      {title.trim() && <><DayPicker size="s" variant="ghost" label="Target date" name="Target date" icon={<CalendarDays size={13} />} value={date} onChange={setDate} /><Button small type="submit" variant="primary" disabled={busy}>Add</Button></>}
    </form>
  )
}

const DAY = 86_400_000
const ms = (d: string) => Date.parse(`${d}T00:00:00Z`)
const iso = (n: number) => new Date(n).toISOString().slice(0, 10)

/** Milestones with dates as bars over months. A milestone without a start begins when the one before it ends. */
function Timeline({ plan, tick }: { plan: PlanPhase[]; tick: Tick }) {
  const today = todayIso()
  const bars = useMemo(() => {
    let cursor: string | null = null
    return plan.map(p => ({
      phase: p.phase,
      items: p.milestones.map(x => {
        const m = x.milestone
        const end = m.targetDate ?? (m.completedAt?.slice(0, 10) ?? null)
        if (!end) return { ...x, start: null, end: null }
        const guess = cursor && cursor < end ? cursor : iso(ms(end) - 14 * DAY)
        const start = m.startDate && m.startDate <= end ? m.startDate : guess
        cursor = end
        return { ...x, start, end }
      }),
    }))
  }, [plan])
  const dated = bars.flatMap(b => b.items).filter(i => i.end)
  if (!dated.length) return <EmptyState art="timeline" title="No dates yet">Give a milestone a target date (open it in the list) and it appears here.</EmptyState>
  const first = [...dated.map(d => d.start!), today].sort()[0], last = [...dated.map(d => d.end!), today].sort().at(-1)!
  const from = ms(`${first.slice(0, 7)}-01`)
  const months: { label: string; at: number }[] = []
  let to = from
  for (const d = new Date(from); d.getTime() <= ms(last) || months.length < 3; d.setUTCMonth(d.getUTCMonth() + 1)) {
    months.push({ at: d.getTime(), label: d.toLocaleDateString(undefined, { month: 'short', timeZone: 'UTC', ...(d.getUTCMonth() === 0 || !months.length ? { year: 'numeric' } : {}) }) })
    const next = new Date(d); next.setUTCMonth(next.getUTCMonth() + 1); to = next.getTime()
  }
  const pct = (t: number) => ((t - from) / (to - from)) * 100
  return (
    <ScrollArea axis="x" className="card gantt-scroll" focusable={false}>
      <div className="gantt" style={{ minWidth: `${14 + months.length * 7}rem` }}>
        <div className="gantt-head"><span />{/* labels column */}<div>{months.map(m => <span key={m.at} style={{ left: `${pct(m.at)}%` }}>{m.label}</span>)}</div></div>
        <div className="gantt-body">
          <div className="gantt-lines" aria-hidden="true">{months.map(m => <i key={m.at} style={{ left: `${pct(m.at)}%` }} />)}<i className="now" style={{ left: `${pct(ms(today))}%` }} /></div>
          {bars.map(b => (
            <React.Fragment key={b.phase?.id ?? 'none'}>
              {b.items.length > 0 && <div className="gantt-phase">{b.phase?.title ?? 'Without a phase'}</div>}
              {b.items.map(i => (
                <div key={i.milestone.id} className="gantt-row">
                  <span className="gantt-name">{tick(i.milestone.id)}<button type="button" className="gantt-label" onClick={() => setParam('milestone', i.milestone.id)}>{i.milestone.title}</button></span>
                  <div className="gantt-track">
                    {i.end ? <button type="button" className="gantt-bar" data-state={i.state} style={{ left: `${pct(ms(i.start!))}%`, width: `max(0.75rem, ${pct(ms(i.end) + DAY) - pct(ms(i.start!))}%)` }}
                      title={`${i.milestone.title}: ${day(i.start!)} to ${day(i.end)}, ${i.progress.percent}%`} aria-label={`${i.milestone.title}, ${day(i.start!)} to ${day(i.end)}, ${STATE[i.state].text}`} onClick={() => setParam('milestone', i.milestone.id)}>
                      <i style={{ width: `${i.state === 'done' ? 100 : i.progress.percent}%` }} /></button>
                      : <span className="faint">No date</span>}
                  </div>
                </div>
              ))}
            </React.Fragment>
          ))}
        </div>
      </div>
    </ScrollArea>
  )
}
