import { plural } from '@devflow/kit/data/format'
import { isOn } from '@devflow/core/modules/flags'
import React, { useState } from 'react'
import { Ban, Bot, MoreHorizontal, Plus } from 'lucide-react'
import { activeClaim, isClosed, openBlockers, taskKey } from '@devflow/core/model/plan'
import type { Project, Task } from '@devflow/core/model/schemas'
import { IconButton, Menu, Pill, ScrollArea } from '@devflow/ui'
import { act } from '@devflow/kit/data/hooks'
import { dueLabel } from '@devflow/kit/data/format'
import { setParam, useRoute } from '@devflow/kit/routing/router'
import { NEW_STATUS, statusForm, statusPatch, statusValue, useStatusChoices, useStatuses, StatusLabel, type StatusChoice } from '@devflow/kit/layout/status'
import { DoneAt, LinkMark, priorityTone, QuickAdd, RepeatMark } from '@devflow/kit/tasks/TaskRow'
import { placeTask } from '@devflow/kit/data/useReorder'

/** What a column shows at first, and how much more at a time. */
const COLUMN_SHOWN = 20

/** A task as a card: on the board, and in the cards view, where it also says its status. */
export function TaskCard({ task: t, project, byId, draggable, showStatus, tick, drop }: { /** The box that ticks it. */ tick?: React.ReactNode; /** On which side of it what is dragged would go. */ drop?: 'before' | 'after'; task: Task; project?: Project; byId: Map<string, Task>; draggable?: boolean; showStatus?: boolean }) {
  const selected = useRoute().params.get('task') === t.id
  const now = statusValue(t, useStatuses())
  const choices = useStatusChoices('task')
  const closed = isClosed(t)
  const due = dueLabel(t.dueDate, closed, t.dueTime, t.dueBlock)
  const tone = closed ? undefined : priorityTone(t.priority)
  const waits = closed ? [] : openBlockers(t, byId)
  const claim = activeClaim(t)
  return (
    <article className="item-card board-card" draggable={draggable} data-selected={selected} data-task={t.id} data-drop={drop}
      onDragStart={draggable ? e => { e.dataTransfer.setData('text/devflow-task', t.id); e.dataTransfer.effectAllowed = 'move' } : undefined}>
      <button className="row-open" aria-label={`Open ${t.title}`} onClick={() => setParam('task', t.id)} />
      <div className="board-card-top">
        {tick}
        {(project || isOn('projects')) && <span className="key">{t.number ? taskKey(t, project) : 'Unsorted'}</span>}
        {showStatus && <StatusLabel record={t} />}
        <Menu label={`Move ${t.title}`} onPick={(v: string) => {
          const to = choices.find(c => c.value === v)
          if (to) act('task.update', { id: t.id, ...statusPatch(to) })
          else statusForm('task', { base: t.status, then: s => act('task.update', { id: t.id, customStatus: s.id }, { quiet: true }) })
        }}
          items={[...choices.map(c => ({ value: c.value, label: c.label, icon: c.icon, checked: c.value === now })), 'divider', NEW_STATUS]}
          trigger={props => <IconButton small label={`Change status of ${t.title}`} className="board-card-menu" {...props}><MoreHorizontal size={14} /></IconButton>} />
      </div>
      <p className={closed ? 'done' : ''}>{t.title}</p>
      {(claim || waits.length || t.links.length || tone || t.size || due || t.repeat || t.completedAt) ? <div className="board-card-meta">
        {claim && <span className="claim"><Bot size={13} />{claim.agent}</span>}
        {waits.length > 0 && <span className="waits" title={waits.map(w => w.title).join(', ')}><Ban size={12} />{waits.length === 1 && project ? taskKey(waits[0], project) : plural(waits.length, 'task')}</span>}
        {tone && <Pill tone={tone}>{t.priority}</Pill>}
        <DoneAt task={t} />
        {due && !(t.status === 'Done' && t.completedAt) && (due.tone ? <Pill tone={due.tone}>{due.text}</Pill> : <span>{due.text}</span>)}
        <LinkMark task={t} />
        <RepeatMark task={t} />
        {t.size && <span className="size">{t.size}</span>}
      </div> : null}
    </article>
  )
}

/** Kanban by status, the person's own ones too. Drag a card to another column, or use its menu (keyboard, touch). Each column keeps the order it is given. */
export function Board({ tasks, projectOf, byId, tick, whole, add }: {
  tasks: Task[]; projectOf: (t: Task) => Project | undefined; byId: Map<string, Task>; tick?: (t: Task) => React.ReactNode
  /** Every task of the project, when its cards can be put in an order. */
  whole?: Task[]
  /** What a task added at the foot of a column has; without it none can be added there. */
  add?: Record<string, unknown>
}) {
  const [over, setOver] = useState<string | null>(null)
  const [at, setAt] = useState<{ id: string; after: boolean } | null>(null)
  const [adding, setAdding] = useState<string | null>(null)
  /** The card the pointer is nearest to in its column, and on which side of it. */
  const nearest = (e: React.DragEvent<HTMLElement>) => {
    if (!whole) return null
    let best: { id: string; after: boolean; far: number } | null = null
    for (const el of e.currentTarget.querySelectorAll<HTMLElement>('[data-task]')) {
      const r = el.getBoundingClientRect(), middle = r.top + r.height / 2, far = Math.abs(e.clientY - middle)
      if (!best || far < best.far) best = { id: el.dataset.task!, after: e.clientY > middle, far }
    }
    return best && { id: best.id, after: best.after }
  }
  const mine = useStatuses()
  const choices = useStatusChoices('task')
  const [more, setMore] = useState<Record<string, number>>({})
  const move = (id: string, to: StatusChoice) => act('task.update', { id, ...statusPatch(to) })
  const drop = (to: StatusChoice) => (e: React.DragEvent<HTMLElement>) => {
    e.preventDefault()
    setOver(null); setAt(null)
    const task = tasks.find(t => t.id === e.dataTransfer.getData('text/devflow-task'))
    if (!task) return
    const moves = statusValue(task, mine) !== to.value, near = to.base === 'Done' ? null : nearest(e)
    if (moves) void move(task.id, to)
    if (whole && near && near.id !== task.id) {
      const column = whole.filter(t => statusValue(t, mine) === to.value || t.id === task.id).sort((a, b) => a.order - b.order)
      void placeTask(whole, moves ? column.filter(t => t.id !== task.id) : column, task.id, near.id, near.after)
    }
  }
  return (
    <ScrollArea axis="x" className="board-scroll" innerClassName="board" role="list" aria-label="Board" focusable={false}>
      {choices.filter(c => c.base !== 'Cancelled').map(choice => {
        const { value, label, base: col } = choice
        const all = tasks.filter(t => statusValue(t, mine) === value)
        const items = all.slice(0, COLUMN_SHOWN + (more[value] ?? 0)), left = all.length - items.length
        return (
          <section key={value} className="board-col" data-over={over === value} role="listitem" aria-label={`${label}, ${all.length} tasks`}
            onDragOver={e => {
              e.preventDefault(); setOver(value)
              const near = col === 'Done' ? null : nearest(e)
              setAt(was => (was?.id === near?.id && was?.after === near?.after ? was : near))
            }}
            onDragLeave={e => { if (e.currentTarget.contains(e.relatedTarget as Node | null)) return; setOver(o => (o === value ? null : o)); setAt(null) }} onDrop={drop(choice)}>
            <header className="board-col-head"><span className="status-label">{choice.icon}{label}</span><span className="key">{all.length}</span></header>
            <div className="board-cards">
              {items.map(t => <TaskCard key={t.id} task={t} project={projectOf(t)} byId={byId} draggable tick={tick?.(t)} drop={over === value && at?.id === t.id ? (at.after ? 'after' : 'before') : undefined} />)}
              {left > 0 && <button type="button" className="board-new" onClick={() => setMore(m => ({ ...m, [value]: (m[value] ?? 0) + COLUMN_SHOWN }))}
                aria-label={`Show more of ${label}`}>Show {Math.min(left, COLUMN_SHOWN)} more<span className="key">{left} left</span></button>}
            </div>
            {add && col !== 'Done' && (adding === value
              ? <QuickAdd autoFocus placeholder="New task…" defaults={{ ...add, ...statusPatch(choice), status: col }} onLeave={() => setAdding(null)} />
              : <button type="button" className="board-new" onClick={() => { setAdding(value); setMore(m => ({ ...m, [value]: Infinity })) }} aria-label={`Add to ${label}`}><Plus size={14} />Add</button>)}
          </section>
        )
      })}
      <button type="button" className="board-add" onClick={() => statusForm('task')}><Plus size={14} />New status</button>
    </ScrollArea>
  )
}
