import { ArrowDown, ArrowUp, CalendarCheck, CalendarDays, CalendarPlus, Check, Flag, Layers, MapPin, MoreHorizontal, RotateCcw, Trash2 } from 'lucide-react'
import { isClosed, milestoneState, progressOf } from '@devflow/core/model/plan'
import type { Milestone, Project, Task } from '@devflow/core/model/schemas'
import { Button, ButtonLink, IconButton, Menu, Pill, Select, WindowPanel, useWindow, Paged } from '@devflow/ui'
import { act, copyLocation, usePlan, useRecord } from '@devflow/kit/data/hooks'
import { plural, todayIso } from '@devflow/kit/data/format'
import { href } from '@devflow/kit/routing/router'
import { useDeadlines } from '@devflow/kit/calendar/deadlines'
import { EditableText } from '@devflow/kit/forms/EditableText'
import { confirmAction } from '@devflow/kit/forms/FormDialog'
import { QuickAdd, TaskRow } from '@devflow/kit/tasks/TaskRow'
import { placeTask, useReorder } from '@devflow/kit/data/useReorder'
import { GripDots } from '@devflow/ui/drag'
import { HistoryList } from '@devflow/kit/activity/HistoryList'
import { STATE } from './Roadmap'
import { DayPicker } from '@devflow/kit/tasks/TaskOptions'
import '@devflow/kit/layout/detail.css'
import { DetailShape } from '@devflow/kit/layout/DetailShape'
import { DetailSide } from '@devflow/kit/layout/DetailSide'

export function MilestoneDetail({ id }: { id: string }) {
  const milestone = useRecord('milestone', id)
  if (milestone === undefined) return <DetailShape label="Milestone details" />
  if (!milestone || milestone.deletedAt) return <WindowPanel label="Milestone details"><p className="muted">This milestone was deleted. It may be in Trash.</p></WindowPanel>
  return <Body milestone={milestone} />
}

function Body({ milestone: m }: { milestone: Milestone }) {
  const { close } = useWindow()
  const data = usePlan(m.projectId)
  const project = useRecord('project', m.projectId)
  if (!data || project === undefined) return <DetailShape label="Milestone details" />
  if (!project) return null
  const tasks = data.tasks.filter(t => t.milestoneId === m.id).sort((a, b) => a.order - b.order)
  const top = tasks.filter(t => !t.parentId)
  const open = top.filter(t => !isClosed(t))
  const byId = new Map(data.tasks.map(t => [t.id, t]))
  const progress = progressOf(tasks)
  const state = milestoneState(m, tasks, todayIso())
  const siblings = data.plan.find(p => p.milestones.some(x => x.milestone.id === m.id))?.milestones.map(x => x.milestone.id) ?? []
  const at = siblings.indexOf(m.id)
  const update = (patch: Partial<Milestone>) => act('milestone.update', { id: m.id, ...patch }, { quiet: true })
  const complete = (done: boolean) => act('milestone.complete', { id: m.id, done })
  const pick = (v: string) => {
    if (v === 'trash') return act('milestone.delete', { id: m.id }).then(ok => { if (ok) close() })
    if (v === 'locate') return copyLocation('milestone', m.id)
    const ids = [...siblings]
    ids.splice(at, 1); ids.splice(at + (v === 'up' ? -1 : 1), 0, m.id)
    // Order runs through the whole project, so every phase's milestones are sent along.
    const all = data.plan.flatMap(p => (p.milestones.some(x => x.milestone.id === m.id) ? ids : p.milestones.map(x => x.milestone.id)))
    act('milestone.reorder', { ids: all }, { quiet: true })
  }
  return (
    <WindowPanel label="Milestone details" name={m.title} header={<>
      <span className="detail-crumb"><Flag size={14} /><span>Milestone</span><Pill tone={STATE[state].tone}>{STATE[state].text}</Pill></span>
      <Menu label="Milestone actions" placement="bottom-end" onPick={pick} items={[{ value: 'up', label: 'Move earlier', icon: <ArrowUp size={14} />, disabled: at <= 0 }, { value: 'down', label: 'Move later', icon: <ArrowDown size={14} />, disabled: at === siblings.length - 1 }, { value: 'locate', label: 'Copy location for AI', icon: <MapPin size={14} /> }, 'divider', { value: 'trash', label: 'Move to Trash', icon: <Trash2 size={14} />, danger: true }]}
        trigger={p => <IconButton small label="Milestone actions" {...p}><MoreHorizontal size={16} /></IconButton>} /></>}>
      <EditableText className="detail-title" value={m.title} label="Title" onSave={title => title && update({ title })} />
      <div className="finish-line"><h2>Finish line</h2><EditableText value={m.finishLine} label="Finish line" placeholder="How can anyone tell it’s reached?" onSave={finishLine => update({ finishLine })} /></div>
      <div className="detail-split">
      <DetailSide>
      <dl className="props">
        <dt><Layers size={14} />Phase</dt><dd><Select label="Phase" value={m.phaseId} allowEmpty="None" options={data.plan.filter(p => p.phase).map(p => ({ value: p.phase!.id, label: p.phase!.title }))} onChange={phaseId => update({ phaseId })} /></dd>
        <dt><CalendarDays size={14} />Start</dt><dd><DayPicker label="Start date" value={m.startDate} onChange={startDate => update({ startDate })} /></dd>
        <dt><CalendarDays size={14} />Target</dt><dd><DayPicker label="Target date" value={m.targetDate} onChange={targetDate => update({ targetDate })} /></dd>
      </dl>
      <InCalendar milestone={m} />
      <div className="goal-progress"><progress max={100} value={progress.percent} aria-label="Milestone progress" /><p><strong>{progress.percent}%</strong> done</p></div>
      <div className="button-row">{m.completedAt ? <Button small icon={<RotateCcw size={13} />} onClick={() => complete(false)}>Reopen</Button>
        : <Button small variant={open.length || !top.length ? undefined : 'primary'} icon={<Check size={13} />} onClick={() => (open.length
          ? confirmAction('Finish this milestone?', `${plural(open.length, 'open task')} will stay open.`, 'Finish anyway', () => complete(true)) : complete(true))}>Finish line reached</Button>}</div>
      </DetailSide>
      <div className="detail-main">
      <section className="section">
        <div className="section-head"><h2>Tasks {top.length > 0 && <span className="count">{top.length}</span>}</h2></div>
        <Paged items={top} noun={['task', 'tasks']} label="Pages of Tasks" idOf={idOf}>{page => <div className="rows">
          <OrderedTasks tasks={top} shown={page} all={data.tasks} project={project} byId={byId} /><QuickAdd defaults={{ projectId: m.projectId, milestoneId: m.id }} />
        </div>}</Paged>
      </section>
      <HistoryList targetId={m.id} />
      </div>
      </div>
    </WindowPanel>
  )
}

const idOf = (t: Task) => t.id
/** Its tasks, put in order by dragging a row, or from the menu on its six dots (touch, keyboard). */
function OrderedTasks({ tasks, shown, all, project, byId }: { tasks: Task[]; /** Those on this page. */ shown: Task[]; all: readonly Task[]; project: Project; byId: Map<string, Task> }) {
  const { drag, step } = useReorder(tasks.length > 1, all, () => tasks, placeTask)
  return <>{shown.map(t => {
    const by = step(t)
    return <TaskRow key={t.id} task={t} project={project} byId={byId} drag={drag(t)}
      tick={by && <Menu label={`Move “${t.title}”`} placement="bottom-end" onPick={(v: 'up' | 'down') => void by[v]?.()}
        items={[{ value: 'up', label: 'Move up', icon: <ArrowUp size={14} />, disabled: !by.up }, { value: 'down', label: 'Move down', icon: <ArrowDown size={14} />, disabled: !by.down }]}
        trigger={p => <button type="button" className="row-grip" aria-label={`Move “${t.title}”`} title="Drag to move, or click for more" {...p}><GripDots /></button>} />} />
  })}</>
}

/** The roadmap in Google Calendar: each milestone as its days, start to target, in the DevFlow calendar. */
function InCalendar({ milestone: m }: { milestone: Milestone }) {
  const { connected, on, busy, status, toggle } = useDeadlines()
  if (!connected || on === null || m.completedAt) return null
  const days = m.startDate && m.targetDate && m.startDate < m.targetDate ? 'from its start to its target' : 'on its target date'
  return (
    <div className="ms-calendar" data-on={on || undefined}>
      <span className="key-icon ms-calendar-icon" data-off={!on || undefined} aria-hidden="true">{on ? <CalendarCheck size={15} /> : <CalendarPlus size={15} />}</span>
      <div className="ms-calendar-text">
        <strong>{on ? 'In Google Calendar' : 'Google Calendar'}</strong>
        <p>{!m.targetDate ? 'Needs a target date.'
          : on ? (status && !status.ok ? status.error : `In the DevFlow calendar, ${days}.`)
          : 'Syncs milestones and due dates both ways.'}</p>
      </div>
      {on ? <ButtonLink size="s" variant="ghost" href={href('google/calendar')}>Open</ButtonLink>
        : <Button size="s" disabled={busy || !m.targetDate} onClick={() => void toggle(true)}>{busy ? 'Adding…' : 'Add to Calendar'}</Button>}
    </div>
  )
}
