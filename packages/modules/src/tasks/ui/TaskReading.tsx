import React from 'react'
import { Ban, Bot, FileText, Flag, FolderKanban, Layers, Milestone as MilestoneIcon, Repeat as RepeatIcon, Tag } from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@devflow/core/database/db'
import { activeClaim, isClosed, openBlockers, taskKey } from '@devflow/core/model/plan'
import { repeatText } from '@devflow/core/model/repeat'
import { customStatusOf } from '@devflow/core/model/status'
import type { Project, Task } from '@devflow/core/model/schemas'
import { linkUrl } from '@devflow/core/github/repo'
import { repoOf } from '@devflow/core/github/repoOf'
import { linkLabel } from '@devflow/core/actions/entities/links'
import { ago, doneLabel, dueLabel } from '@devflow/kit/data/format'
import { act, projectHref, useRecord, useTasks } from '@devflow/kit/data/hooks'
import { href, setParam } from '@devflow/kit/routing/router'
import { Checkbox, Pill, TaskCheck, WindowPanel, Paged } from '@devflow/ui'
import { Markdown } from '@devflow/ui/Markdown'
import { HistoryList } from '@devflow/kit/activity/HistoryList'
import { StatusLabel, useStatuses } from '@devflow/kit/layout/status'
import { DetailShape } from '@devflow/kit/layout/DetailShape'
import { priorityTone, TaskRow, toggleDone } from '@devflow/kit/tasks/TaskRow'
import { isOn } from '@devflow/core/modules/flags'

/** A task on the phone: all there is to read, and what can be checked off. It is changed on the computer. */
export function TaskReading({ task, project }: { task: Task; project: Project | null }) {
  const all = useTasks(), statuses = useStatuses()
  const parent = task.parentId ? all?.byId.get(task.parentId) : undefined
  const milestone = useRecord('milestone', task.milestoneId ?? parent?.milestoneId), phase = useRecord('phase', milestone?.phaseId)
  const notes = useLiveQuery(() => db.notes.where('taskId').equals(task.id).toArray(), [task.id])?.filter(n => !n.deletedAt).sort((a, b) => b.id.localeCompare(a.id)) ?? []
  if (!all) return <DetailShape label="Task details" />
  const claim = activeClaim(task), waits = isClosed(task) ? [] : openBlockers(task, all.byId), due = task.dueDate ? dueLabel(task.dueDate, false, null, task.dueTime ? null : task.dueBlock) : null
  const list = (title: string, tasks: Task[]) => tasks.length > 0 && (
    <section className="section">
      <div className="section-head"><h2>{title} <span className="count">{title === 'Subtasks' ? `${tasks.filter(isClosed).length}/${tasks.length}` : tasks.length}</span></h2></div>
      <Paged items={tasks} size={10} noun={['task', 'tasks']}>{page => <div className="rows">{page.map(t => <TaskRow key={t.id} task={t} project={project} byId={all.byId} />)}</div>}</Paged>
    </section>
  )
  const written = (title: string, of: typeof notes) => of.length > 0 && (
    <section className="section">
      <div className="section-head"><h2>{title}</h2></div>
      {of.map(n => <article key={n.id} className="reading-note">{n.title && <h3>{n.title}</h3>}<Markdown source={n.body} /><p className="faint">{ago(n.createdAt)}</p></article>)}
    </section>
  )
  return (
    <WindowPanel label="Task details" name={task.title} header={
      <span className="detail-crumb"><span className="key">{project ? taskKey(task, project) : isOn('projects') ? 'Unsorted' : 'Task'}</span>
        {parent && <><span className="faint">in</span><button type="button" className="link-btn" onClick={() => setParam('task', parent.id)}>{parent.title}</button></>}</span>}>
      <div className="detail-head"><TaskCheck status={task.status} color={customStatusOf(task, statuses)?.color} title={task.title} onToggle={() => toggleDone(task)} />
        <h2 className="detail-title">{task.title}</h2></div>
      {claim && <p className="claim-line"><Bot size={15} /><span><strong>{claim.agent}</strong> is working on this, active {ago(claim.at)}</span></p>}
      {waits.length > 0 && <p className="waits-line"><Ban size={14} /><span>Waits for {waits.map((w, i) => <React.Fragment key={w.id}>{i > 0 && ', '}<button type="button" className="link-btn" onClick={() => setParam('task', w.id)}>{w.title}</button></React.Fragment>)}</span></p>}
      <dl className="reading-facts">
        <dt>Status</dt><dd><StatusLabel record={task} /></dd>
        {task.status === 'Done' && task.completedAt && <><dt>Done</dt><dd><time dateTime={task.completedAt}>{doneLabel(task.completedAt)}</time></dd></>}
        {due && <><dt>Due</dt><dd>{due.tone ? <Pill tone={due.tone}>{due.text}</Pill> : due.text}{task.dueTime && ` at ${task.dueTime}`}</dd></>}
        {task.priority !== 'None' && <><dt>Priority</dt><dd><Pill tone={priorityTone(task.priority)}>{task.priority}</Pill></dd></>}
        {task.size && <><dt>Size</dt><dd>{task.size}</dd></>}
        {project && <><dt><FolderKanban size={14} />Project</dt><dd><a className="link-btn" href={href(projectHref(project))}>{project.name}</a></dd></>}
        {phase && <><dt><Layers size={14} />Phase</dt><dd>{phase.title}</dd></>}
        {milestone && <><dt><MilestoneIcon size={14} />Milestone</dt><dd>{milestone.title}</dd></>}
        {task.repeat && <><dt><RepeatIcon size={14} />Repeats</dt><dd>{repeatText(task.repeat)}</dd></>}
        {task.labels.length > 0 && <><dt><Tag size={14} />Labels</dt><dd>{task.labels.map(l => <Pill key={l}>{l}</Pill>)}</dd></>}
        {repoOf(project) && task.links.length > 0 && <><dt><Flag size={14} />GitHub</dt><dd>{task.links.map(l => <a key={`${l.kind}${l.ref}`} className="link-btn" href={linkUrl(l)} target="_blank" rel="noreferrer">{linkLabel(l)}</a>)}</dd></>}
        {task.sourceUrl && <><dt><FileText size={14} />Source</dt><dd><a className="link-btn" href={task.sourceUrl} target="_blank" rel="noreferrer">{task.sourceUrl.replace(/^https?:\/\/(www\.)?|\/$/g, '')}</a></dd></>}
      </dl>
      {task.description && <section className="section"><div className="section-head"><h2>Description</h2></div><Markdown source={task.description} /></section>}
      {task.acceptance.length > 0 && (
        <section className="section">
          <div className="section-head"><h2>Done when <span className="count">{task.acceptance.filter(a => a.done).length}/{task.acceptance.length}</span></h2></div>
          <ul className="reading-checks">{task.acceptance.map((a, i) => (
            <li key={i}><label data-done={a.done || undefined}><Checkbox checked={a.done} aria-label={a.text} onChange={done => act('task.update', { id: task.id, acceptance: task.acceptance.map((x, n) => (n === i ? { ...x, done } : x)) }, { quiet: true })} /><span>{a.text}</span></label></li>))}</ul>
        </section>
      )}
      {list('Subtasks', all.list.filter(t => t.parentId === task.id).sort((a, b) => a.order - b.order))}
      {list('Holds up', all.list.filter(t => t.blockedBy.includes(task.id) && !isClosed(t)))}
      {isOn('handoffs') && written('Handoff', notes.filter(n => n.kind === 'handoff'))}
      {written('Notes', notes.filter(n => n.kind !== 'handoff'))}
      <HistoryList targetId={task.id} />
    </WindowPanel>
  )
}
