import React, { useMemo, useState, type ReactNode } from 'react'
import { ArrowLeft, CornerDownLeft, Pause, Play, X } from 'lucide-react'
import type { Project, Task } from '../core/model/schemas'
import { undoChanges } from '../core/actions/registry'
import { act } from '../app/hooks'
import { useUi } from '../app/state'
import { Button, IconButton, Pill, TaskCheck } from '../ui'
import { dueLabel, parseQuickAdd, priorityTone } from '../features/tasks/TaskRow'
import { back, open } from './nav'

export const isOpenTask = (t: Task) => t.status !== 'Done' && t.status !== 'Cancelled'

/** The bar at the top of a pushed screen: back, title, actions. */
export function ScreenHead({ title, sub, actions }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="p-screen-head">
      <IconButton small label="Back" onClick={back}><ArrowLeft size={15} /></IconButton>
      <div className="p-screen-titles">
        <span className="p-screen-title">{title}</span>
        {sub && <span className="p-screen-sub">{sub}</span>}
      </div>
      {actions}
    </div>
  )
}

/** A labelled group of rows with an optional count and a control on the right. */
export function Group({ title, count, aside, children }: { title: string; count?: number | string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="p-group">
      <div className="section-head">
        <h2>{title}{count !== undefined && <span className="count">{count}</span>}</h2>
        {aside}
      </div>
      {children}
    </section>
  )
}

/**
 * A task in a popup list: tick it off, open it, or start a timer on it, without leaving the list.
 * `timing` is the id of the task your timer is on, so its row shows a stop button instead.
 */
export function PTaskRow({ task, projects, timing, showProject = true, actions, timer = true }: {
  task: Task; projects?: Project[]; timing?: string | null; showProject?: boolean; actions?: ReactNode; timer?: boolean
}) {
  const due = dueLabel(task.dueDate, task.status === 'Done')
  const tone = priorityTone(task.priority)
  const project = showProject ? projects?.find(p => p.id === task.projectId) : undefined
  const running = timing === task.id
  return (
    <div className="row p-row" data-running={running || undefined}>
      <button className="row-open" aria-label={`Open ${task.title}`} onClick={() => open({ kind: 'task', id: task.id })} />
      <TaskCheck status={task.status} title={task.title}
        onToggle={() => act('task.update', { id: task.id, status: task.status === 'Done' ? 'Todo' : 'Done' }, { quiet: task.status === 'Done' })} />
      <div className="row-main p-row-main">
        <span className={`row-title ${task.status === 'Done' ? 'done' : ''}`}>{task.title}</span>
        {(project || (task.status !== 'Todo' && isOpenTask(task))) && (
          <span className="p-row-sub">
            {task.status !== 'Todo' && isOpenTask(task) && <span className="p-status" data-status={task.status}>{task.status}</span>}
            {project && <span className="p-proj"><span className="p-dot" style={{ background: project.color ?? undefined }} />{project.name}</span>}
          </span>
        )}
      </div>
      <div className="row-meta">
        {tone && <Pill tone={tone}>{task.priority}</Pill>}
        {due && (due.tone ? <Pill tone={due.tone}>{due.text}</Pill> : <span>{due.text}</span>)}
        {actions}
        {timer && isOpenTask(task) && (running
          ? <IconButton small label="Pause timer" className="p-timer-btn on" onClick={() => act('timer.stop', {}, { quiet: true })}><Pause size={12} /></IconButton>
          : <IconButton small label={`Start timer on ${task.title}`} className="p-timer-btn row-actions" onClick={() => act('timer.start', { taskId: task.id }, { quiet: true })}><Play size={12} /></IconButton>)}
      </div>
    </div>
  )
}

/**
 * One-line add. Plain text is the title; for tasks `!high`, `@login` and `due:fri` set fields.
 * Hints for what was parsed show as you type.
 */
export function InlineAdd({ placeholder, onAdd, parse = true, label }: {
  placeholder: string; label?: string; parse?: boolean
  onAdd: (title: string, fields: Record<string, unknown>) => Promise<unknown> | unknown
}) {
  const [value, setValue] = useState('')
  const parsed = useMemo(() => (parse ? parseQuickAdd(value) : { title: value.trim(), fields: {} }), [value, parse])
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!parsed.title) return
    await onAdd(parsed.title, parsed.fields)
    setValue('')
  }
  return (
    <form className="p-add" onSubmit={submit}>
      <span className="p-add-plus" aria-hidden>+</span>
      <input className="input bare" value={value} onChange={e => setValue(e.target.value)} placeholder={placeholder} aria-label={label ?? placeholder} />
      {value && (
        <span className="p-add-hints">
          {Object.entries(parsed.fields).map(([k, v]) => <Pill key={k} outline>{k === 'assignees' ? `@${(v as string[]).join(' @')}` : String(v)}</Pill>)}
          <CornerDownLeft size={12} className="faint" />
        </span>
      )}
    </form>
  )
}

/** Toasts sit above the tab bar; every change can be undone from here. */
export function Toasts() {
  const toasts = useUi(s => s.toasts)
  const dismiss = useUi(s => s.dismiss)
  return (
    <div className="toasts p-toasts" role="status" aria-live="polite">
      {toasts.map(t => (
        <div key={t.id} className={`toast ${t.tone ?? ''}`}>
          <span className="p-toast-text">{t.text}</span>
          {t.undo && t.undo.length > 0 && (
            <Button small variant="ghost" onClick={() => { dismiss(t.id); undoChanges(t.undo!, { workspaceId: useUi.getState().workspaceId ?? undefined }) }}>Undo</Button>
          )}
          <IconButton small label="Dismiss" onClick={() => dismiss(t.id)}><X size={12} /></IconButton>
        </div>
      ))}
    </div>
  )
}

/** A small progress meter: done of total. */
export const Meter = ({ value, max, label }: { value: number; max: number; label: string }) => (
  <span className="p-meter" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
    <span style={{ width: `${max ? Math.round((value / max) * 100) : 0}%` }} />
  </span>
)

/** A quiet placeholder for an empty list, sized for the popup. */
export const Empty = ({ icon, title, children, action }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) => (
  <div className="p-empty">
    <span className="p-empty-icon">{icon}</span>
    <strong>{title}</strong>
    {children && <p>{children}</p>}
    {action}
  </div>
)
