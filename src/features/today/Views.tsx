import React from 'react'
import { Sun, Inbox as InboxIcon, Check, UserCheck, CalendarClock, ArrowRight, Trash2, FolderInput } from 'lucide-react'
import { Page } from '../../app/Shell'
import { act, useRecords } from '../../app/hooks'
import { useAuth } from '../../app/Shell'
import { Button, EmptyState, IconButton, Menu, Skeleton } from '../../ui'
import { QuickAdd, TaskGroup, TaskRow, addDays, todayIso, sortTasks } from '../tasks/TaskRow'
import type { Task } from '../../core/model/schemas'

const isOpen = (t: Task) => t.status !== 'Done' && t.status !== 'Cancelled'

/** Today: what to do now. Pinned and due-today tasks, overdue ones above them, the next week below. */
export function Today() {
  const tasks = useRecords('task', t => !t.parentId)
  const projects = useRecords('project')
  const today = todayIso()
  const week = addDays(7)
  if (!tasks) return <Page title="Today"><Skeleton /></Page>

  const doneToday = tasks.filter(t => t.completedAt?.slice(0, 10) === today)
  const overdue = tasks.filter(t => isOpen(t) && t.dueDate && t.dueDate < today)
  const now = tasks.filter(t => (t.today || t.dueDate === today) && !(t.dueDate && t.dueDate < today) && (isOpen(t) || t.completedAt?.slice(0, 10) === today))
  const soon = sortTasks(tasks.filter(t => isOpen(t) && !t.today && t.dueDate && t.dueDate > today && t.dueDate <= week))
  const planned = now.length + overdue.length
  const date = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })

  return (
    <Page title="Today" meta={date}
      actions={planned > 0 && (
        <div className="day-progress" title={`${doneToday.length} done today`}>
          <span className="num"><strong>{doneToday.length}</strong> <span className="muted">of {doneToday.length + now.filter(isOpen).length + overdue.length} done</span></span>
          <progress max={Math.max(1, doneToday.length + now.filter(isOpen).length + overdue.length)} value={doneToday.length} aria-label="Done today" />
        </div>
      )}>
      {overdue.length > 0 && <TaskGroup title="Overdue" tasks={overdue} projects={projects} />}
      <TaskGroup title="Today" tasks={now} projects={projects}
        empty={!overdue.length && (
          <EmptyState icon={<Sun size={18} />} title="Nothing planned for today">
            Add a task below, or pin one from Inbox or a project with “Add to Today”. Tasks due today show up here on their own.
          </EmptyState>
        )}>
        <QuickAdd defaults={{ today: true }} placeholder="Add a task for today…   !high  @login  due:fri" />
      </TaskGroup>
      {soon.length > 0 && (
        <section className="section">
          <div className="section-head"><h2><CalendarClock size={12} /> Next 7 days <span className="count">{soon.length}</span></h2></div>
          <div className="rows">{soon.map(t => <TaskRow key={t.id} task={t} projects={projects} />)}</div>
        </section>
      )}
    </Page>
  )
}

/** Inbox: captured from the web or quick add, waiting to be sorted into Today or a project. */
export function Inbox() {
  const tasks = useRecords('task', t => t.inbox && isOpen(t))
  const projects = useRecords('project', p => p.status !== 'Archived' && p.status !== 'Completed')

  return (
    <Page title="Inbox" count={tasks?.length} subtitle="Captured from pages you visit (right-click → Add to DevFlow) or quick add. Sort each into Today or a project.">
      <section className="section">
        <div className="rows">
          {tasks?.map(t => (
            <div key={t.id} className="inbox-item">
              <TaskRow task={t} projects={projects} />
              <div className="inbox-actions">
                <Button small icon={<Sun size={12} />} onClick={() => act('task.update', { id: t.id, today: true, inbox: false })}>Today</Button>
                <Menu label="Move to project" onPick={(projectId: string) => act('task.update', { id: t.id, projectId, inbox: false })}
                  items={(projects ?? []).map(p => ({ value: p.id, label: p.name }))}
                  trigger={props => <Button small icon={<FolderInput size={12} />} disabled={!projects?.length} {...props}>Project</Button>} />
                <IconButton small label="Mark sorted" onClick={() => act('task.update', { id: t.id, inbox: false })}><Check size={13} /></IconButton>
                <IconButton small label="Move to Trash" onClick={() => act('task.delete', { id: t.id })}><Trash2 size={13} /></IconButton>
              </div>
            </div>
          ))}
          <QuickAdd defaults={{ inbox: true }} placeholder="Capture something…" />
        </div>
        {tasks && !tasks.length && (
          <EmptyState icon={<InboxIcon size={18} />} title="Inbox is empty">
            Select text on any page and right-click “Add to DevFlow Inbox”, or press the quick-capture shortcut, to collect things without breaking your flow.
          </EmptyState>
        )}
      </section>
    </Page>
  )
}

/** My work: everything assigned to me, by project. Before GitHub is connected: unassigned tasks I created. */
export function MyWork() {
  const auth = useAuth()
  const me = auth?.login ?? null
  const tasks = useRecords('task', t => isOpen(t) && (me ? t.assignees.includes(me) : t.assignees.length === 0), [me])
  const projects = useRecords('project')
  if (!tasks) return <Page title="My work"><Skeleton /></Page>
  const groups = new Map<string | null, Task[]>()
  for (const t of tasks) groups.set(t.projectId, [...(groups.get(t.projectId) ?? []), t])
  const ordered = [...groups].sort(([a], [b]) => (a === null ? 1 : b === null ? -1 : 0))

  return (
    <Page title="My work" count={tasks.length} subtitle={me ? `Open tasks assigned to @${me}, across projects.` : 'Open tasks nobody is assigned to. Connect GitHub in Settings to assign work to people.'}>
      {ordered.map(([projectId, list]) => (
        <TaskGroup key={projectId ?? 'none'} title={projects?.find(p => p.id === projectId)?.name ?? 'No project'} tasks={list} projects={projects} showProject={false} />
      ))}
      {!tasks.length && (
        <EmptyState icon={<UserCheck size={18} />} title="Nothing assigned to you" actions={<Button icon={<ArrowRight size={14} />} onClick={() => (location.hash = '#/projects')}>Browse projects</Button>}>
          When someone assigns you a task, or you assign yourself with @{me ?? 'you'} in quick add, it lands here.
        </EmptyState>
      )}
    </Page>
  )
}
