import React, { useMemo, useRef, useState } from 'react'
import { Ban, Bot, CornerDownLeft, GitBranch, Milestone as MilestoneIcon, GitPullRequest, CircleDot } from 'lucide-react'
import { activeClaim, isClosed, openBlockers, taskKey } from '../../core/model/plan'
import type { Milestone, Project, Task, TaskLink } from '../../core/model/schemas'
import { Button, Fold, FoldToggle, Pill, TaskCheck, useFolded, type Tone } from '../../ui'
import { act } from '../../app/hooks'
import { addDays, dueLabel, todayIso } from '../../app/format'
import { setParam, useRoute } from '../../app/router'
import { customStatusOf } from '../../core/model/status'
import { StatusLabel, useStatuses } from '../statuses/status'
import { TaskOptions } from './TaskOptions'
import './detail.css'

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

export function TaskRow({ task, project, byId, showProject, showStatus = true, facts = true, trailing, milestone, subtasks }: {
  task: Task; project?: Project | null; byId: Map<string, Task>; showProject?: boolean; showStatus?: boolean
  /** The roadmap milestone it is in, shown as a link to it. */
  milestone?: Pick<Milestone, 'id' | 'title'> | null
  /** Its subtasks fold open under it, each drawn by this. */
  subtasks?: (t: Task) => React.ReactNode
  /** false: no priority, size and due date, because `trailing` has them as controls. */
  facts?: boolean; trailing?: React.ReactNode
}) {
  const selected = useRoute().params.get('task') === task.id
  const closed = isClosed(task)
  const due = dueLabel(task.dueDate, closed, task.dueTime)
  const tone = !closed && priorityTone(task.priority)
  const waits = closed ? [] : openBlockers(task, byId)
  const claim = activeClaim(task)
  const custom = customStatusOf(task, useStatuses())
  const kids = useMemo(() => (subtasks ? [...byId.values()].filter(t => t.parentId === task.id && !t.deletedAt && t.status !== 'Cancelled').sort((a, b) => a.order - b.order) : []), [subtasks, byId, task.id])
  const [unfolded, toggle] = useFolded(`subtasks:${task.id}`, false)
  const body = `subtasks-${task.id}`
  const row = (
    <div className="row" data-selected={selected} data-testid="task-row">
      <button className="row-open" aria-label={`Open ${task.title}`} onClick={() => setParam('task', task.id)} />
      <TaskCheck status={task.status} color={custom?.color} title={task.title} onToggle={() => toggleDone(task)} />
      {task.number && <span className="key task-key">{taskKey(task, project)}</span>}
      <div className="row-main"><span className={`row-title ${closed ? 'done' : ''}`}>{task.title}</span></div>
      <div className="row-meta">
        {claim && <span className="claim" title={`${claim.agent} is working on this`}><Bot size={13} /><span className="hide-narrow">{claim.agent}</span></span>}
        {waits.length > 0 && <span className="waits" title={`Waits for ${waits.map(w => w.title).join(', ')}`}><Ban size={12} />Waits for {waits.length === 1 ? taskKey(waits[0], project) : waits.length}</span>}
        <LinkMark task={task} />
        {milestone && <button type="button" className="row-milestone hide-narrow" title={`In the milestone “${milestone.title}”`} onClick={() => setParam('milestone', milestone.id)}><MilestoneIcon size={12} aria-hidden="true" /><span>{milestone.title}</span></button>}
        {showStatus && (custom || (task.status !== 'Todo' && task.status !== 'Done')) && <StatusLabel record={task} className="hide-narrow" />}
        {facts && tone && <Pill tone={tone}>{task.priority}</Pill>}
        {facts && task.size && !closed && <span className="size" title={`Size ${task.size}`}>{task.size}</span>}
        {facts && due && (due.tone ? <Pill tone={due.tone}>{due.text}</Pill> : <span>{due.text}</span>)}
        {showProject && project && <span className="row-project hide-narrow" title={project.name}>{project.name}</span>}
        {kids.length > 0 && <FoldToggle className="row-subtasks" open={unfolded} onToggle={toggle} controls={body} label={`${unfolded ? 'Hide' : 'Show'} the subtasks of ${task.title}`}>
          <span>{kids.filter(isClosed).length}/{kids.length}</span></FoldToggle>}
        {trailing}
      </div>
    </div>
  )
  if (!kids.length || !subtasks) return row
  return <div className="row-family" data-open={unfolded || undefined}>{row}<Fold open={unfolded} id={body} className="row-children"><div className="rows">{kids.map(subtasks)}</div></Fold></div>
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

/** The same add line for a page, with its options as controls under it: project (unless it's given), priority, size, due date. */
export function AddTask({ defaults = {}, placeholder = 'Add a task…', autoFocus, projects, listed = id => !id }: { /** Whether the list shows what goes to that project (or none). */ listed?: (projectId: string | null) => boolean; defaults?: Record<string, unknown>; placeholder?: string; autoFocus?: boolean; projects?: Project[] }) {
  const [value, setValue] = useState('')
  const [picked, setPicked] = useState<Record<string, string | null>>({})
  const input = useRef<HTMLInputElement>(null)
  const parsed = useMemo(() => parseQuickAdd(value), [value])
  const fields = { ...picked, ...parsed.fields } as Record<string, string | null | undefined>
  // A choice made here replaces the same one typed in the text ("!high").
  const pick = (patch: Record<string, string | null | undefined>) => {
    setPicked(p => ({ ...p, ...patch }) as Record<string, string | null>)
    if (Object.keys(patch).some(f => parsed.fields[f])) setValue(value.split(/\s+/).filter(w => { const f = readWord(w)?.[0]; return !(f && f in patch) }).join(' '))
  }
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!parsed.title) return input.current?.focus()
    const set = Object.fromEntries(Object.entries(fields).filter(([, v]) => v))
    // One that doesn't show up in this list: say where it went.
    if (await act('task.create', { ...defaults, ...set, title: parsed.title }, { quiet: !!defaults.projectId || listed(picked.projectId ?? null) })) { setValue(''); setPicked({}); input.current?.focus() }
  }
  return (
    <form className="quick-add add-task" onSubmit={submit}>
      <div className="add-task-line">
        <span className="quick-add-plus" aria-hidden>+</span>
        <input ref={input} className="input bare" value={value} onChange={e => setValue(e.target.value)} placeholder={placeholder} autoFocus={autoFocus}
          title="!high for priority, ~s for size, due:fri for a date" aria-label={`${placeholder.replace('…', '')}. Use !high for priority, ~s for size, due:fri for a date.`} />
        <Button small type="submit" variant={parsed.title ? 'primary' : undefined} disabled={!parsed.title}>Add</Button>
      </div>
      <TaskOptions value={fields} onPick={pick} projects={projects} />
    </form>
  )
}

const PRIORITIES: Record<string, string> = { low: 'Low', medium: 'Medium', med: 'Medium', high: 'High', urgent: 'Urgent' }
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
/** What one word sets ("!high" → priority), or null when it's just a word. */
function readWord(word: string): [field: string, value: string] | null {
  const lower = word.toLowerCase()
  if (lower.startsWith('!') && PRIORITIES[lower.slice(1)]) return ['priority', PRIORITIES[lower.slice(1)]]
  if (/^~(xs|s|m|l|xl)$/.test(lower)) return ['size', lower.slice(1).toUpperCase()]
  const date = lower.startsWith('due:') ? resolveDate(lower.slice(4)) : null
  return date ? ['dueDate', date] : null
}
export function parseQuickAdd(text: string) {
  const fields: Record<string, unknown> = {}
  const words: string[] = []
  for (const word of text.split(/\s+/)) {
    const set = readWord(word)
    if (set) fields[set[0]] = set[1]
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

