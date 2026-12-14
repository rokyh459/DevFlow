import React, { useEffect, useState } from 'react'
import {
  Sun, Inbox as InboxIcon, Check, Trash2, FolderInput, ExternalLink, Link as LinkIcon, CalendarClock,
  MoreHorizontal, CircleDot, ArrowUpRight,
} from 'lucide-react'
import { PRIORITY, TASK_STATUS, type Task } from '../../core/model/schemas'
import { act, useKey, useRecord, useRecords } from '../../app/hooks'
import { useRunningTimer } from '../../app/format'
import { TaskTimer } from '../Timer'
import { Button, DateField, IconButton, Menu, Select, Skeleton, Switch, TaskCheck, TextArea } from '../../ui'
import { addDays, sortTasks, todayIso } from '../../features/tasks/TaskRow'
import { Empty, Group, InlineAdd, Meter, PTaskRow, ScreenHead, isOpenTask } from '../parts'
import { back, openInApp, openUrl } from '../nav'

/** Today: overdue first, then today's list, then the next week. The list you open the popup for. */
export function TodayTab() {
  const tasks = useRecords('task', t => !t.parentId)
  const projects = useRecords('project')
  const timer = useRunningTimer()
  const [showDone, setShowDone] = useState(false)
  if (!tasks) return <Skeleton rows={5} />

  const today = todayIso()
  const week = addDays(7)
  const overdue = sortTasks(tasks.filter(t => isOpenTask(t) && t.dueDate && t.dueDate < today))
  const now = tasks.filter(t => (t.today || t.dueDate === today) && !(isOpenTask(t) && t.dueDate && t.dueDate < today))
  const nowOpen = sortTasks(now.filter(isOpenTask))
  const doneToday = tasks.filter(t => t.status === 'Done' && t.completedAt?.slice(0, 10) === today)
  const soon = sortTasks(tasks.filter(t => isOpenTask(t) && !t.today && t.dueDate && t.dueDate > today && t.dueDate <= week))
  const total = doneToday.length + nowOpen.length + overdue.length
  const timing = timer?.taskId ?? null

  return (
    <div className="p-stack">
      {total > 0 && (
        <div className="p-progress">
          <span><strong className="num">{doneToday.length}</strong> <span className="muted">of {total} done today</span></span>
          <Meter value={doneToday.length} max={total} label="Done today" />
        </div>
      )}
      {overdue.length > 0 && (
        <Group title="Overdue" count={overdue.length}>
          <div className="rows">{overdue.map(t => <PTaskRow key={t.id} task={t} projects={projects} timing={timing} />)}</div>
        </Group>
      )}
      <Group title="Today" count={nowOpen.length}
        aside={doneToday.length > 0 && (
          <button type="button" className="btn ghost small" onClick={() => setShowDone(s => !s)} aria-expanded={showDone}>
            {showDone ? 'Hide' : 'Show'} {doneToday.length} done
          </button>
        )}>
        <div className="rows">
          {nowOpen.map(t => <PTaskRow key={t.id} task={t} projects={projects} timing={timing} />)}
          {showDone && doneToday.map(t => <PTaskRow key={t.id} task={t} projects={projects} />)}
          <InlineAdd placeholder="Add for today…  !high  due:fri" label="Add a task for today"
            onAdd={(title, fields) => act('task.create', { today: true, ...fields, title }, { quiet: true })} />
        </div>
        {!nowOpen.length && !overdue.length && !showDone && (
          <p className="p-hint">{doneToday.length ? 'All done for today. ' : 'Nothing planned. '}Pin tasks from Inbox or a project with the <Sun size={11} /> button.</p>
        )}
      </Group>
      {soon.length > 0 && (
        <Group title="Next 7 days" count={soon.length}>
          <div className="rows">
            {soon.map(t => (
              <PTaskRow key={t.id} task={t} projects={projects} timing={timing}
                actions={<IconButton small className="row-actions" label="Do it today" onClick={() => act('task.update', { id: t.id, today: true })}><Sun size={12} /></IconButton>} />
            ))}
          </div>
        </Group>
      )}
    </div>
  )
}

/** Inbox: everything captured and not sorted yet. Sort each into Today or a project with one click. */
export function InboxTab() {
  const tasks = useRecords('task', t => t.inbox && isOpenTask(t))
  const projects = useRecords('project', p => p.status !== 'Archived' && p.status !== 'Completed')
  if (!tasks) return <Skeleton rows={4} />
  const sorted = [...tasks].sort((a, b) => b.createdAt.localeCompare(a.createdAt))

  return (
    <div className="p-stack">
      <Group title="Inbox" count={sorted.length}>
        <div className="rows">
          {sorted.map(t => (
            <PTaskRow key={t.id} task={t} projects={projects} showProject={false} timer={false}
              actions={
                <span className="p-inbox-actions">
                  <IconButton small label="Move to Today" onClick={() => act('task.update', { id: t.id, today: true, inbox: false })}><Sun size={13} /></IconButton>
                  <Menu label="Move to project" placement="bottom-end"
                    onPick={(projectId: string) => act('task.update', { id: t.id, projectId, inbox: false })}
                    items={(projects ?? []).map(p => ({ value: p.id, label: p.name }))}
                    trigger={props => <IconButton small label="Move to a project" disabled={!projects?.length} {...props}><FolderInput size={13} /></IconButton>} />
                  <IconButton small label="Mark sorted (keep it, out of Inbox)" onClick={() => act('task.update', { id: t.id, inbox: false })}><Check size={13} /></IconButton>
                  <IconButton small label="Move to Trash" onClick={() => act('task.delete', { id: t.id })}><Trash2 size={13} /></IconButton>
                </span>
              } />
          ))}
          <InlineAdd placeholder="Capture something…" label="Add to Inbox" onAdd={(title, fields) => act('task.create', { inbox: true, ...fields, title }, { quiet: true })} />
        </div>
      </Group>
      {!sorted.length && (
        <Empty icon={<InboxIcon size={16} />} title="Inbox zero">
          Capture from the box above, press Alt+Shift+D anywhere, or right-click selected text → Add to DevFlow.
        </Empty>
      )}
    </div>
  )
}

const STATUS_OPTIONS = TASK_STATUS.map(s => ({ value: s, label: s }))
const PRIORITY_OPTIONS = PRIORITY.map(p => ({ value: p, label: p }))

/** Everything about one task, editable in place: status, priority, dates, project, timer, notes, subtasks. */
export function TaskScreen({ id }: { id: string }) {
  const task = useRecord('task', id)
  const projects = useRecords('project')
  const subtasks = useRecords('task', t => t.parentId === id, [id])
  const key = useKey()
  const timer = useRunningTimer()
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  useEffect(() => { if (task) { setTitle(task.title); setDescription(task.description) } }, [task?.id, task?.title, task?.description])

  if (task === undefined) return <Skeleton rows={6} />
  if (task === null || task.deletedAt) {
    return (
      <div className="p-screen">
        <ScreenHead title="Task" />
        <Empty icon={<Trash2 size={16} />} title="This task is gone">It was moved to Trash, maybe from another tab.</Empty>
      </div>
    )
  }

  const set = (patch: Partial<Task>) => act('task.update', { id, ...patch }, { quiet: true })
  const projectOptions = (projects ?? []).filter(p => p.status !== 'Archived' || p.id === task.projectId).map(p => ({ value: p.id, label: p.name }))
  const openSubs = sortTasks(subtasks ?? [])

  return (
    <div className="p-screen">
      <ScreenHead title={<span className="key">{key(task.id)}</span>}
        actions={<>
          <IconButton small label="Open in DevFlow" onClick={() => openInApp('today', { task: task.id })}><ExternalLink size={14} /></IconButton>
          <Menu label="Task actions" placement="bottom-end"
            onPick={(v: string) => {
              if (v === 'delete') { act('task.delete', { id }); back() }
              if (v === 'inbox') set({ inbox: true })
              if (v === 'cancel') set({ status: 'Cancelled' })
            }}
            items={[
              ...(task.inbox ? [] : [{ value: 'inbox', label: 'Send back to Inbox', icon: <InboxIcon size={14} /> }]),
              ...(isOpenTask(task) ? [{ value: 'cancel', label: 'Cancel task', icon: <CircleDot size={14} /> }] : []),
              'divider' as const,
              { value: 'delete', label: 'Move to Trash', icon: <Trash2 size={14} />, danger: true },
            ]}
            trigger={props => <IconButton small label="More" {...props}><MoreHorizontal size={15} /></IconButton>} />
        </>} />

      <div className="p-detail">
        <div className="p-title-row">
          <TaskCheck status={task.status} title={task.title} onToggle={() => act('task.update', { id, status: task.status === 'Done' ? 'Todo' : 'Done' })} />
          <TextArea className="p-title-input bare" autosize maxRows={4} rows={1} value={title} aria-label="Title"
            onChange={e => setTitle(e.target.value.replace(/\n/g, ' '))}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLTextAreaElement).blur() } }}
            onBlur={() => { const t = title.trim(); if (t && t !== task.title) set({ title: t }); else setTitle(task.title) }} />
        </div>

        <TaskTimer task={task} />

        <dl className="p-props">
          <dt>Today</dt>
          <dd className="p-switch"><Switch label="On my Today list" checked={task.today} onChange={v => set({ today: v, inbox: v ? false : task.inbox })} /></dd>
          <dt>Status</dt>
          <dd><Select size="s" className="ghost" label="Status" value={task.status} options={STATUS_OPTIONS} onChange={v => v && set({ status: v })} /></dd>
          <dt>Priority</dt>
          <dd><Select size="s" className="ghost" label="Priority" value={task.priority} options={PRIORITY_OPTIONS} onChange={v => v && set({ priority: v })} /></dd>
          <dt>Due</dt>
          <dd className="p-due">
            <DateField size="s" value={task.dueDate ?? ''} aria-label="Due date" onChange={e => set({ dueDate: e.target.value || null })} />
            {!task.dueDate && <>
              <button type="button" className="link-btn" onClick={() => set({ dueDate: todayIso() })}>Today</button>
              <button type="button" className="link-btn" onClick={() => set({ dueDate: addDays(1) })}>Tomorrow</button>
            </>}
          </dd>
          <dt>Project</dt>
          <dd>
            <Select size="s" className="ghost" label="Project" value={task.projectId} allowEmpty="No project" options={projectOptions}
              onChange={v => set({ projectId: v, inbox: v ? false : task.inbox })} />
          </dd>
        </dl>

        <TextArea className="p-desc" autosize maxRows={10} rows={3} placeholder="Notes, acceptance criteria, links…" aria-label="Description"
          value={description} onChange={e => setDescription(e.target.value)}
          onBlur={() => { if (description !== task.description) set({ description }) }} />

        {(task.sourceUrl || task.links.length > 0) && (
          <div className="p-links">
            {task.sourceUrl && (
              <Button small className="p-chip" icon={<LinkIcon size={12} />} onClick={() => openUrl(task.sourceUrl!)} title={task.sourceUrl}>
                <span>{hostOf(task.sourceUrl)}</span><ArrowUpRight size={12} />
              </Button>
            )}
            {task.links.map(l => (
              <Button key={l} small className="p-chip mono" icon={<CircleDot size={12} />} onClick={() => openUrl(issueUrl(l))} title={`Open ${l} on GitHub`}>
                <span>{l}</span>
              </Button>
            ))}
          </div>
        )}

        {!task.parentId && (
          <Group title="Subtasks" count={openSubs.length ? `${openSubs.filter(s => s.status === 'Done').length}/${openSubs.length}` : undefined}>
            <div className="rows">
              {openSubs.map(s => <PTaskRow key={s.id} task={s} showProject={false} timing={timer?.taskId} />)}
              <InlineAdd placeholder="Add a subtask…" label="Add a subtask"
                onAdd={(t, fields) => act('task.create', { ...fields, title: t, parentId: id, projectId: task.projectId }, { quiet: true })} />
            </div>
          </Group>
        )}

        <p className="p-foot-meta">
          <CalendarClock size={11} /> Created {new Date(task.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
          {task.createdBy && <> by @{task.createdBy}</>}
          {task.completedAt && <> · done {new Date(task.completedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</>}
        </p>
      </div>
    </div>
  )
}

const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return url } }
/** owner/repo#12 → its GitHub URL (GitHub redirects /issues/ to /pull/ for PRs). */
const issueUrl = (ref: string) => {
  const m = /^([\w.-]+\/[\w.-]+)#(\d+)$/.exec(ref)
  return m ? `https://github.com/${m[1]}/issues/${m[2]}` : ref.startsWith('http') ? ref : `https://github.com/${ref}`
}

