import React, { useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, ChartGantt, Flag, MoreHorizontal, Pencil, Plus, Route as RouteIcon, Trash2 } from 'lucide-react'
import { isClosed, type PlanMilestone, type PlanPhase } from '../../core/model/plan'
import type { Phase, Project } from '../../core/model/schemas'
import { act, usePlan } from '../../app/hooks'
import { day, plural, todayIso } from '../../app/format'
import { openForm } from '../../app/FormDialog'
import { setParam, useRoute } from '../../app/router'
import { Button, EmptyState, IconButton, Menu, Pill, ScrollArea, Segmented, Skeleton } from '../../ui'
import { TaskRow } from '../tasks/TaskRow'

const editPhase = (projectId: string, phase?: Phase) => openForm({
  title: phase ? 'Edit phase' : 'New phase', submitLabel: phase ? 'Save' : 'Add phase',
  fields: [
    { key: 'title', label: 'Name', required: true, initial: phase?.title, placeholder: 'Build' },
    { key: 'goal', label: 'Goal', initial: phase?.goal, placeholder: 'What is true when this phase is over' },
  ],
  onSubmit: async v => { if (!(await act(phase ? 'phase.update' : 'phase.create', phase ? { id: phase.id, ...v } : { projectId, ...v }, { quiet: true }))) return 'That didn’t work.' },
})
const addMilestone = (projectId: string, phaseId: string | null) => openForm({
  title: 'New milestone', submitLabel: 'Add milestone',
  fields: [
    { key: 'title', label: 'Name', required: true, placeholder: 'Sign-in works' },
    { key: 'finishLine', label: 'Finish line', placeholder: 'A new user signs in and sees their repos', hint: 'How anyone could check that it’s reached.' },
    { key: 'startDate', label: 'Start', type: 'date', half: true }, { key: 'targetDate', label: 'Target', type: 'date', half: true },
  ],
  onSubmit: async v => { if (!(await act('milestone.create', { projectId, phaseId, title: v.title, finishLine: v.finishLine, startDate: v.startDate || null, targetDate: v.targetDate || null }, { quiet: true }))) return 'Check the dates and try again.' },
})

export function Roadmap({ project }: { project: Project }) {
  const data = usePlan(project.id)
  const [view, setView] = useState<'path' | 'timeline'>('path')
  if (!data) return <Skeleton />
  const { plan, tasks } = data
  const byId = new Map(tasks.map(t => [t.id, t]))
  const loose = tasks.filter(t => !t.milestoneId && !t.parentId && !isClosed(t)).sort((a, b) => a.order - b.order)
  if (!plan.length) {
    return (
      <EmptyState icon={<Flag size={18} />} title="No roadmap yet" actions={<Button variant="primary" icon={<Plus size={14} />} onClick={() => editPhase(project.id)}>Add the first phase</Button>}>
        Phases are the stages of the project. Each holds milestones, and each milestone the tasks that get you there. An agent can write a first version: “plan {project.name} in DevFlow”.
      </EmptyState>
    )
  }
  return (
    <div className="stack">
      <div className="toolbar">
        <Segmented size="s" label="View" value={view} onChange={setView} options={[{ value: 'path', label: 'Path', icon: <RouteIcon size={14} /> }, { value: 'timeline', label: 'Timeline', icon: <ChartGantt size={14} /> }]} />
        <span className="page-spacer" />
        <Button small icon={<Plus size={14} />} onClick={() => editPhase(project.id)}>Phase</Button>
      </div>
      {view === 'path' ? <Path plan={plan} project={project} /> : <Timeline plan={plan} />}
      {loose.length > 0 && view === 'path' && (
        <section className="section"><div className="section-head"><h2>Not on the roadmap <span className="count">{loose.length}</span></h2></div>
          <div className="rows">{loose.slice(0, 20).map(t => <TaskRow key={t.id} task={t} project={project} byId={byId} />)}</div></section>
      )}
    </div>
  )
}

export const STATE = { done: { text: 'Finished', tone: 'green' }, active: { text: 'In progress', tone: 'accent' }, late: { text: 'Late', tone: 'red' }, upcoming: { text: 'Upcoming', tone: undefined } } as const

/** Phases side by side; in each, milestones hang on one line in the order they're reached. */
function Path({ plan, project }: { plan: PlanPhase[]; project: Project }) {
  const phases = plan.filter(p => p.phase).map(p => p.phase!.id)
  const current = plan.flatMap(p => p.milestones).find(m => m.state !== 'done')?.milestone.id
  const move = (id: string, by: number) => {
    const i = phases.indexOf(id), ids = [...phases]
    ids.splice(i, 1); ids.splice(i + by, 0, id)
    act('phase.reorder', { ids }, { quiet: true })
  }
  return (
    <ScrollArea axis="x" className="path-scroll" innerClassName="path" focusable={false}>
      {plan.map(({ phase, milestones, progress }, i) => (
        <section key={phase?.id ?? 'none'} className="path-phase" data-done={(milestones.length > 0 && milestones.every(m => m.state === 'done')) || undefined} aria-label={phase?.title ?? 'Milestones without a phase'}>
          <header>
            <div className="path-phase-top">
              <h2>{phase ? <><span className="path-no">{i + 1}</span>{phase.title}</> : 'Without a phase'}</h2>
              <span className="num">{progress.percent}%</span>
              {phase && <Menu label={`Actions for ${phase.title}`} placement="bottom-end" onPick={(v: string) => (v === 'edit' ? editPhase(project.id, phase) : v === 'trash' ? act('phase.delete', { id: phase.id }) : move(phase.id, v === 'left' ? -1 : 1))}
                items={[{ value: 'edit', label: 'Edit', icon: <Pencil size={14} /> }, { value: 'left', label: 'Move earlier', icon: <ArrowLeft size={14} />, disabled: i === 0 }, { value: 'right', label: 'Move later', icon: <ArrowRight size={14} />, disabled: i === phases.length - 1 }, 'divider', { value: 'trash', label: 'Move to Trash', icon: <Trash2 size={14} />, danger: true }]}
                trigger={p => <IconButton small label={`Actions for ${phase.title}`} {...p}><MoreHorizontal size={15} /></IconButton>} />}
            </div>
            <progress max={100} value={progress.percent} aria-label={`${phase?.title ?? 'No phase'}: progress`} />
            {phase?.goal && <p className="muted">{phase.goal}</p>}
          </header>
          <ol className="path-line">
            {milestones.map(m => <MilestoneNode key={m.milestone.id} item={m} current={m.milestone.id === current} />)}
            <li className="path-add"><button type="button" className="placeholder-btn" onClick={() => addMilestone(project.id, phase?.id ?? null)}><Plus size={13} />Milestone</button></li>
          </ol>
        </section>
      ))}
    </ScrollArea>
  )
}

function MilestoneNode({ item: { milestone: m, tasks, progress, state }, current }: { item: PlanMilestone; current: boolean }) {
  const selected = useRoute().params.get('milestone') === m.id
  const top = tasks.filter(t => !t.parentId)
  const shown = current ? top.filter(t => !isClosed(t)).slice(0, 4) : []
  return (
    <li className="path-milestone" data-state={state} data-current={current || undefined} data-selected={selected || undefined}>
      <span className="path-dot" aria-hidden="true">{state === 'done' && <Check size={11} strokeWidth={3} />}</span>
      <div className="path-card">
        <button type="button" className="row-open" aria-label={`Open milestone ${m.title}`} onClick={() => setParam('milestone', m.id)} />
        <h3>{m.title}</h3>
        {m.finishLine && state !== 'done' && <p className="muted">{m.finishLine}</p>}
        {shown.length > 0 && <ul>{shown.map(t => <li key={t.id} data-status={t.status}>{t.title}</li>)}{top.filter(t => !isClosed(t)).length > 4 && <li className="faint">{top.filter(t => !isClosed(t)).length - 4} more</li>}</ul>}
        <p className="path-meta">
          <span>{progress.total ? `${progress.done} of ${plural(progress.total, 'task')}` : 'No tasks yet'}</span>
          {state === 'late' ? <Pill tone="red">Due {day(m.targetDate!)}</Pill> : m.targetDate && state !== 'done' ? <span>by {day(m.targetDate)}</span> : state === 'done' ? <span>{day(m.completedAt!.slice(0, 10))}</span> : null}
        </p>
      </div>
    </li>
  )
}

const DAY = 86_400_000
const ms = (d: string) => Date.parse(`${d}T00:00:00Z`)
const iso = (n: number) => new Date(n).toISOString().slice(0, 10)

/** Milestones with dates as bars over months. A milestone without a start begins when the one before it ends. */
function Timeline({ plan }: { plan: PlanPhase[] }) {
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
  if (!dated.length) return <EmptyState icon={<ChartGantt size={18} />} title="No dates yet">Give a milestone a target date (open it on the path) and it appears here.</EmptyState>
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
                  <button type="button" className="gantt-label" onClick={() => setParam('milestone', i.milestone.id)}>{i.milestone.title}</button>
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
