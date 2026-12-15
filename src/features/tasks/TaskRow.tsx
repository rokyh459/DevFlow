import React, { useMemo, useState } from 'react'
import { Ban, Bot, CornerDownLeft, GitBranch, GitPullRequest, CircleDot } from 'lucide-react'
import { activeClaim, isClosed, openBlockers, taskKey } from '../../core/model/plan'
import type { Project, Task, TaskLink } from '../../core/model/schemas'
import { Pill, TaskCheck, type Tone } from '../../ui'
import { act } from '../../app/hooks'
import { addDays, dueLabel, todayIso } from '../../app/format'
import { setParam, useRoute } from '../../app/router'

export const priorityTone = (p: string): Tone => (p === 'Urgent' ? 'red' : p === 'High' ? 'amber' : undefined)
export const toggleDone = (t: Task) => act('task.update', { id: t.id, status: t.status === 'Done' ? 'Todo' : 'Done' })

/** The most telling GitHub link of a task: its PR, else its issue, else its branch. */
const mainLink = (links: TaskLink[]) => {
  const last = (kind: TaskLink['kind']) => links.filter(l => l.kind === kind).pop()
  return last('pr') ?? last('issue') ?? last('branch')
}
export function LinkMark({ task }: { task: Task }) {
  const l = mainLink(task.links)
  if (!l) return null
  const Icon = l.kind === 'pr' ? GitPullRequest : l.kind === 'issue' ? CircleDot : GitBranch
  return <span className="link-mark" title={l.kind === 'branch' ? `Branch ${l.ref}` : `${l.kind === 'pr' ? 'Pull request' : 'Issue'} #${l.ref}`}><Icon size={13} />{l.kind === 'branch' ? null : l.ref}</span>
}

export function TaskRow({ task, project, byId, showProject, showStatus = true, trailing }: {
  task: Task; project?: Project | null; byId: Map<string, Task>; showProject?: boolean; showStatus?: boolean; trailing?: React.ReactNode
}) {
  const selected = useRoute().params.get('task') === task.id
  const closed = isClosed(task)
  const due = dueLabel(task.dueDate, closed)
  const tone = !closed && priorityTone(task.priority)
  const waits = closed ? [] : openBlockers(task, byId)
  const claim = activeClaim(task)
  return (
    <div className="row" data-selected={selected} data-testid="task-row">
      <button className="row-open" aria-label={`Open ${task.title}`} onClick={() => setParam('task', task.id)} />
      <TaskCheck status={task.status} title={task.title} onToggle={() => toggleDone(task)} />
      {task.number && <span className="key task-key">{taskKey(task, project)}</span>}
      <div className="row-main"><span className={`row-title ${closed ? 'done' : ''}`}>{task.title}</span></div>
      <div className="row-meta">
        {claim && <span className="claim" title={`${claim.agent} is working on this`}><Bot size={13} /><span className="hide-narrow">{claim.agent}</span></span>}
        {waits.length > 0 && <span className="waits" title={`Waits for ${waits.map(w => w.title).join(', ')}`}><Ban size={12} />Waits for {waits.length === 1 ? taskKey(waits[0], project) : waits.length}</span>}
        <LinkMark task={task} />
        {showStatus && task.status !== 'Todo' && task.status !== 'Done' && <span className="hide-narrow">{task.status}</span>}
        {tone && <Pill tone={tone}>{task.priority}</Pill>}
        {task.size && !closed && <span className="size" title={`Size ${task.size}`}>{task.size}</span>}
        {due && (due.tone ? <Pill tone={due.tone}>{due.text}</Pill> : <span>{due.text}</span>)}
        {showProject && project && <span className="hide-narrow">{project.name}</span>}
        {trailing}
      </div>
    </div>
  )
}

/** The add-a-task line. `!high` sets priority, `~s` the size, `due:fri`, `due:3d` or `due:2026-12-20` the date. */
export function QuickAdd({ defaults = {}, placeholder = 'Add a task…', autoFocus }: { defaults?: Record<string, unknown>; placeholder?: string; autoFocus?: boolean }) {
  const [value, setValue] = useState('')
  const parsed = useMemo(() => parseQuickAdd(value), [value])
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (parsed.title && await act('task.create', { ...defaults, ...parsed.fields, title: parsed.title }, { quiet: true })) setValue('')
  }
  return (
    <form className="quick-add" onSubmit={submit}>
      <span className="quick-add-plus" aria-hidden>+</span>
      <input className="input bare" value={value} onChange={e => setValue(e.target.value)} placeholder={placeholder} autoFocus={autoFocus}
        title="!high for priority, ~s for size, due:fri for a date" aria-label={`${placeholder.replace('…', '')}. Use !high for priority, ~s for size, due:fri for a date.`} />
      {value && (
        <span className="quick-add-hints">
          {Object.entries(parsed.fields).map(([k, v]) => <Pill key={k} outline>{String(v)}</Pill>)}
          <CornerDownLeft size={13} className="faint" />
        </span>
      )}
    </form>
  )
}

const PRIORITIES: Record<string, string> = { low: 'Low', medium: 'Medium', med: 'Medium', high: 'High', urgent: 'Urgent' }
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
export function parseQuickAdd(text: string) {
  const fields: Record<string, unknown> = {}
  const words: string[] = []
  for (const word of text.split(/\s+/)) {
    const lower = word.toLowerCase()
    const date = lower.startsWith('due:') ? resolveDate(lower.slice(4)) : null
    if (lower.startsWith('!') && PRIORITIES[lower.slice(1)]) fields.priority = PRIORITIES[lower.slice(1)]
    else if (/^~(xs|s|m|l|xl)$/.test(lower)) fields.size = lower.slice(1).toUpperCase()
    else if (date) fields.dueDate = date
    else words.push(word)
  }
  return { title: words.join(' ').trim(), fields }
}
function resolveDate(s: string): string | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  if (s === 'today') return todayIso()
  if (s === 'tomorrow') return addDays(1)
  const wd = WEEKDAYS.findIndex(w => s.startsWith(w))
  if (wd >= 0) return addDays((wd - new Date().getDay() + 7) % 7 || 7)
  const n = /^(\d+)d$/.exec(s)
  return n ? addDays(Number(n[1])) : null
}

