import React, { useState } from 'react'
import { MoreHorizontal } from 'lucide-react'
import { TASK_STATUS, type Task } from '../../core/model/schemas'
import { AiBadge, Avatar, IconButton, Menu, Pill, ScrollArea } from '../../ui'
import { act, useKey } from '../../app/hooks'
import { setParam, useRoute } from '../../app/router'
import { dueLabel, priorityTone, sortTasks } from './TaskRow'

const COLUMNS = ['Backlog', 'Todo', 'In Progress', 'In Review', 'Done'] as const

/**
 * Kanban by status. Drag a card to another column, or use its menu (keyboard and agents).
 * Statuses without a column (Testing, Blocked, Cancelled) show in the nearest one with a pill.
 */
export function Board({ tasks }: { tasks: Task[] }) {
  const key = useKey()
  const route = useRoute()
  const [over, setOver] = useState<string | null>(null)
  const columnOf = (s: Task['status']) => (s === 'Testing' ? 'In Review' : s === 'Blocked' ? 'In Progress' : s === 'Cancelled' ? 'Done' : s)

  const drop = (status: string) => (e: React.DragEvent) => {
    e.preventDefault()
    setOver(null)
    const id = e.dataTransfer.getData('text/devflow-task')
    const task = tasks.find(t => t.id === id)
    if (task && columnOf(task.status) !== status) act('task.update', { id, status }, { quiet: true })
  }

  return (
    <ScrollArea axis="x" className="board-scroll" innerClassName="board" role="list" aria-label="Board" focusable={false}>
      {COLUMNS.map(col => {
        const items = sortTasks(tasks.filter(t => columnOf(t.status) === col))
        return (
          <section key={col} className="board-col" data-over={over === col} role="listitem" aria-label={`${col}, ${items.length} tasks`}
            onDragOver={e => { e.preventDefault(); setOver(col) }} onDragLeave={() => setOver(o => (o === col ? null : o))} onDrop={drop(col)}>
            <header className="board-col-head"><span>{col}</span><span className="key">{items.length}</span></header>
            <div className="board-cards">
              {items.map(t => {
                const due = dueLabel(t.dueDate, t.status === 'Done')
                const tone = priorityTone(t.priority)
                return (
                  <article key={t.id} className="board-card" draggable data-selected={route.params.get('task') === t.id}
                    onDragStart={e => { e.dataTransfer.setData('text/devflow-task', t.id); e.dataTransfer.effectAllowed = 'move' }}>
                    <button className="row-open" aria-label={`Open ${t.title}`} onClick={() => setParam('task', t.id)} />
                    <div className="board-card-top">
                      <span className="key">{key(t.id)}</span>
                      <Menu label={`Move ${t.title}`} onPick={(status: string) => act('task.update', { id: t.id, status }, { quiet: true })}
                        items={TASK_STATUS.map(s => ({ value: s, label: s, checked: s === t.status }))}
                        trigger={props => <IconButton small label={`Change status of ${t.title}`} className="board-card-menu" {...props}><MoreHorizontal size={14} /></IconButton>} />
                    </div>
                    <p className={t.status === 'Done' ? 'done' : ''}>{t.title}</p>
                    <div className="board-card-meta">
                      {t.via === 'agent' && <AiBadge />}
                      {t.status !== col && <Pill tone={t.status === 'Blocked' ? 'red' : undefined}>{t.status}</Pill>}
                      {tone && <Pill tone={tone}>{t.priority}</Pill>}
                      {due && (due.tone ? <Pill tone={due.tone}>{due.text}</Pill> : <span>{due.text}</span>)}
                      <span style={{ flex: 1 }} />
                      <span className="avatars">{t.assignees.slice(0, 3).map(a => <Avatar key={a} login={a} />)}</span>
                    </div>
                  </article>
                )
              })}
            </div>
          </section>
        )
      })}
    </ScrollArea>
  )
}
