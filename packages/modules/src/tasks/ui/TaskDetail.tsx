import React from 'react'
import {
  ArrowUpRight, Ban, CheckCircle2, Bot, Copy, FolderKanban, GitBranch,
  Layers, Link2, Milestone as MilestoneIcon, MoreHorizontal, RotateCcw, Tag, Timer, Trash2, MapPin, Repeat as RepeatIcon,
} from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@devflow/core/database/db'
import { lengthText, MEANT, timeTaken } from '@devflow/core/model/cycle'
import { ANY_TIME, blockOf } from '@devflow/core/model/dayBlock'
import { useStarts } from '@devflow/kit/tasks/starts'
import { activeClaim, isClosed, openBlockers, taskKey } from '@devflow/core/model/plan'
import { branchName } from '@devflow/core/model/ids'
import { useFolder } from '@devflow/kit/computer/folder'
import { customStatusOf } from '@devflow/core/model/status'
import { StatusSelect, useStatuses } from '@devflow/kit/layout/status'
import { SIZE, type Project, type Task, } from '@devflow/core/model/schemas'
import { Button, Dropdown, IconButton, Menu, Select, TagInput, TaskCheck, WindowPanel, useWindow, useWindows, Paged } from '@devflow/ui'
import { act, copyLocation, projectHref, useBusy, useProjects, useRecord, useRecords, useTasks } from '@devflow/kit/data/hooks'
import { downloadRecords } from '@devflow/kit/downloads/downloads'
import { pickedFormat, recordDownload } from '@devflow/kit/downloads/formats'
import { ago, doneLabel } from '@devflow/kit/data/format'
import { href, setParam, } from '@devflow/kit/routing/router'
import { EditableText } from '@devflow/kit/forms/EditableText'
import { useCommands } from '@devflow/kit/shortcuts/shortcuts'
import { useUi } from '@devflow/kit/data/state'
import { NoteItem, NoteComposer } from '@devflow/kit/notes/NoteItem'
import { HistoryList } from '@devflow/kit/activity/HistoryList'
import { every } from '@devflow/kit/registry/registry'
import { newProject } from '@devflow/kit/forms/create'
import { blockPatch, DayPicker, dayPatch, timePatch } from '@devflow/kit/tasks/TaskOptions'
import { RepeatSelect } from './Repeat'
import { QuickAdd, TaskRow, toggleDone } from '@devflow/kit/tasks/TaskRow'
import '@devflow/kit/layout/detail.css'
import { DetailShape } from '@devflow/kit/layout/DetailShape'
import { DetailSide } from '@devflow/kit/layout/DetailSide'
import { TaskReading } from './TaskReading'
import { onPhone } from '@devflow/kit/routing/surface'
import { blockOptions, priorityOptions, projectOptions } from '@devflow/kit/forms/options'
import { isOn } from '@devflow/core/modules/flags'
import { Slot } from '@devflow/kit/registry/slots'
import { milestoneFor, milestonesByPhase, phaseOptions } from '@devflow/kit/tasks/phases'
import { waitChoices } from './waits'
import { RichField } from './RichField'
import { Acceptance } from './Acceptance'

const idOf = (t: Task) => t.id
export function TaskDetail({ id }: { id: string }) {
  const task = useRecord('task', id)
  const project = useRecord('project', task?.projectId)
  if (task === undefined || project === undefined) return <DetailShape label="Task details" />
  if (!task) return <WindowPanel label="Task details"><p className="muted">This task was deleted.</p></WindowPanel>
  return onPhone() ? <TaskReading task={task} project={project} /> : <TaskBody task={task} project={project} />
}

function TaskBody({ task, project }: { task: Task; project: Project | null }) {
  const { close } = useWindow()
  const all = useTasks()
  const statuses = useStatuses(), starts = useStarts([task])
  const projects = useProjects() ?? []
  const milestones = useRecords('milestone', m => m.projectId === task.projectId, [task.projectId]) ?? []
  const parentTask = task.parentId ? all?.byId.get(task.parentId) : undefined
  const inherited = parentTask?.milestoneId ? milestones.find(m => m.id === parentTask.milestoneId) : undefined
  const phases = useRecords('phase', p => p.projectId === task.projectId, [task.projectId]) ?? []
  const phase = phases.find(p => p.id === (task.parentId ? inherited : milestones.find(m => m.id === task.milestoneId))?.phaseId)
  const notes = useLiveQuery(() => db.notes.where('taskId').equals(task.id).toArray(), [task.id])?.filter(n => !n.deletedAt).sort((a, b) => b.id.localeCompare(a.id)) ?? []
  const handoffs = notes.filter(n => n.kind === 'handoff'), written = notes.filter(n => n.kind !== 'handoff')
  const [busy, run] = useBusy(), folder = useFolder(task.projectId)
  const actions = isClosed(task) ? [] : every('taskActions'), inFolder = folder ? every('folderActions') : [], menus = every('taskMenu').map(m => ({ m, items: m.items(task, project) }))
  // Of several that are open, the keys are for the one in front.
  const win = `task:${task.id}`, front = useWindows(s => s.list.filter(w => w.id.startsWith('task:') && !w.minimized && !w.closing).sort((a, b) => b.z - a.z)[0]?.id === win)
  const press = (key: string) => () => { const el = document.querySelector<HTMLElement>(`[data-window="${win}"] ${key === 'title' ? '.detail-title' : `[data-key="${key}"] button`}`); el?.focus(); if (el instanceof HTMLTextAreaElement) el.select(); else el?.click() }
  useCommands({
    'task.done': () => toggleDone(task), 'task.status': press('status'), 'task.priority': press('priority'), 'task.size': press('size'), 'task.due': press('due'), 'task.edit': press('title'),
    ...Object.fromEntries(actions.map(a => [`task.${a.value}`, () => a.run(task)])), 'task.locate': () => more('locate'), 'task.trash': !task.deletedAt && (() => more('trash')),
  }, front && !!all)
  if (!all) return <DetailShape label="Task details" />
  const update = (patch: Partial<Task>) => act('task.update', { id: task.id, ...patch }, { quiet: true })
  const key = taskKey(task, project)
  const parent = task.parentId ? all.byId.get(task.parentId) : null
  const subtasks = all.list.filter(t => t.parentId === task.id).sort((a, b) => a.order - b.order)
  const claim = activeClaim(task), took = timeTaken(task, starts)
  const began = task.status === 'In Progress' || task.status === 'In Review' ? task.startedAt ?? starts?.get(task.id) : null
  const waits = isClosed(task) ? [] : openBlockers(task, all.byId)
  const blocks = all.list.filter(t => t.blockedBy.includes(task.id) && !isClosed(t))
  const branch = branchName(key, task.title)
  const copy = (text: string) => navigator.clipboard.writeText(text).then(() => useUi.getState().toast({ text: `Copied ${text}` }))

  function more(v: string) {
    if (v === 'copy-key') copy(key)
    else if (v === 'copy-branch') copy(branch)
    else if (v === 'locate') copyLocation('task', task.id)
    else if (pickedFormat(v) !== null) void downloadRecords({ type: 'task', items: [task] }, pickedFormat(v)!)
    else if (v === 'trash') act('task.delete', { id: task.id }).then(ok => { if (ok) close() })
    else {
      const own = menus.find(x => x.items.some(i => i.value === v))
      if (own) return void run(async () => { await own.m.run(v, task, project) })
      const here = inFolder.find(a => a.value === v)
      if (here) void run(() => here.run(folder!, branch, task))
      else actions.find(a => a.value === v)?.run(task)
    }
  }

  const place = !task.parentId && isOn('projects') && <>
    <dt><FolderKanban size={14} />Project</dt>
    <dd>{projects.length || project ? <Select label="Project" value={task.projectId} placeholder="Choose a project" options={projectOptions(projects)} onChange={v => v && act('task.update', { id: task.id, projectId: v })} />
      : <Button small variant="quiet" onClick={() => newProject()}>New project</Button>}</dd>
  </>

  return (
    <WindowPanel label="Task details" name={`${project ? `${key} ` : ''}${task.title}`} header={<>
      <span className="detail-crumb">
        {project ? <button type="button" className="key key-copy" title="Copy key" onClick={() => copy(key)}>{key}</button> : <span className="key">{isOn('projects') ? 'Unsorted' : 'Task'}</span>}
        {parent && <><span className="faint">in</span><button type="button" className="link-btn" onClick={() => setParam('task', parent.id)}>{parent.title}</button></>}
      </span>
      <Menu label="Task actions" placement="bottom-end" onPick={more} items={[
        ...(project ? [{ value: 'copy-key', label: 'Copy key', icon: <Copy size={14} />, hint: key }, { value: 'copy-branch', label: 'Copy branch name', icon: <GitBranch size={14} /> }] : []),
        ...actions.map(({ value, label, icon: Icon }) => ({ value, label, icon: <Icon size={14} /> })),
        { value: 'locate', label: 'Copy location for AI', icon: <MapPin size={14} /> },
        recordDownload({ type: 'task', items: [task] }),
        ...(inFolder.length ? ['divider' as const, ...inFolder.map(({ value, label, icon: Icon }) => ({ value, label, icon: <Icon size={14} />, disabled: busy }))] : []),
        ...menus.flatMap(({ items }) => (items.length ? ['divider' as const, ...items.map(({ value, label, icon: Icon, disabled }) => ({ value, label, icon: <Icon size={14} />, disabled: busy || disabled }))] : [])),
        'divider',
        { value: 'trash', label: 'Move to Trash', icon: <Trash2 size={14} />, danger: true },
      ]} trigger={props => <IconButton small label="Task actions" {...props}><MoreHorizontal size={16} /></IconButton>} />
    </>}>
      {task.deletedAt && (
        <div className="notice amber"><Trash2 size={15} /><div style={{ flex: 1 }}>This task is in Trash.</div>
          <Button small icon={<RotateCcw size={13} />} onClick={() => act('task.restore', { id: task.id })}>Restore</Button></div>
      )}
      <div className="detail-head"><TaskCheck status={task.status} color={customStatusOf(task, statuses)?.color} title={task.title} onToggle={() => toggleDone(task)} />
        <EditableText className="detail-title" value={task.title} label="Title" onSave={title => title && update({ title })} /></div>
      {claim && <p className="claim-line"><Bot size={15} /><span><strong>{claim.agent}</strong> is working on this, active {ago(claim.at)}</span></p>}
      {waits.length > 0 && <p className="waits-line"><Ban size={14} /><span>Waits for {waits.map((w, i) => <React.Fragment key={w.id}>{i > 0 && ', '}<button type="button" className="link-btn" onClick={() => setParam('task', w.id)}>{w.title}</button></React.Fragment>)}</span></p>}

      <div className="detail-split">
      <DetailSide>
      {/* What's set on nearly every task, large enough to hit; what it belongs to, quieter under it. */}
      <dl className="facts">
        <div><dt>Status</dt>
        <dd data-key="status"><StatusSelect record={task} of="task" onChange={update} /></dd></div>
        <div><dt>Priority</dt>
        <dd data-key="priority"><Select label="Priority" placeholder="Not set" value={task.priority === 'None' ? null : task.priority} options={priorityOptions()} onChange={v => v && update({ priority: v })} /></dd></div>
        <div><dt>Size</dt>
        <dd data-key="size"><Select label="Size" value={task.size} allowEmpty="Not set" options={SIZE.map(s => ({ value: s, label: s, description: { XS: 'Under an hour', S: 'Half a day', M: 'A day or two', L: 'Most of a week', XL: 'Too big: split it' }[s] }))} onChange={v => update({ size: v })} /></dd></div>
        <div><dt>Due</dt>
        <dd data-key="due"><DayPicker label="Due date" value={task.dueDate} onChange={date => update(dayPatch(date))}
          time={task.dueTime} onTimeChange={(time, date) => update(timePatch(time, date))} /></dd></div>
        <div><dt>Day block</dt>
        <dd data-key="block"><Select label="Day block" value={blockOf(task)} allowEmpty={ANY_TIME} options={blockOptions} onChange={block => update(blockPatch(block, task))} /></dd></div>
      </dl>
      <dl className="props">
        {place}
        <dt><RepeatIcon size={14} />Repeats</dt>
        <dd title="Finishing it makes the next one"><RepeatSelect value={task.repeat} onChange={repeat => update({ repeat })} /></dd>
        {project && (task.parentId ? !!phase : phases.length > 0 && milestones.length > 0) && <>
          <dt><Layers size={14} />Phase</dt>
          <dd>{task.parentId ? phase!.title : <Select label="Phase" value={phase?.id ?? null} allowEmpty="None" options={phaseOptions(phases, milestones)}
            onChange={v => update({ milestoneId: milestoneFor(v, milestones, task.milestoneId) })} />}</dd>
        </>}
        {project && <>
          <dt><MilestoneIcon size={14} />Milestone</dt>
          <dd className="prop-milestone">{task.parentId ? (inherited
              ? <><button type="button" className="link-btn" onClick={() => setParam('milestone', inherited.id)}>{inherited.title}</button><span className="faint">through its parent task</span></>
              : <span className="faint">Set on its parent task</span>)
            : milestones.length ? <>
              <Select label="Milestone" value={task.milestoneId} allowEmpty="None" options={milestonesByPhase(milestones, phases)} onChange={v => update({ milestoneId: v })} />
              {task.milestoneId && milestones.some(m => m.id === task.milestoneId) && <IconButton size="s" variant="ghost" label="Open the milestone" icon={<ArrowUpRight size={14} />} onClick={() => setParam('milestone', task.milestoneId!)} />}
            </> : <a className="link-btn" href={href(projectHref(project, 'roadmap'))}>Not on the roadmap yet</a>}</dd>
        </>}
        {project && <>
          <dt><Ban size={14} />Waits for</dt>
          <dd><Dropdown multiple variant="ghost" size="s" label="Tasks that have to be finished first" placeholder="Nothing" value={task.blockedBy.filter(b => { const t = all.byId.get(b); return t && !t.deletedAt })} searchable
            searchPlaceholder="Find a task by name or key…" emptyText="No task like that in this project"
            options={waitChoices(all.list.filter(t => t.projectId === project.id && t.id !== task.id && t.parentId !== task.id && (!isClosed(t) || task.blockedBy.includes(t.id))), project, statuses)}
            onChange={blockedBy => update({ blockedBy })} /></dd>
        </>}
        {task.status === 'Done' && task.completedAt && <><dt><CheckCircle2 size={14} />Done</dt><dd><time dateTime={task.completedAt}>{doneLabel(task.completedAt)}</time></dd></>}
        {(began || took !== null) && <>
          <dt><Timer size={14} />{took === null ? 'Started' : 'Took'}</dt>
          <dd title={took === null ? undefined : 'Includes nights and weekends'}>{took === null ? ago(began!) : `${lengthText(took)}${task.size ? `, meant to be ${MEANT[task.size].text}` : ''}`}</dd>
        </>}
        <dt><Tag size={14} />Labels</dt>
        <dd><TagInput value={task.labels} onChange={labels => update({ labels })} placeholder="Add a label" suggestions={[...new Set(all.list.filter(t => t.projectId === task.projectId).flatMap(t => t.labels))]} aria-label="Labels" /></dd>
        <Slot name="taskFacts" task={task} />
        {task.sourceUrl && <><dt><Link2 size={14} />Source</dt><dd><a className="source-link" href={task.sourceUrl} target="_blank" rel="noreferrer">{task.sourceUrl.replace(/^https?:\/\/(www\.)?|\/$/g, '')}</a></dd></>}
      </dl>
      </DetailSide>
      <div className="detail-main">
      <RichField value={task.description} label="Description" place={{ projectId: task.projectId ?? null, folderId: null }} id={task.id} placeholder="Describe the task, or type “/”" onSave={description => update({ description })} />
      <Acceptance task={task} update={update} />

      {(
        <section className="section">
          <div className="section-head"><h2>Subtasks {subtasks.length > 0 && <span className="count">{subtasks.filter(s => s.status === 'Done').length}/{subtasks.length}</span>}</h2></div>
          <Paged items={subtasks} size={10} noun={['subtask', 'subtasks']} label="Pages of Subtasks" idOf={idOf}>{page => <div className="rows">
            {page.map(s => <TaskRow key={s.id} task={s} project={project} byId={all.byId} />)}
            <QuickAdd placeholder="Add a subtask…" defaults={{ parentId: task.id, projectId: task.projectId }} />
          </div>}</Paged>
        </section>
      )}
      {blocks.length > 0 && (
        <section className="section">
          <div className="section-head"><h2>Holds up <span className="count">{blocks.length}</span></h2></div>
          <Paged items={blocks} size={10} noun={['task', 'tasks']} label="Pages of Holds up">{page => <div className="rows">
            {page.map(t => <TaskRow key={t.id} task={t} project={project} byId={all.byId} />)}
          </div>}</Paged>
        </section>
      )}
      {handoffs.length > 0 && isOn('handoffs') && (
        <section className="section">
          <div className="section-head"><h2>Handoff {handoffs.length > 1 && <span className="count">{handoffs.length}</span>}</h2></div>
          <div className="note-feed">{handoffs.map(n => <NoteItem key={n.id} note={n} />)}</div>
        </section>
      )}
      <section className="section">
        <div className="section-head"><h2>Notes {written.length > 0 && <span className="count">{written.length}</span>}</h2></div>
        <NoteComposer projectId={task.projectId} taskId={task.id} />
        {written.length > 0 && <Paged items={written} size={10} noun={['note', 'notes']} label="Pages of Notes">
          {page => <div className="note-feed">{page.map(n => <NoteItem key={n.id} note={n} />)}</div>}
        </Paged>}
      </section>
      <HistoryList targetId={task.id} />
      </div>
      </div>
    </WindowPanel>
  )
}
