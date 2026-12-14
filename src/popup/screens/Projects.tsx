import React, { useEffect, useState } from 'react'
import { FolderKanban, ExternalLink, Github, Bug as BugIcon, ChevronDown, MoreHorizontal, Trash2, Link2 } from 'lucide-react'
import {
  BUG_SEVERITY, BUG_STATUS, PRIORITY, PROJECT_STATUS, type Bug, type Project, type Task,
} from '../../core/model/schemas'
import { act, useKey, useRecord, useRecords } from '../../app/hooks'
import { useRunningTimer } from '../../app/format'
import { parseRepoInput } from '../../app/repos'
import { Button, IconButton, Input, Menu, Pill, Segmented, Select, Skeleton, TextArea, type Tone } from '../../ui'
import { sortTasks } from '../../features/tasks/TaskRow'
import { Empty, Group, InlineAdd, Meter, PTaskRow, ScreenHead, isOpenTask } from '../parts'
import { back, open, openInApp } from '../nav'

const LIVE: Project['status'][] = ['Idea', 'Planning', 'Active', 'On Hold']
const statusTone = (s: string): Tone => (s === 'Active' ? 'green' : s === 'On Hold' ? 'amber' : s === 'Planning' ? 'blue' : undefined)
const isOpenBug = (b: Bug) => !['Fixed', 'Verified', "Won't Fix"].includes(b.status)
export const severityTone = (s: string): Tone => (s === 'Blocker' || s === 'Critical' ? 'red' : s === 'Major' ? 'amber' : undefined)

/** Projects: each with its progress, open bugs and linked repo; add one in a line. */
export function ProjectsTab() {
  const projects = useRecords('project')
  const tasks = useRecords('task', t => !t.parentId)
  const bugs = useRecords('bug', isOpenBug)
  const [showAll, setShowAll] = useState(false)
  if (!projects || !tasks) return <Skeleton rows={4} />

  const list = projects.filter(p => showAll || LIVE.includes(p.status))
    .sort((a, b) => LIVE.indexOf(a.status) - LIVE.indexOf(b.status) || a.name.localeCompare(b.name))
  const hidden = projects.length - projects.filter(p => LIVE.includes(p.status)).length

  return (
    <div className="p-stack">
      <Group title={showAll ? 'All projects' : 'Projects'} count={list.length}
        aside={hidden > 0 && (
          <button type="button" className="btn ghost small" onClick={() => setShowAll(s => !s)} aria-pressed={showAll}>
            {showAll ? 'Hide' : 'Show'} {hidden} finished
          </button>
        )}>
        <div className="rows">
          {list.map(p => {
            const mine = tasks.filter(t => t.projectId === p.id && t.status !== 'Cancelled')
            const done = mine.filter(t => t.status === 'Done').length
            const openBugs = bugs?.filter(b => b.projectId === p.id).length ?? 0
            return (
              <div key={p.id} className="row p-row p-project-row">
                <button className="row-open" aria-label={`Open project ${p.name}`} onClick={() => open({ kind: 'project', id: p.id })} />
                <span className="p-dot l" style={{ background: p.color ?? undefined }} />
                <div className="row-main p-row-main">
                  <span className="row-title">{p.name}</span>
                  <span className="p-row-sub">
                    <span>{mine.length - done} open</span>
                    {openBugs > 0 && <span className="p-bugs"><BugIcon size={10} />{openBugs}</span>}
                    {p.repoFullName && <span className="mono p-repo-ref"><Github size={10} />{p.repoFullName.split('/')[1]}</span>}
                  </span>
                </div>
                <div className="row-meta">
                  {p.status !== 'Active' && <Pill tone={statusTone(p.status)}>{p.status}</Pill>}
                  {mine.length > 0 && <Meter value={done} max={mine.length} label={`${done} of ${mine.length} tasks done`} />}
                </div>
              </div>
            )
          })}
          <InlineAdd placeholder="New project…" label="New project name" parse={false}
            onAdd={async name => {
              const p = await act<Project>('project.create', { name, status: 'Active' }, { quiet: true })
              if (p) open({ kind: 'project', id: p.id })
            }} />
        </div>
      </Group>
      {!projects.length && (
        <Empty icon={<FolderKanban size={16} />} title="No projects yet">
          Type a name above to start one. Projects hold tasks, bugs and a linked GitHub repo.
        </Empty>
      )}
    </div>
  )
}

type ProjectView = 'tasks' | 'bugs'

/** One project: its tasks and bugs, status, priority and repo, all editable here. */
export function ProjectScreen({ id }: { id: string }) {
  const project = useRecord('project', id)
  const tasks = useRecords('task', t => t.projectId === id && !t.parentId, [id])
  const bugs = useRecords('bug', b => b.projectId === id, [id])
  const timer = useRunningTimer()
  const [view, setView] = useState<ProjectView>('tasks')
  const [showDone, setShowDone] = useState(false)
  const [linking, setLinking] = useState(false)
  const [repo, setRepo] = useState('')
  const [name, setName] = useState('')
  useEffect(() => { if (project) setName(project.name) }, [project?.name])

  if (project === undefined || !tasks || !bugs) return <Skeleton rows={6} />
  if (project === null || project.deletedAt) {
    return <div className="p-screen"><ScreenHead title="Project" /><Empty icon={<Trash2 size={16} />} title="This project is gone">It was moved to Trash.</Empty></div>
  }

  const set = (patch: Partial<Project>) => act('project.update', { id, ...patch }, { quiet: true })
  const open_ = sortTasks(tasks.filter(isOpenTask))
  const done = sortTasks(tasks.filter(t => !isOpenTask(t)))
  const openBugs = bugs.filter(isOpenBug)
  const closedBugs = bugs.filter(b => !isOpenBug(b))
  const linkRepo = async (e: React.FormEvent) => {
    e.preventDefault()
    const fullName = parseRepoInput(repo)
    if (!fullName) return
    await act('repository.create', { fullName, projectId: id }, { quiet: true })
    await set({ repoFullName: fullName })
    setRepo('')
    setLinking(false)
  }

  return (
    <div className="p-screen">
      <ScreenHead title={<span className="muted">Project</span>}
        actions={<>
          <IconButton small label="Open in DevFlow" onClick={() => openInApp(`projects/${id}`)}><ExternalLink size={14} /></IconButton>
          <Menu label="Project actions" placement="bottom-end"
            onPick={(v: string) => {
              if (v === 'board') openInApp(`projects/${id}/board`)
              if (v === 'unlink') set({ repoFullName: null })
              if (v === 'delete') { act('project.delete', { id }); back() }
            }}
            items={[
              { value: 'board', label: 'Open board', icon: <FolderKanban size={14} /> },
              ...(project.repoFullName ? [{ value: 'unlink', label: 'Unlink repo', icon: <Github size={14} /> }] : []),
              'divider' as const,
              { value: 'delete', label: 'Move to Trash', icon: <Trash2 size={14} />, danger: true },
            ]}
            trigger={props => <IconButton small label="More" {...props}><MoreHorizontal size={15} /></IconButton>} />
        </>} />

      <div className="p-detail">
        <div className="p-title-row"><span className="p-dot l p-title-dot" style={{ background: project.color ?? undefined }} /><input className="input bare p-title-input" value={name} aria-label="Project name" onChange={e => setName(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
          onBlur={() => { const n = name.trim(); if (n && n !== project.name) set({ name: n }); else setName(project.name) }} /></div>

        <div className="p-inline-props">
          <Select size="s" className="ghost" label="Status" value={project.status} options={PROJECT_STATUS.map(s => ({ value: s, label: s }))} onChange={v => v && set({ status: v })} />
          <Select size="s" className="ghost" label="Priority" value={project.priority} options={PRIORITY.map(s => ({ value: s, label: `${s} priority` }))} onChange={v => v && set({ priority: v })} />
          {project.repoFullName ? (
            <Button small variant="ghost" className="p-chip mono" icon={<Github size={12} />} onClick={() => open({ kind: 'repo', fullName: project.repoFullName! })} title="Issues, PRs and commits">
              <span>{project.repoFullName}</span>
            </Button>
          ) : !linking && (
            <Button small variant="ghost" icon={<Link2 size={12} />} onClick={() => setLinking(true)}>Link repo</Button>
          )}
        </div>
        {linking && (
          <form className="p-inline-form" onSubmit={linkRepo}>
            <Input size="s" autoFocus value={repo} onChange={e => setRepo(e.target.value)} placeholder="owner/repo or github.com URL" aria-label="GitHub repo" />
            <Button small type="submit" variant="primary" disabled={!parseRepoInput(repo)}>Link</Button>
            <Button small variant="ghost" onClick={() => setLinking(false)}>Cancel</Button>
          </form>
        )}

        <Segmented<ProjectView> size="s" label="Show" value={view} onChange={setView}
          options={[{ value: 'tasks', label: `Tasks · ${open_.length}` }, { value: 'bugs', label: `Bugs · ${openBugs.length}` }]} />

        {view === 'tasks' ? (
          <div className="rows">
            {open_.map(t => <PTaskRow key={t.id} task={t} showProject={false} timing={timer?.taskId} />)}
            {showDone && done.map(t => <PTaskRow key={t.id} task={t} showProject={false} />)}
            <InlineAdd placeholder="Add a task…  !high  @login  due:fri" label="Add a task to this project"
              onAdd={(title, fields) => act('task.create', { ...fields, title, projectId: id }, { quiet: true })} />
            {done.length > 0 && (
              <button type="button" className="btn ghost small p-fold" onClick={() => setShowDone(s => !s)} aria-expanded={showDone}>
                {showDone ? 'Hide' : 'Show'} {done.length} done
              </button>
            )}
          </div>
        ) : (
          <div className="rows">
            {[...openBugs, ...(showDone ? closedBugs : [])].map(b => <BugRow key={b.id} bug={b} />)}
            <InlineAdd placeholder="Report a bug…" label="Report a bug in this project" parse={false}
              onAdd={title => act('bug.create', { title, projectId: id }, { quiet: true })} />
            {closedBugs.length > 0 && (
              <button type="button" className="btn ghost small p-fold" onClick={() => setShowDone(s => !s)} aria-expanded={showDone}>
                {showDone ? 'Hide' : 'Show'} {closedBugs.length} closed
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export function BugRow({ bug }: { bug: Bug }) {
  const closed = !isOpenBug(bug)
  return (
    <div className="row p-row">
      <button className="row-open" aria-label={`Open bug ${bug.title}`} onClick={() => open({ kind: 'bug', id: bug.id })} />
      <BugIcon size={14} className={closed ? 'faint' : 'p-bug-icon'} />
      <div className="row-main"><span className={`row-title ${closed ? 'done' : ''}`}>{bug.title}</span></div>
      <div className="row-meta">
        {severityTone(bug.severity) && !closed && <Pill tone={severityTone(bug.severity)}>{bug.severity}</Pill>}
        <Menu label="Change bug status" placement="bottom-end" onPick={(status: Bug['status']) => act('bug.update', { id: bug.id, status })}
          items={BUG_STATUS.map(s => ({ value: s, label: s, checked: s === bug.status }))}
          trigger={props => <button type="button" className="dropdown-trigger dropdown-ghost small p-status-btn" {...props}><span className="dropdown-value">{bug.status}</span><ChevronDown size={12} className="dropdown-chevron" /></button>} />
      </div>
    </div>
  )
}

/** One bug: status, severity, priority, steps to reproduce; turn it into a task. */
export function BugScreen({ id }: { id: string }) {
  const bug = useRecord('bug', id)
  const projects = useRecords('project')
  const key = useKey()
  const [title, setTitle] = useState('')
  const [steps, setSteps] = useState('')
  const [description, setDescription] = useState('')
  useEffect(() => { if (bug) { setTitle(bug.title); setSteps(bug.stepsToReproduce); setDescription(bug.description) } }, [bug?.id, bug?.title, bug?.stepsToReproduce, bug?.description])
  if (bug === undefined) return <Skeleton rows={5} />
  if (bug === null || bug.deletedAt) return <div className="p-screen"><ScreenHead title="Bug" /><Empty icon={<Trash2 size={16} />} title="This bug is gone">It was moved to Trash.</Empty></div>

  const set = (patch: Partial<Bug>) => act('bug.update', { id, ...patch }, { quiet: true })
  const toTask = async () => {
    const t = await act<Task>('task.create', {
      title: `Fix: ${bug.title}`, projectId: bug.projectId, priority: bug.priority, links: bug.links,
      description: [bug.description, bug.stepsToReproduce && `Steps to reproduce:\n${bug.stepsToReproduce}`].filter(Boolean).join('\n\n'),
    })
    if (t) open({ kind: 'task', id: t.id })
  }

  return (
    <div className="p-screen">
      <ScreenHead title={<span className="key">{key(bug.id)}</span>}
        actions={<>
          <IconButton small label="Open in DevFlow" onClick={() => openInApp('bugs', { bug: bug.id })}><ExternalLink size={14} /></IconButton>
          <IconButton small label="Move to Trash" onClick={() => { act('bug.delete', { id }); back() }}><Trash2 size={14} /></IconButton>
        </>} />
      <div className="p-detail">
        <TextArea className="p-title-input bare" autosize maxRows={4} rows={1} value={title} aria-label="Title"
          onChange={e => setTitle(e.target.value.replace(/\n/g, ' '))}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLTextAreaElement).blur() } }}
          onBlur={() => { const t = title.trim(); if (t && t !== bug.title) set({ title: t }); else setTitle(bug.title) }} />
        <dl className="p-props">
          <dt>Status</dt>
          <dd><Select size="s" className="ghost" label="Status" value={bug.status} options={BUG_STATUS.map(s => ({ value: s, label: s }))} onChange={v => v && set({ status: v })} /></dd>
          <dt>Severity</dt>
          <dd><Select size="s" className="ghost" label="Severity" value={bug.severity} options={BUG_SEVERITY.map(s => ({ value: s, label: s }))} onChange={v => v && set({ severity: v })} /></dd>
          <dt>Priority</dt>
          <dd><Select size="s" className="ghost" label="Priority" value={bug.priority} options={PRIORITY.map(s => ({ value: s, label: s }))} onChange={v => v && set({ priority: v })} /></dd>
          <dt>Project</dt>
          <dd><Select size="s" className="ghost" label="Project" value={bug.projectId} allowEmpty="No project" options={(projects ?? []).map(p => ({ value: p.id, label: p.name }))} onChange={v => set({ projectId: v })} /></dd>
        </dl>
        <TextArea className="p-desc" autosize maxRows={8} rows={2} placeholder="What happens, and what should happen?" aria-label="Description"
          value={description} onChange={e => setDescription(e.target.value)} onBlur={() => { if (description !== bug.description) set({ description }) }} />
        <TextArea className="p-desc mono-ish" autosize maxRows={8} rows={2} placeholder={'Steps to reproduce\n1. …'} aria-label="Steps to reproduce"
          value={steps} onChange={e => setSteps(e.target.value)} onBlur={() => { if (steps !== bug.stepsToReproduce) set({ stepsToReproduce: steps }) }} />
        <div><Button small onClick={toTask}>Make a fix task</Button></div>
      </div>
    </div>
  )
}
