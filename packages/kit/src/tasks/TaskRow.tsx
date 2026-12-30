import React, { useMemo, useRef, useState } from 'react'
import { Ban, Bot, CornerDownLeft, GitBranch, Milestone as MilestoneIcon, GitPullRequest, CircleDot, Repeat as RepeatIcon } from 'lucide-react'
import { activeClaim, isClosed, openBlockers, taskKey } from '@devflow/core/model/plan'
import type { Milestone, Project, Task, TaskLink } from '@devflow/core/model/schemas'
import { Button, Fold, FoldToggle, Pill, TaskCheck, useFolded, type Tone } from '@devflow/ui'
import { act, useRecords } from '../data/hooks'
import { clock, doneLabel, dueLabel, plural } from '../data/format'
import { setParam, useRoute } from '../routing/router'
import { customStatusOf } from '@devflow/core/model/status'
import { StatusLabel, useStatuses } from '../layout/status'
import { repeatText } from '@devflow/core/model/repeat'
import { QuickInput } from './QuickInput'
import { fieldText, HOW, parseQuickAdd, readWord, type QuickFields } from './quickAdd'
import { TaskOptions, type TaskFields } from './TaskOptions'
import { isOn } from '@devflow/core/modules/flags'
import '../layout/detail.css'

export const priorityTone = (p: string): Tone => (p === 'Urgent' ? 'red' : p === 'High' ? 'amber' : undefined)
/** Finishes it, or puts it back to what it was before it was finished. */
export const toggleDone = (t: Task) => (t.status === 'Done' ? act('task.reopen', { id: t.id }) : act('task.update', { id: t.id, status: 'Done' }))
/** A task that comes back when it is finished. */
export const RepeatMark = ({ task }: { task: Task }) => (task.repeat ? <span className="link-mark" title={`Repeats: ${repeatText(task.repeat).toLowerCase()}`}><RepeatIcon size={13} aria-label={repeatText(task.repeat)} /></span> : null)

/** The most telling GitHub link of a task: its PR, else its issue, else its branch. */
const mainLink = (links: TaskLink[]) => {
  const last = (kind: TaskLink['kind']) => links.filter(l => l.kind === kind).pop()
  return last('pr') ?? last('issue') ?? last('branch')
}
export function LinkMark({ task }: { task: Task }) {
  const l = mainLink(task.links)
  if (!l || !isOn('github.repos')) return null
  const Icon = l.kind === 'pr' ? GitPullRequest : l.kind === 'issue' ? CircleDot : GitBranch
  return <span className="link-mark" title={l.kind === 'branch' ? `Branch ${l.ref}` : `${l.kind === 'pr' ? 'Pull request' : 'Issue'} #${l.ref}`}><Icon size={13} />{l.kind === 'branch' ? null : l.ref}</span>
}

/** When a finished task was marked done. It says "Done", so it isn't taken for the due date. */
export const DoneAt = ({ task }: { task: Pick<Task, 'status' | 'completedAt'> }) => (task.status === 'Done' && task.completedAt
  ? <time dateTime={task.completedAt} data-testid="done-at">Done {doneLabel(task.completedAt).replace(/^(Today|Yesterday)/, d => d.toLowerCase())}</time> : null)

export function TaskRow({ task, project, byId, showProject, showStatus = true, facts = true, onDay, trailing, milestone, subtasks, tick, drag }: {
  task: Task; project?: Project | null; byId: Map<string, Task>; showProject?: boolean; showStatus?: boolean
  /** The roadmap milestone it is in, shown as a link to it. */
  milestone?: Pick<Milestone, 'id' | 'title'> | null
  /** Its subtasks fold open under it, each drawn by this. */
  subtasks?: (t: Task) => React.ReactNode
  /** false: no priority, size and due date, because `trailing` has them as controls. */
  facts?: boolean; trailing?: React.ReactNode
  /** In a list of one day: only the time is said, not the day. */
  onDay?: boolean
  /** The box that ticks it. */
  tick?: React.ReactNode
  /** What makes it draggable to another place in its list. */
  drag?: React.HTMLAttributes<HTMLDivElement>
}) {
  const selected = useRoute().params.get('task') === task.id
  const closed = isClosed(task)
  const label = dueLabel(task.dueDate, closed, task.dueTime, task.dueBlock)
  const due = !onDay ? label : task.dueTime ? { text: clock(task.dueTime), tone: label?.tone === 'red' ? label.tone : undefined } : null
  const tone = !closed && priorityTone(task.priority)
  const waits = closed ? [] : openBlockers(task, byId)
  const claim = activeClaim(task)
  const custom = customStatusOf(task, useStatuses())
  const kids = useMemo(() => (subtasks ? [...byId.values()].filter(t => t.parentId === task.id && !t.deletedAt && t.status !== 'Cancelled').sort((a, b) => a.order - b.order) : []), [subtasks, byId, task.id])
  const [unfolded, toggle] = useFolded(`subtasks:${task.id}`, false)
  const body = `subtasks-${task.id}`
  const row = (
    <div className="row" data-selected={selected} data-testid="task-row" {...drag}>
      {tick}
      <button className="row-open" aria-label={`Open ${task.title}`} onClick={() => setParam('task', task.id)} />
      <TaskCheck status={task.status} color={custom?.color} title={task.title} onToggle={() => toggleDone(task)} />
      {task.number && project && <span className="key task-key">{taskKey(task, project)}</span>}
      <div className="row-main"><span className={`row-title ${closed ? 'done' : ''}`}>{task.title}</span></div>
      <div className="row-meta">
        {claim && <span className="claim" title={`${claim.agent} is working on this`}><Bot size={13} /><span className="hide-narrow">{claim.agent}</span></span>}
        {waits.length > 0 && <span className="waits" title={`Waits for ${waits.map(w => w.title).join(', ')}`}><Ban size={12} />Waits for {waits.length === 1 && project ? taskKey(waits[0], project) : plural(waits.length, 'task')}</span>}
        <LinkMark task={task} />
        <RepeatMark task={task} />
        {milestone && <button type="button" className="row-milestone hide-narrow" title={`In the milestone “${milestone.title}”`} onClick={() => setParam('milestone', milestone.id)}><MilestoneIcon size={12} aria-hidden="true" /><span>{milestone.title}</span></button>}
        {showStatus && (custom || (task.status !== 'Todo' && task.status !== 'Done')) && <StatusLabel record={task} className="hide-narrow" />}
        {facts && tone && <Pill tone={tone}>{task.priority}</Pill>}
        {facts && task.size && !closed && <span className="size" title={`Size ${task.size}`}>{task.size}</span>}
        <DoneAt task={task} />
        {facts && due && !(task.status === 'Done' && task.completedAt) && (due.tone ? <Pill tone={due.tone}>{due.text}</Pill> : <span>{due.text}</span>)}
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

/** The add-a-task line; what can be typed in it is in quickAdd.ts. */
export function QuickAdd({ defaults = {}, placeholder = 'Add a task…', autoFocus, onLeave }: { defaults?: Record<string, unknown>; placeholder?: string; autoFocus?: boolean; /** Left empty: whoever opened it can take it away. */ onLeave?: () => void }) {
  const [value, setValue] = useState('')
  const parsed = useMemo(() => parseQuickAdd(value), [value])
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (parsed.title && await act('task.create', { ...defaults, ...parsed.fields, title: parsed.title }, { quiet: true })) setValue('')
  }
  return (
    <form className="quick-add" onSubmit={submit} onBlur={onLeave && (e => { if (!value.trim() && !e.currentTarget.contains(e.relatedTarget as Node | null)) onLeave() })}
      onKeyDown={onLeave && (e => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); onLeave() } })}>
      <span className="quick-add-plus" aria-hidden>+</span>
      <QuickInput value={value} onChange={setValue} placeholder={placeholder} autoFocus={autoFocus} label={`${placeholder.replace('…', '')}. ${HOW}`} />
      {value && (
        <span className="quick-add-hints">
          {fieldText(parsed.fields).map(t => <Pill key={t} outline>{t}</Pill>)}
          <CornerDownLeft size={13} className="faint" />
        </span>
      )}
    </form>
  )
}

/** The same add line for a page, with its options as controls under it: project (unless it's given), priority, size, due date, milestone. */
export function AddTask({ defaults = {}, placeholder = 'Add a task…', autoFocus, projects, milestones, listed = id => !id }: { /** Whether the list shows what goes to that project (or none). */ listed?: (projectId: string | null) => boolean; defaults?: Record<string, unknown>; placeholder?: string; autoFocus?: boolean; projects?: Project[]; milestones?: Milestone[] }) {
  const [value, setValue] = useState('')
  const [picked, setPicked] = useState<Record<string, string | null>>({})
  const input = useRef<HTMLInputElement>(null)
  const within = projects ? null : defaults.projectId, phases = useRecords('phase', p => !within || p.projectId === within, [within])
  const parsed = useMemo(() => parseQuickAdd(value, projects), [value, projects])
  const fields: TaskFields & QuickFields = { ...picked, ...parsed.fields } as never
  const more = fieldText({ labels: parsed.fields.labels, repeat: parsed.fields.repeat })
  // A choice made here replaces the same one typed in the text ("!high").
  const pick = (patch: Record<string, string | null | undefined>) => {
    setPicked(p => ({ ...p, ...patch }) as Record<string, string | null>)
    if (Object.keys(patch).some(f => f in parsed.fields)) setValue(value.split(/\s+/).filter(w => !Object.keys(readWord(w, projects) ?? {}).some(f => f in patch)).join(' '))
  }
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!parsed.title) return input.current?.focus()
    const set = Object.fromEntries(Object.entries(fields).filter(([, v]) => v))
    // One that doesn't show up in this list: say where it went.
    if (await act('task.create', { ...defaults, ...set, title: parsed.title }, { quiet: !!defaults.projectId || listed(fields.projectId ?? null) })) { setValue(''); setPicked({}); input.current?.focus() }
  }
  return (
    <form className="quick-add add-task" onSubmit={submit}>
      <div className="add-task-line">
        <span className="quick-add-plus" aria-hidden>+</span>
        <QuickInput ref={input} value={value} onChange={setValue} placeholder={placeholder} autoFocus={autoFocus} projects={projects} label={`${placeholder.replace('…', '')}. ${HOW}`} />
        {more.length > 0 && <span className="quick-add-hints">{more.map(t => <Pill key={t} outline>{t}</Pill>)}</span>}
        <Button small type="submit" variant={parsed.title ? 'primary' : undefined} disabled={!parsed.title}>Add</Button>
      </div>
      <TaskOptions value={fields} onPick={pick} projects={projects} milestones={milestones} phases={phases} />
    </form>
  )
}
