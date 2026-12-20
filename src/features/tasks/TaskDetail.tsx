import React, { useEffect, useState } from 'react'
import { TaskGoogle } from '../google/TaskGoogle'
import {
  ArrowUpRight, Ban, Bot, CircleDot, Copy, FolderKanban, GitBranch, GitCommitHorizontal, GitPullRequest, Link2, Milestone as MilestoneIcon, MoreHorizontal, Plus, ClipboardPaste, RotateCcw, Tag, Trash2, X, MapPin,
} from 'lucide-react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../database/db'
import { activeClaim, isClosed, openBlockers, taskKey } from '../../core/model/plan'
import { linkLabel } from '../../core/actions/entities'
import { linkUrl, parseGitHubUrl } from '../../core/github/repo'
import { branchName } from '../../core/model/ids'
import { customStatusOf } from '../../core/model/status'
import { StatusSelect, useStatuses } from '../statuses/status'
import { SIZE, type Project, type Task, type TaskLink } from '../../core/model/schemas'
import { Button, Checkbox, Dropdown, IconButton, Menu, Select, TagInput, TaskCheck, WindowForm, WindowPanel, openWindow, useWindow } from '../../ui'
import { Markdown } from '../../ui/Markdown'
import { act, copyLocation, projectHref, repoAct, useBusy, useProjects, useRecord, useRecords, useSnapshot, useTasks } from '../../app/hooks'
import { ago } from '../../app/format'
import { href, navigate, setParam, useRoute } from '../../app/router'
import { EditableText } from '../../app/EditableText'
import { useUi } from '../../app/state'
import { NoteItem, NoteComposer } from '../notes/NoteItem'
import { HistoryList } from '../activity/HistoryList'
import { newProject } from '../projects/NewProject'
import { DayPicker } from './TaskOptions'
import { QuickAdd, TaskRow, toggleDone } from './TaskRow'
import './detail.css'
import { DetailShape } from './DetailShape'
import { priorityOptions, projectOptions } from '../../app/options'

export function TaskDetail({ id }: { id: string }) {
  const task = useRecord('task', id)
  const project = useRecord('project', task?.projectId)
  if (task === undefined || project === undefined) return <DetailShape label="Task details" />
  if (!task) return <WindowPanel label="Task details"><p className="muted">This task doesn’t exist. It may have been deleted on another device.</p></WindowPanel>
  return <TaskBody task={task} project={project} />
}

function TaskBody({ task, project }: { task: Task; project: Project | null }) {
  const { close } = useWindow()
  const all = useTasks()
  const statuses = useStatuses()
  const projects = useProjects() ?? []
  const milestones = useRecords('milestone', m => m.projectId === task.projectId, [task.projectId]) ?? []
  const parentTask = task.parentId ? all?.byId.get(task.parentId) : undefined
  const inherited = parentTask?.milestoneId ? milestones.find(m => m.id === parentTask.milestoneId) : undefined
  const notes = useLiveQuery(() => db.notes.where('taskId').equals(task.id).toArray(), [task.id])?.filter(n => !n.deletedAt).sort((a, b) => b.id.localeCompare(a.id)) ?? []
  const handoffs = notes.filter(n => n.kind === 'handoff'), written = notes.filter(n => n.kind !== 'handoff')
  const [busy, run] = useBusy()
  const snap = useSnapshot(project?.repo)
  if (!all) return <DetailShape label="Task details" />
  const update = (patch: Partial<Task>) => act('task.update', { id: task.id, ...patch }, { quiet: true })
  const key = taskKey(task, project)
  const parent = task.parentId ? all.byId.get(task.parentId) : null
  const subtasks = all.list.filter(t => t.parentId === task.id).sort((a, b) => a.order - b.order)
  const claim = activeClaim(task)
  const waits = isClosed(task) ? [] : openBlockers(task, all.byId)
  const blocks = all.list.filter(t => t.blockedBy.includes(task.id) && !isClosed(t))
  const branch = branchName(key, task.title)
  const hasIssue = task.links.some(l => l.kind === 'issue' && l.repo.toLowerCase() === project?.repo?.toLowerCase())
  const copy = (text: string) => navigator.clipboard.writeText(text).then(() => useUi.getState().toast({ text: `Copied ${text}` }))

  const more = (v: string) => {
    if (v === 'copy-key') copy(key)
    else if (v === 'copy-branch') copy(branch)
    else if (v === 'locate') copyLocation('task', task.id)
    else if (v === 'branch') run(() => repoAct('branch.create', { projectId: project!.id, taskId: task.id }))
    else if (v === 'publish') openWindow(close => <PublishForm id={task.id} onClose={close} />, { id: `publish-${task.id}`, icon: <CircleDot size={16} /> })
    else if (v === 'trash') act('task.delete', { id: task.id }).then(ok => { if (ok) close() })
  }

  const place = !task.parentId && <>
    <dt><FolderKanban size={14} />Project</dt>
    <dd>{projects.length || project ? <Select label="Project" value={task.projectId} placeholder="Choose a project" options={projectOptions(projects)} onChange={v => v && act('task.update', { id: task.id, projectId: v })} />
      : <Button small variant="quiet" onClick={newProject}>New project</Button>}</dd>
  </>

  return (
    <WindowPanel label="Task details" name={`${project ? `${key} ` : ''}${task.title}`} header={<>
      <span className="detail-crumb">
        {project ? <button type="button" className="key key-copy" title="Copy key" onClick={() => copy(key)}>{key}</button> : <span className="key">Unsorted</span>}
        {parent && <><span className="faint">in</span><button type="button" className="link-btn" onClick={() => setParam('task', parent.id)}>{parent.title}</button></>}
      </span>
      <Menu label="Task actions" placement="bottom-end" onPick={more} items={[
        ...(project ? [{ value: 'copy-key', label: 'Copy key', icon: <Copy size={14} />, hint: key }, { value: 'copy-branch', label: 'Copy branch name', icon: <GitBranch size={14} /> }] : []),
        { value: 'locate', label: 'Copy location for AI', icon: <MapPin size={14} /> },
        ...(project?.repo ? ['divider' as const, { value: 'branch', label: 'Create the branch on GitHub', icon: <GitBranch size={14} />, disabled: busy || task.links.some(l => l.kind === 'branch') },
          { value: 'publish', label: hasIssue ? 'Has an issue' : 'Open an issue from this…', icon: <CircleDot size={14} />, disabled: hasIssue }] : []),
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
      <div className="detail-side">
      {/* What's set on nearly every task, large enough to hit; what it belongs to, quieter under it. */}
      <dl className="facts">
        <div><dt>Status</dt>
        <dd><StatusSelect record={task} of="task" onChange={update} /></dd></div>
        <div><dt>Priority</dt>
        <dd><Select label="Priority" placeholder="Not set" value={task.priority === 'None' ? null : task.priority} options={priorityOptions()} onChange={v => v && update({ priority: v })} /></dd></div>
        <div><dt>Size</dt>
        <dd><Select label="Size" value={task.size} allowEmpty="Not set" options={SIZE.map(s => ({ value: s, label: s, description: { XS: 'Under an hour', S: 'Half a day', M: 'A day or two', L: 'Most of a week', XL: 'Too big: split it' }[s] }))} onChange={v => update({ size: v })} /></dd></div>
        <div><dt>Due</dt>
        <dd><DayPicker label="Due date" value={task.dueDate} onChange={dueDate => update(dueDate ? { dueDate } : { dueDate: null, dueTime: null })}
          time={task.dueTime} onTimeChange={(dueTime, dueDate) => update({ dueDate, dueTime })} /></dd></div>
      </dl>
      <dl className="props">
        {place}
        {project && <>
          <dt><MilestoneIcon size={14} />Milestone</dt>
          <dd className="prop-milestone">{task.parentId ? (inherited
              ? <><button type="button" className="link-btn" onClick={() => setParam('milestone', inherited.id)}>{inherited.title}</button><span className="faint">through its parent task</span></>
              : <span className="faint">Set on its parent task</span>)
            : milestones.length ? <>
              <Select label="Milestone" value={task.milestoneId} allowEmpty="None" options={milestones.sort((a, b) => a.order - b.order).map(m => ({ value: m.id, label: m.title }))} onChange={v => update({ milestoneId: v })} />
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
        <dt><Tag size={14} />Labels</dt>
        <dd><TagInput value={task.labels} onChange={labels => update({ labels })} placeholder="Add a label" suggestions={[...new Set(all.list.filter(t => t.projectId === task.projectId).flatMap(t => t.labels))]} aria-label="Labels" /></dd>
        {project?.repo && <>
          <dt><Link2 size={14} />GitHub</dt>
          <dd className="links">
            {task.links.map(l => <LinkPill key={`${l.kind}${l.ref}`} link={l} project={project} onRemove={() => act('task.unlink', { id: task.id, link: l })} />)}
            <LinkPicker task={task} project={project} items={[
              ...(snap?.pulls ?? []).map(p => ({ kind: 'pr' as const, ref: String(p.number), title: p.title, open: p.state === 'open' })),
              ...(snap?.issues ?? []).map(i => ({ kind: 'issue' as const, ref: String(i.number), title: i.title, open: i.state === 'open' })),
              ...(snap?.branches ?? []).filter(b => b.name !== snap?.defaultBranch).map(b => ({ kind: 'branch' as const, ref: b.name, title: b.name, open: true })),
            ]} />
          </dd>
        </>}
        <TaskGoogle task={task} />
        {task.sourceUrl && <><dt><Link2 size={14} />Source</dt><dd><a className="source-link" href={task.sourceUrl} target="_blank" rel="noreferrer">{task.sourceUrl.replace(/^https?:\/\/(www\.)?|\/$/g, '')}</a></dd></>}
      </dl>
      </div>
      <div className="detail-main">
      <MarkdownField value={task.description} label="Description" placeholder="What has to happen, and why…" onSave={description => update({ description })} />
      <Acceptance task={task} update={update} />

      {!task.parentId && (
        <section className="section">
          <div className="section-head"><h2>Subtasks {subtasks.length > 0 && <span className="count">{subtasks.filter(s => s.status === 'Done').length}/{subtasks.length}</span>}</h2></div>
          <div className="rows">
            {subtasks.map(s => <TaskRow key={s.id} task={s} project={project} byId={all.byId} />)}
            <QuickAdd placeholder="Add a subtask…" defaults={{ parentId: task.id, projectId: task.projectId }} />
          </div>
        </section>
      )}
      {blocks.length > 0 && (
        <section className="section">
          <div className="section-head"><h2>Holds up <span className="count">{blocks.length}</span></h2></div>
          <div className="rows">{blocks.map(t => <TaskRow key={t.id} task={t} project={project} byId={all.byId} />)}</div>
        </section>
      )}
      {handoffs.length > 0 && (
        <section className="section">
          <div className="section-head"><h2>Handoff {handoffs.length > 1 && <span className="count">{handoffs.length}</span>}</h2></div>
          <div className="note-feed">{handoffs.map(n => <NoteItem key={n.id} note={n} />)}</div>
        </section>
      )}
      <section className="section">
        <div className="section-head"><h2>Notes {written.length > 0 && <span className="count">{written.length}</span>}</h2></div>
        <NoteComposer projectId={task.projectId} taskId={task.id} />
        {written.length > 0 && <div className="note-feed">{written.map(n => <NoteItem key={n.id} note={n} />)}</div>}
      </section>
      <HistoryList targetId={task.id} />
      </div>
      </div>
    </WindowPanel>
  )
}

/** Markdown that shows rendered, and turns into its text when clicked. */
export function MarkdownField({ value, onSave, label, placeholder }: { value: string; onSave: (v: string) => void; label: string; placeholder: string }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  useEffect(() => { if (!editing) setDraft(value) }, [value, editing])
  const save = () => { setEditing(false); if (draft !== value) onSave(draft) }
  return (
    <section className="section">
      <div className="section-head"><h2>{label}</h2>{!editing && value && <Button small variant="quiet" onClick={() => setEditing(true)}>Edit</Button>}</div>
      {editing ? (
        <textarea className="textarea md-edit" autoFocus aria-label={label} value={draft} placeholder={placeholder} rows={Math.min(18, Math.max(4, draft.split('\n').length + 1))}
          onChange={e => setDraft(e.target.value)} onBlur={save}
          onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setDraft(value); setEditing(false) } if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save() }} />
      ) : value ? <Markdown source={value} onDoubleClick={() => setEditing(true)} />
        : <button type="button" className="placeholder-btn" onClick={() => setEditing(true)}>{placeholder}</button>}
    </section>
  )
}

function Acceptance({ task, update }: { task: Task; update: (p: Partial<Task>) => void }) {
  const [text, setText] = useState('')
  const list = task.acceptance
  const set = (acceptance: Task['acceptance']) => update({ acceptance })
  return (
    <section className="section">
      <div className="section-head"><h2>Done when {list.length > 0 && <span className="count">{list.filter(a => a.done).length}/{list.length}</span>}</h2></div>
      <div className="group">
      <ul className="acceptance">
        {list.map((a, i) => (
          <li key={i}>
            <Checkbox checked={a.done} onChange={done => set(list.map((x, n) => (n === i ? { ...x, done } : x)))} label={a.text} />
            <IconButton small className="row-actions" label={`Remove “${a.text}”`} onClick={() => set(list.filter((_, n) => n !== i))}><X size={13} /></IconButton>
          </li>
        ))}
      </ul>
      <form className="quick-add" onSubmit={e => { e.preventDefault(); if (text.trim()) { set([...list, { text: text.trim(), done: false }]); setText('') } }}>
        <span className="quick-add-plus" aria-hidden>+</span>
        <input className="input bare" value={text} onChange={e => setText(e.target.value)} placeholder="Something that must be true…" aria-label="Add an acceptance item" />
      </form>
      </div>
    </section>
  )
}

const LINK_ICON = { issue: CircleDot, pr: GitPullRequest, branch: GitBranch, commit: GitCommitHorizontal }
/** A pull request, issue or commit of the project's own repo opens in DevFlow; anything else on GitHub. */
export function LinkPill({ link, project, onRemove }: { link: TaskLink; project?: Project | null; onRemove?: () => void }) {
  const Icon = LINK_ICON[link.kind]
  const here = !!project?.repo && link.kind !== 'branch' && link.repo.toLowerCase() === project.repo.toLowerCase()
  const route = useRoute()
  const open = (e: React.MouseEvent) => {
    if (!here || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
    e.preventDefault()
    if (route.path[0] === 'projects' && route.path[1] === project!.id) setParam(link.kind, link.ref)
    else navigate(projectHref(project!, 'github'), { [link.kind]: link.ref })
  }
  return (
    <span className="link-pill">
      <a href={here ? href(projectHref(project!, 'github'), { [link.kind]: link.ref }) : linkUrl(link)} {...(here ? {} : { target: '_blank', rel: 'noreferrer' })} onClick={open}
        title={here ? `Open ${linkLabel(link)}` : `${link.repo} ${linkLabel(link)} on GitHub`}><Icon size={13} /><span>{linkLabel(link)}</span></a>
      {onRemove && <button type="button" aria-label={`Remove link to ${linkLabel(link)}`} onClick={onRemove}><X size={11} /></button>}
    </span>
  )
}

function LinkPicker({ task, project, items }: { task: Task; project: Project; items: { kind: TaskLink['kind']; ref: string; title: string; open: boolean }[] }) {
  const free = items.filter(i => !task.links.some(l => l.kind === i.kind && l.ref === i.ref && l.repo.toLowerCase() === project.repo!.toLowerCase()))
  const paste = async () => {
    const text = await navigator.clipboard.readText().catch(() => '')
    const u = parseGitHubUrl(text.trim())
    if (!u || u.kind === 'repo' || !u.ref) return useUi.getState().toast({ text: 'Copy the address of an issue, pull request, branch or commit first.', tone: 'error' })
    act('task.link', { id: task.id, link: { kind: u.kind, repo: u.repo, ref: u.ref } })
  }
  return (
    <>
      <Dropdown variant="ghost" size="s" className="link-add" label="Link something from GitHub" icon={task.links.length ? <Plus size={13} /> : undefined} placeholder={task.links.length ? 'Link' : 'Link a PR, issue or branch'} value={null} searchable searchPlaceholder="Issue, PR or branch…" emptyText="Nothing matches"
        options={free.slice(0, 120).map(i => ({ value: `${i.kind} ${i.ref}`, label: i.kind === 'branch' ? i.title : `#${i.ref} ${i.title}`, group: { pr: 'Pull requests', issue: 'Issues', branch: 'Branches', commit: 'Commits' }[i.kind], description: i.open ? undefined : 'Closed' }))}
        onChange={v => { if (!v) return; const at = v.indexOf(' '); act('task.link', { id: task.id, link: { kind: v.slice(0, at), repo: project.repo, ref: v.slice(at + 1) } }) }} />
      <IconButton small className="link-paste" label="Link the GitHub address you copied" onClick={paste}><ClipboardPaste size={13} /></IconButton>
    </>
  )
}

function PublishForm({ id, onClose }: { id: string; onClose: () => void }) {
  const task = useRecord('task', id)
  const project = useRecord('project', task?.projectId)
  const [busy, run] = useBusy()
  if (!task || !project) return null
  const list = task.acceptance.map(a => `- [${a.done ? 'x' : ' '}] ${a.text}`).join('\n')
  return (
    <WindowForm title="Open an issue from this task" name={`Issue: ${task.title}`} description={<>In <strong>{project.repo}</strong>. Only what you see here is sent; notes stay in DevFlow.</>}
      onSubmit={e => { e.preventDefault(); run(async () => { if (await repoAct('task.publish', { projectId: project.id, taskId: task.id })) onClose() }) }}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" loading={busy}>Open issue</Button></>}>
      <div className="issue-preview"><h3>{task.title}</h3><Markdown source={[task.description, list && `### Done when\n\n${list}`, `_${taskKey(task, project)}_`].filter(Boolean).join('\n\n')} /></div>
    </WindowForm>
  )
}

/** Tasks to wait for: the title first, then its key and status, grouped from what is being worked on to what is finished. */
const WAIT_ORDER = ['In Progress', 'In Review', 'Todo', 'Backlog', 'Done', 'Cancelled'] as const
const WAIT_GROUP: Record<string, string> = { 'In Progress': 'Being worked on', 'In Review': 'Being worked on', Todo: 'To do', Backlog: 'Backlog', Done: 'Finished', Cancelled: 'Finished' }
function waitChoices(tasks: Task[], project: Project, statuses: ReturnType<typeof useStatuses>) {
  return [...tasks].sort((a, b) => WAIT_ORDER.indexOf(a.status as typeof WAIT_ORDER[number]) - WAIT_ORDER.indexOf(b.status as typeof WAIT_ORDER[number]) || (a.number ?? 0) - (b.number ?? 0))
    .map(t => ({ value: t.id, label: t.title, description: `${taskKey(t, project)} · ${customStatusOf(t, statuses)?.title ?? t.status}`, keywords: taskKey(t, project), group: WAIT_GROUP[t.status] ?? 'To do' }))
}
