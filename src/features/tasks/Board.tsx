import React, { useState } from 'react'
import { Ban, Bot, MoreHorizontal, Plus } from 'lucide-react'
import { activeClaim, isClosed, openBlockers, taskKey } from '../../core/model/plan'
import type { Project, Task } from '../../core/model/schemas'
import { IconButton, Menu, Pill, ScrollArea } from '../../ui'
import { act } from '../../app/hooks'
import { dueLabel } from '../../app/format'
import { setParam, useRoute } from '../../app/router'
import { NEW_STATUS, statusForm, statusPatch, statusValue, useStatusChoices, useStatuses, StatusLabel, type StatusChoice } from '../statuses/status'
import { LinkMark, priorityTone } from './TaskRow'

const DONE_SHOWN = 20

/** A task as a card: on the board, and in the cards view, where it also says its status. */
export function TaskCard({ task: t, project, byId, draggable, showStatus }: { task: Task; project?: Project; byId: Map<string, Task>; draggable?: boolean; showStatus?: boolean }) {
  const selected = useRoute().params.get('task') === t.id
  const now = statusValue(t, useStatuses())
  const choices = useStatusChoices('task')
  const closed = isClosed(t)
  const due = dueLabel(t.dueDate, closed, t.dueTime)
  const tone = closed ? undefined : priorityTone(t.priority)
  const waits = closed ? [] : openBlockers(t, byId)
  const claim = activeClaim(t)
  return (
    <article className="item-card board-card" draggable={draggable} data-selected={selected}
      onDragStart={draggable ? e => { e.dataTransfer.setData('text/devflow-task', t.id); e.dataTransfer.effectAllowed = 'move' } : undefined}>
      <button className="row-open" aria-label={`Open ${t.title}`} onClick={() => setParam('task', t.id)} />
      <div className="board-card-top">
        <span className="key">{t.number ? taskKey(t, project) : 'Unsorted'}</span>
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
      {(claim || waits.length || t.links.length || tone || t.size || due) ? <div className="board-card-meta">
        {claim && <span className="claim"><Bot size={13} />{claim.agent}</span>}
        {waits.length > 0 && <span className="waits" title={waits.map(w => w.title).join(', ')}><Ban size={12} />{waits.length === 1 ? taskKey(waits[0], project) : `${waits.length} tasks`}</span>}
        {tone && <Pill tone={tone}>{t.priority}</Pill>}
        {due && (due.tone ? <Pill tone={due.tone}>{due.text}</Pill> : <span>{due.text}</span>)}
        <LinkMark task={t} />
        {t.size && <span className="size">{t.size}</span>}
      </div> : null}
    </article>
  )
}

/** Kanban by status, the person's own ones too. Drag a card to another column, or use its menu (keyboard, touch). Each column keeps the order it is given. */
export function Board({ tasks, projectOf, byId }: { tasks: Task[]; projectOf: (t: Task) => Project | undefined; byId: Map<string, Task> }) {
  const [over, setOver] = useState<string | null>(null)
  const mine = useStatuses()
  const choices = useStatusChoices('task')
  const move = (id: string, to: StatusChoice) => act('task.update', { id, ...statusPatch(to) })
  const drop = (to: StatusChoice) => (e: React.DragEvent) => {
    e.preventDefault()
    setOver(null)
    const task = tasks.find(t => t.id === e.dataTransfer.getData('text/devflow-task'))
    if (task && statusValue(task, mine) !== to.value) move(task.id, to)
  }
  return (
    <ScrollArea axis="x" className="board-scroll" innerClassName="board" role="list" aria-label="Board" focusable={false}>
      {choices.filter(c => c.base !== 'Cancelled').map(choice => {
        const { value, label, base: col } = choice
        const all = tasks.filter(t => statusValue(t, mine) === value)
        const items = col === 'Done' ? all.slice(0, DONE_SHOWN) : all
        return (
          <section key={value} className="board-col" data-over={over === value} role="listitem" aria-label={`${label}, ${all.length} tasks`}
            onDragOver={e => { e.preventDefault(); setOver(value) }} onDragLeave={() => setOver(o => (o === value ? null : o))} onDrop={drop(choice)}>
            <header className="board-col-head"><span className="status-label">{choice.icon}{label}</span><span className="key">{all.length}</span></header>
            <div className="board-cards">
              {items.map(t => <TaskCard key={t.id} task={t} project={projectOf(t)} byId={byId} draggable />)}
              {all.length > items.length && <p className="faint board-more">and {all.length - items.length} earlier</p>}
            </div>
          </section>
        )
      })}
      <button type="button" className="board-add" onClick={() => statusForm('task')}><Plus size={14} />New status</button>
    </ScrollArea>
  )
}
