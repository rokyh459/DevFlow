import React, { useMemo, useState } from 'react'
import { ArrowUpRight, CornerDownLeft } from 'lucide-react'
import type { Project, Task } from '../../core/model/schemas'
import { AiBadge, Avatar, Pill, TaskCheck, type Tone } from '../../ui'
import { act, useKey, useRecords } from '../../app/hooks'
import { setParam, useRoute } from '../../app/router'

const DAY = 86_400_000
export const todayIso = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
export const addDays = (n: number) => new Date(Date.now() + n * DAY - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10)

/** "Today", "Tomorrow", "Fri", "Dec 20", "3d overdue" with the tone people expect. */
export function dueLabel(due: string | null, done = false): { text: string; tone: Tone } | null {
  if (!due) return null
  const days = Math.round((Date.parse(due) - Date.parse(todayIso())) / DAY)
  const date = new Date(`${due}T12:00:00`)
  if (done) return { text: date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), tone: undefined }
  if (days < 0) return { text: `${-days}d overdue`, tone: 'red' }
  if (days === 0) return { text: 'Today', tone: 'amber' }
  if (days === 1) return { text: 'Tomorrow', tone: undefined }
  if (days < 7) return { text: date.toLocaleDateString(undefined, { weekday: 'short' }), tone: undefined }
  return { text: date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), tone: undefined }
}

export const priorityTone = (p: string): Tone => (p === 'Critical' || p === 'Urgent' ? 'red' : p === 'High' ? 'amber' : undefined)

export function TaskRow({ task, projects, showProject = true }: { task: Task; projects?: Project[]; showProject?: boolean }) {
  const key = useKey()
  const route = useRoute()
  const selected = route.params.get('task') === task.id
  const project = showProject ? projects?.find(p => p.id === task.projectId) : undefined
  const due = dueLabel(task.dueDate, task.status === 'Done')
  const tone = priorityTone(task.priority)
  const toggle = () => act('task.update', { id: task.id, status: task.status === 'Done' ? 'Todo' : 'Done' })

  return (
    <div className="row" data-selected={selected} data-testid="task-row">
      <button className="row-open" aria-label={`Open ${task.title}`} onClick={() => setParam('task', task.id)} />
      <TaskCheck status={task.status} title={task.title} onToggle={toggle} />
      <div className="row-main">
        <span className={`row-title ${task.status === 'Done' ? 'done' : ''}`}>{task.title}</span>
        <span className="key hide-narrow">{key(task.id)}</span>
      </div>
      <div className="row-meta">
        {task.via === 'agent' && <AiBadge title="Last changed by an AI agent" />}
        {task.status !== 'Todo' && task.status !== 'Done' && <span className="hide-narrow">{task.status}</span>}
        {tone && <Pill tone={tone}>{task.priority}</Pill>}
        {project && <span className="hide-narrow">{project.name}</span>}
        {due && (due.tone ? <Pill tone={due.tone}>{due.text}</Pill> : <span>{due.text}</span>)}
        {task.assignees.length > 0 && <span className="avatars">{task.assignees.slice(0, 3).map(a => <Avatar key={a} login={a} />)}</span>}
        {task.sourceUrl && (
          <a href={task.sourceUrl} target="_blank" rel="noreferrer" title={task.sourceUrl} aria-label="Open source page" className="faint">
            <ArrowUpRight size={14} />
          </a>
        )}
      </div>
    </div>
  )
}

/**
 * The add-a-task line. Plain text is the title; `!high` sets priority, `@login` assigns,
 * `due:fri` / `due:2026-12-20` / `today` / `tomorrow` sets the date.
 */
export function QuickAdd({ defaults = {}, placeholder = 'Add a task…' }: { defaults?: Record<string, unknown>; placeholder?: string }) {
  const [value, setValue] = useState('')
  const parsed = useMemo(() => parseQuickAdd(value), [value])
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!parsed.title) return
    const ok = await act('task.create', { ...defaults, ...parsed.fields, title: parsed.title }, { quiet: true })
    if (ok) setValue('')
  }
  return (
    <form className="quick-add" onSubmit={submit}>
      <span className="quick-add-plus" aria-hidden>+</span>
      <input className="input bare" value={value} onChange={e => setValue(e.target.value)} placeholder={placeholder}
        aria-label="New task title. Use !high for priority, @login to assign, due:fri for a date." />
      {value && (
        <span className="quick-add-hints">
          {Object.entries(parsed.fields).map(([k, v]) => <Pill key={k} outline>{k === 'assignees' ? `@${(v as string[]).join(' @')}` : String(v)}</Pill>)}
          <CornerDownLeft size={13} className="faint" />
        </span>
      )}
    </form>
  )
}

const PRIORITIES: Record<string, string> = { low: 'Low', medium: 'Medium', med: 'Medium', high: 'High', urgent: 'Urgent', critical: 'Critical' }
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']

export function parseQuickAdd(text: string) {
  const fields: Record<string, unknown> = {}
  const words: string[] = []
  for (const word of text.split(/\s+/)) {
    const lower = word.toLowerCase()
    if (/^!\w+$/.test(word) && PRIORITIES[lower.slice(1)]) fields.priority = PRIORITIES[lower.slice(1)]
    else if (/^@[\w-]+$/.test(word)) fields.assignees = [...((fields.assignees as string[]) ?? []), word.slice(1)]
    else if (/^due:/.test(lower)) {
      const d = resolveDate(lower.slice(4))
      if (d) fields.dueDate = d
      else words.push(word)
    } else words.push(word)
  }
  return { title: words.join(' ').trim(), fields }
}

export function resolveDate(s: string): string | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  if (s === 'today') return todayIso()
  if (s === 'tomorrow' || s === 'tmr') return addDays(1)
  const wd = WEEKDAYS.findIndex(w => s.startsWith(w))
  if (wd >= 0) {
    const diff = (wd - new Date().getDay() + 7) % 7 || 7
    return addDays(diff)
  }
  const n = /^(\d+)d$/.exec(s)
  return n ? addDays(Number(n[1])) : null
}

export const statusOrder = ['In Progress', 'In Review', 'Testing', 'Blocked', 'Todo', 'Backlog', 'Done', 'Cancelled']
const priorityRank = ['Critical', 'Urgent', 'High', 'Medium', 'Low']

export const sortTasks = (tasks: Task[]) => [...tasks].sort((a, b) =>
  statusOrder.indexOf(a.status) - statusOrder.indexOf(b.status)
  || priorityRank.indexOf(a.priority) - priorityRank.indexOf(b.priority)
  || (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999')
  || a.order - b.order
  || a.createdAt.localeCompare(b.createdAt))

/** A titled group of task rows, with done tasks folded away. */
export function TaskGroup({ title, tasks, projects, showProject, empty, children }: {
  title: string; tasks: Task[]; projects?: Project[]; showProject?: boolean; empty?: React.ReactNode; children?: React.ReactNode
}) {
  const [showDone, setShowDone] = useState(false)
  const open = sortTasks(tasks.filter(t => t.status !== 'Done' && t.status !== 'Cancelled'))
  const done = sortTasks(tasks.filter(t => t.status === 'Done' || t.status === 'Cancelled'))
  return (
    <section className="section">
      <div className="section-head">
        <h2>{title} <span className="count">{open.length}</span></h2>
        {done.length > 0 && (
          <button type="button" className="btn quiet small" onClick={() => setShowDone(s => !s)} aria-expanded={showDone}>
            {showDone ? 'Hide' : 'Show'} {done.length} done
          </button>
        )}
      </div>
      <div className="rows">
        {open.map(t => <TaskRow key={t.id} task={t} projects={projects} showProject={showProject} />)}
        {showDone && done.map(t => <TaskRow key={t.id} task={t} projects={projects} showProject={showProject} />)}
        {children}
      </div>
      {!open.length && !children && empty}
    </section>
  )
}

export function useProjects() {
  return useRecords('project')
}
