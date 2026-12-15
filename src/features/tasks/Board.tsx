import React, { useState } from 'react'
import { Ban, Bot, MoreHorizontal } from 'lucide-react'
import { activeClaim, openBlockers, taskKey } from '../../core/model/plan'
import { TASK_STATUS, type Project, type Task } from '../../core/model/schemas'
import { IconButton, Menu, Pill, ScrollArea } from '../../ui'
import { act } from '../../app/hooks'
import { dueLabel } from '../../app/format'
import { setParam, useRoute } from '../../app/router'
import { LinkMark, priorityTone } from './TaskRow'

const COLUMNS = ['Backlog', 'Todo', 'In Progress', 'In Review', 'Done'] as const
const DONE_SHOWN = 20

/** Kanban by status. Drag a card to another column, or use its menu (keyboard, touch). */
export function Board({ tasks, project, byId }: { tasks: Task[]; project: Project; byId: Map<string, Task> }) {
  const selected = useRoute().params.get('task')
  const [over, setOver] = useState<string | null>(null)
  const drop = (status: string) => (e: React.DragEvent) => {
    e.preventDefault()
    setOver(null)
    const task = tasks.find(t => t.id === e.dataTransfer.getData('text/devflow-task'))
    if (task && task.status !== status) act('task.update', { id: task.id, status })
  }
  return (
    <ScrollArea axis="x" className="board-scroll" innerClassName="board" role="list" aria-label="Board" focusable={false}>
      {COLUMNS.map(col => {
        const all = tasks.filter(t => t.status === col).sort((a, b) => (col === 'Done' ? (b.completedAt ?? '').localeCompare(a.completedAt ?? '') : a.order - b.order))
        const items = col === 'Done' ? all.slice(0, DONE_SHOWN) : all
        return (
          <section key={col} className="board-col" data-over={over === col} role="listitem" aria-label={`${col}, ${all.length} tasks`}
            onDragOver={e => { e.preventDefault(); setOver(col) }} onDragLeave={() => setOver(o => (o === col ? null : o))} onDrop={drop(col)}>
            <header className="board-col-head"><span>{col}</span><span className="key">{all.length}</span></header>
            <div className="board-cards">
              {items.map(t => {
                const due = dueLabel(t.dueDate, t.status === 'Done')
                const tone = priorityTone(t.priority)
                const waits = col === 'Done' ? [] : openBlockers(t, byId)
                const claim = activeClaim(t)
                return (
                  <article key={t.id} className="board-card" draggable data-selected={selected === t.id}
                    onDragStart={e => { e.dataTransfer.setData('text/devflow-task', t.id); e.dataTransfer.effectAllowed = 'move' }}>
                    <button className="row-open" aria-label={`Open ${t.title}`} onClick={() => setParam('task', t.id)} />
                    <div className="board-card-top">
                      <span className="key">{taskKey(t, project)}</span>
                      <Menu label={`Move ${t.title}`} onPick={(status: string) => act('task.update', { id: t.id, status })}
                        items={TASK_STATUS.map(s => ({ value: s, label: s, checked: s === t.status }))}
                        trigger={props => <IconButton small label={`Change status of ${t.title}`} className="board-card-menu" {...props}><MoreHorizontal size={14} /></IconButton>} />
                    </div>
                    <p className={t.status === 'Done' ? 'done' : ''}>{t.title}</p>
                    {(claim || waits.length || t.links.length || (tone && col !== 'Done') || t.size || due) ? <div className="board-card-meta">
                      {claim && <span className="claim"><Bot size={13} />{claim.agent}</span>}
                      {waits.length > 0 && <span className="waits" title={waits.map(w => w.title).join(', ')}><Ban size={12} />{waits.length === 1 ? taskKey(waits[0], project) : `${waits.length} tasks`}</span>}
                      {tone && col !== 'Done' && <Pill tone={tone}>{t.priority}</Pill>}
                      {due && (due.tone ? <Pill tone={due.tone}>{due.text}</Pill> : <span>{due.text}</span>)}
                      <LinkMark task={t} />
                      {t.size && <span className="size">{t.size}</span>}
                    </div> : null}
                  </article>
                )
              })}
              {all.length > items.length && <p className="faint board-more">and {all.length - items.length} earlier</p>}
            </div>
          </section>
        )
      })}
    </ScrollArea>
  )
}
