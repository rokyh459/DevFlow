import React, { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { CheckSquare, FolderKanban, FolderPlus, Link2, NotebookPen, Plus, StickyNote, X } from 'lucide-react'
import { db, getKV } from '../../database/db'
import { STATUS_KEY, canSyncDeadlines, deadlinesOn, setDeadlinesOn, syncDeadlinesNow, type DeadlineStatus } from '../../core/google/deadlines'
import { googleIds } from '../../core/google/ids'
import { isClosed, isLive, taskKey } from '../../core/model/plan'
import type { GoogleRef, Note, Project, Task } from '../../core/model/schemas'
import { openForm } from '../../app/FormDialog'
import { connectServices, googleAct, touch, useGoogle } from '../../app/google'
import { act, placeHref, projectHref, useProjects } from '../../app/hooks'
import { href, setParam, setParams } from '../../app/router'
import { useUi } from '../../app/state'
import { Button, Checkbox, DateField, Field, IconButton, Input, Menu, Select, Switch, TextArea, WindowForm, windowKind } from '../../ui'
import { projectOptions } from '../../app/options'

/* Pieces shared by the places where DevFlow's own work meets Google's. */

/** The id of DevFlow's calendar in Google, once it was made. */
export const useDeadlineCalendarId = () => {
  const google = useGoogle()
  return useLiveQuery(async () => (await googleIds()).calendar ?? null, [google?.email])
}

/** "Also in Google Calendar": due dates in a calendar of DevFlow's own. Asks Google once for that permission. */
/** Whether due dates and the roadmap go to the DevFlow calendar in Google, and how to turn that on and off. */
export function useDeadlines() {
  const google = useGoogle()
  const [on, setOn] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const status = useLiveQuery(async () => (await db.kv.get(STATUS_KEY))?.value as DeadlineStatus | undefined, [])
  useEffect(() => { void deadlinesOn().then(setOn) }, [google?.scopes?.join()])
  const toggle = async (next: boolean) => {
    setBusy(true)
    try {
      if (next && !(await canSyncDeadlines()) && !(await connectServices(['calendar'], { deadlines: true }))) return
      const r = await setDeadlinesOn(next)
      setOn(next)
      touch('calendar')
      const status = await getKV<DeadlineStatus | null>(STATUS_KEY, null)
      if (next && (!r?.ok || !status?.ok)) useUi.getState().toast({ text: `Dates couldn’t go to Google Calendar: ${r?.error ?? status?.error ?? 'unknown problem'}`, tone: 'error' })
      else useUi.getState().toast({ text: next ? 'Due dates and milestones are in the DevFlow calendar in Google now' : 'Dates stay in DevFlow. The DevFlow calendar stays in Google until you delete it there.' })
    } catch (e) { useUi.getState().toast({ text: (e as Error).message, tone: 'error' }) } finally { setBusy(false) }
  }
  const again = async () => { setBusy(true); const r = await syncDeadlinesNow(); touch('calendar'); setBusy(false); if (!r.ok) useUi.getState().toast({ text: r.error ?? 'It didn’t work', tone: 'error' }) }
  return { connected: !!google?.services.includes('calendar'), on, busy, status, toggle, again }
}

/** Due dates in Google Calendar: a tick box (the Calendar page) or a switch with its state under the row (Settings). */
export function DeadlineSwitch({ label = 'Also in Google Calendar', part }: { label?: string; part?: 'switch' | 'status' }) {
  const { connected, on, busy, status, toggle, again } = useDeadlines()
  if (!connected || on === null) return null
  const line = on && status && <p className="g-deadline-status" data-error={!status.ok || undefined}>
    {status.ok ? `${status.count ?? 0} ${status.count === 1 ? 'date' : 'dates'} in Google, synced ${ago(status.at)}.` : status.error}
    <button type="button" className="link-btn" disabled={busy} onClick={() => void again()}>{busy ? 'Syncing…' : status.ok ? 'Sync now' : 'Try again'}</button></p>
  if (part === 'switch') return <Switch checked={on} disabled={busy} onChange={v => void toggle(v)} label={label} />
  if (part === 'status') return line || null
  return (
    <div className="g-deadline-switch">
      <Checkbox checked={on} disabled={busy} onChange={v => void toggle(v)} label={label} />
      {line}
    </div>
  )
}
const ago = (iso: string) => { const m = Math.round((Date.now() - Date.parse(iso)) / 60_000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(iso).toLocaleDateString() }

/** Tasks worth planning time for: the ones being worked on, then what is ready, soonest due first. */
export function usePlannable(limit = 12) {
  return useLiveQuery(async () => {
    const projects = new Map((await db.projects.toArray()).filter(p => isLive(p) && p.status === 'Active').map(p => [p.id, p]))
    const tasks = (await db.tasks.toArray()).filter(t => isLive(t) && !isClosed(t) && t.projectId && projects.has(t.projectId) && t.status !== 'Backlog')
    const rank = (t: Task) => [t.status === 'In Progress' || t.status === 'In Review' ? 0 : 1, t.dueDate ?? '9999', ['Urgent', 'High', 'Medium', 'Low', 'None'].indexOf(t.priority)] as const
    return tasks.sort((a, b) => { const x = rank(a), y = rank(b); return x[0] - y[0] || x[1].localeCompare(y[1]) || x[2] - y[2] }).slice(0, limit)
      .map(t => ({ task: t, project: projects.get(t.projectId!)!, key: taskKey(t, projects.get(t.projectId!)) }))
  }, [limit])
}

/** Pick a project in a small window. `none` adds a choice for no project. */
export function pickProject(opts: { title: string; description?: string; submit: string; none?: string; current?: string | null; exclude?: string[]; onPick: (projectId: string | null) => Promise<unknown> }) {
  void db.projects.toArray().then(all => {
    const projects = all.filter(p => isLive(p) && p.status !== 'Done' && !opts.exclude?.includes(p.id)).sort((a, b) => a.order - b.order)
    if (!projects.length && !opts.none) return useUi.getState().toast({ text: opts.exclude?.length ? 'It is in every project already.' : 'Make a project first.' })
    openForm({
      title: opts.title, description: opts.description, submitLabel: opts.submit,
      fields: [{ key: 'project', label: 'Project', type: 'select', required: !opts.none, initial: (opts.current && projects.some(p => p.id === opts.current) ? opts.current : null) ?? (projects.some(p => p.id === lastProject()) ? lastProject()! : projects[0]?.id ?? ''), options: [...projectOptions(projects), ...(opts.none ? [{ value: '', label: opts.none }] : [])] }],
      // The reason it failed is in a message of its own; the window stays, to try again.
      onSubmit: async ({ project }) => { rememberProject(project || null); if (!(await opts.onPick(project || null))) return 'That didn’t work. Try again, or cancel.' },
    })
  })
}

/** The project picked last for something from Google: the next one most likely goes there too. */
const LAST = 'devflow-google-project'
export const lastProject = () => localStorage.getItem(LAST)
export const rememberProject = (id: string | null) => (id ? localStorage.setItem(LAST, id) : localStorage.removeItem(LAST))

interface TaskStart { from: GoogleRef; title: string; description: string; projectId?: string | null }
/** A new task from something in Google (an email, an event), in a window: it links back to it. */
const makeTaskWindow = windowKind('make-task', (start: TaskStart) => ({ content: close => <MakeTask {...start} onClose={close} />, id: `make-task:${start.from.id}`, icon: <CheckSquare size={16} /> }))
export const makeTask = (start: TaskStart) => { makeTaskWindow(start) }

function MakeTask({ from, title, description, projectId = null, onClose }: TaskStart & { onClose: () => void }) {
  const projects = useProjects()?.filter(p => p.status !== 'Done')
  const [v, setV] = useState({ title, description, projectId: projectId ?? lastProject(), due: null as string | null })
  // A project gone since it was remembered falls back to Unsorted.
  const shown = v.projectId && projects && !projects.some(p => p.id === v.projectId) ? null : v.projectId
  const [busy, setBusy] = useState(false)
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    const t = await act<Task>('task.create', { title: v.title.trim() || title, description: v.description, projectId: shown, dueDate: v.due, google: [from] }, { quiet: true })
    setBusy(false)
    if (!t) return
    rememberProject(shown)
    onClose()
    useUi.getState().toast({ text: `Made the task “${t.title}” in ${projects?.find(p => p.id === shown)?.name ?? 'Unsorted'}` })
    setParam('task', t.id)
  }
  return (
    <WindowForm name={v.title} title="Make a task" description={`It links back to this ${from.kind === 'mail' ? 'conversation' : from.kind === 'event' ? 'event' : 'file'}.`} onSubmit={save}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" icon={<CheckSquare size={14} />} loading={busy}>Make task</Button></>}>
      <div className="form-grid">
        <Field label="Title" required><Input value={v.title} onChange={e => setV({ ...v, title: e.target.value })} data-autofocus /></Field>
        <Field label="Project" className="half"><Select value={shown} allowEmpty="Unsorted" placeholder="Unsorted" label="Project" options={projectOptions(projects ?? [])} onChange={projectId => setV({ ...v, projectId })} /></Field>
        <Field label="Due" className="half"><DateField label="Due date" value={v.due} onChange={due => setV({ ...v, due })} /></Field>
        <Field label="Description"><TextArea rows={5} autosize maxRows={12} value={v.description} onChange={e => setV({ ...v, description: e.target.value })} /></Field>
      </div>
    </WindowForm>
  )
}

/** The tasks that point at a Google item, newest first. */
export function useTasksFor(kind: GoogleRef['kind'], id: string | null | undefined) {
  return useLiveQuery(async () => {
    if (!id) return []
    const projects = new Map((await db.projects.toArray()).map(p => [p.id, p]))
    return (await db.tasks.toArray()).filter(t => isLive(t) && t.google?.some(r => r.kind === kind && r.id === id))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(t => ({ task: t, project: t.projectId ? projects.get(t.projectId) : undefined }))
  }, [kind, id]) ?? []
}

/** Tie something in Google to a task that already exists. */
export function pickTask(ref: GoogleRef) {
  void Promise.all([db.tasks.toArray(), db.projects.toArray()]).then(([all, projects]) => {
    const byId = new Map(projects.filter(isLive).map(p => [p.id, p]))
    const open = all.filter(t => isLive(t) && !isClosed(t) && (!t.projectId || byId.has(t.projectId)) && !t.google?.some(r => r.kind === ref.kind && r.id === ref.id))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    if (!open.length) return useUi.getState().toast({ text: 'There is no open task to add it to.' })
    openForm({
      title: 'Add to a task', description: `The task links to this ${ref.kind === 'mail' ? 'conversation' : ref.kind === 'event' ? 'event' : 'file'}, and it shows the task.`, submitLabel: 'Add to task',
      fields: [{ key: 'task', label: 'Task', type: 'select', required: true, initial: open[0].id, options: open.map(t => {
        const p = t.projectId ? byId.get(t.projectId) : undefined
        return { value: t.id, label: t.title, description: p ? `${taskKey(t, p)} · ${p.name}` : 'Unsorted' }
      }) }],
      onSubmit: async ({ task }) => { if (!(await act('task.google.link', { id: task, ref }))) return 'That didn’t work. Try again, or cancel.' },
    })
  })
}

/** The tasks tied to a Google item, as small links. */
export function LinkedTasks({ kind, id, className = 'g-linked-tasks' }: { kind: GoogleRef['kind']; id: string; className?: string }) {
  const tasks = useTasksFor(kind, id)
  if (!tasks.length) return null
  return <div className={className}>{tasks.map(({ task, project }) => (
    <a key={task.id} className="g-task-pill" href={href(placeHref(task.projectId, 'tasks'), { task: task.id })}><CheckSquare size={12} />{project && <span className="key">{taskKey(task, project)}</span>}<span className="g-name">{task.title}</span></a>
  ))}</div>
}

/** "Task": a new one from this, or an existing one it belongs to. */
export function TaskMenu({ from, onNew, icon = false }: { from: GoogleRef; onNew: () => void; icon?: boolean }) {
  return (
    <Menu label="Task" placement="bottom-end" onPick={v => (v === 'new' ? onNew() : pickTask(from))}
      items={[{ value: 'new', label: 'Make a task', icon: <Plus size={14} /> }, { value: 'add', label: 'Add to a task…', icon: <Link2 size={14} /> }]}
      trigger={p => (icon ? <IconButton small label="Task" {...p}><CheckSquare size={15} /></IconButton> : <Button size="s" icon={<CheckSquare size={13} />} {...p}>Task</Button>)} />
  )
}

/** "Take notes": a note in the project picked (the item's first project to start with), linked to the conversation or event, opened to write in. */
export async function takeNotesOn(from: GoogleRef, notesFor: () => { title: string; body: string }, current?: string | null) {
  const first = current ?? (await db.projects.toArray()).find(p => isLive(p) && p.google?.some(g => g.kind === from.kind && g.id === from.id))?.id
  pickProject({
    title: 'Take notes', description: `A note in the project you pick, linked to this ${from.kind === 'mail' ? 'conversation' : 'event'}.`, submit: 'Start notes', none: 'Unsorted', current: first ?? lastProject() ?? undefined,
    onPick: async projectId => {
      const n = await act<Note>('note.create', { projectId, ...notesFor(), google: [from] }, { quiet: true })
      const name = projectId ? (await db.projects.get(projectId))?.name : null
      if (n) { useUi.getState().toast({ text: `Started notes in ${name ?? 'Unsorted'}` }); setParams({ note: n.id, event: null, cal: null }) }
      return !!n
    },
  })
}

/** Put a conversation or an event in a project, or take it out. Mail also gets (or loses) the project's Gmail label. */
export const putInProject = (from: GoogleRef, projectId: string, remove = false) => (from.kind === 'mail'
  ? googleAct('gmail.project', { threadIds: [from.id], projectId, remove })
  : act(remove ? 'project.google.unlink' : 'project.google.link', { id: projectId, ref: remove ? { kind: from.kind, id: from.id } : from }))

/** "Add to project", from anywhere an email or an event is shown: the projects it is in already aren't offered. */
export async function addToProjectOf(from: GoogleRef) {
  const there = (await db.projects.toArray()).filter(p => isLive(p) && p.google?.some(g => g.kind === from.kind && g.id === from.id)).map(p => p.id)
  pickProject({
    title: 'Add to a project', submit: 'Add to project', exclude: there,
    description: from.kind === 'mail' ? 'It shows on the project’s Google tab, and gets the Gmail label “DevFlow/<project>”. It can be in several projects.' : 'It shows on the project’s Google tab. It can be in several projects; only you see this.',
    onPick: projectId => (projectId ? putInProject(from, projectId) : Promise.resolve(false)),
  })
}

/** Where each Drive file already is in DevFlow, by its Drive id: the docs that are that file. `project` is null for Unsorted. */
export interface FilePlace { docId: string; project: { id: string; name: string } | null }
export function useFilePlaces() {
  return useLiveQuery(async () => {
    const projects = new Map((await db.projects.toArray()).filter(isLive).map(p => [p.id, p]))
    const out = new Map<string, FilePlace[]>()
    for (const d of await db.docs.toArray()) {
      const p = d.projectId ? projects.get(d.projectId) : null
      if (!isLive(d) || !d.file?.driveId || p === undefined) continue
      out.set(d.file.driveId, [...(out.get(d.file.driveId) ?? []), { docId: d.id, project: p && { id: p.id, name: p.name } }])
    }
    return out
  }, []) ?? NO_PLACES
}
const NO_PLACES: ReadonlyMap<string, FilePlace[]> = new Map()

/** Which projects each conversation or event is in, by its id. */
export function useInProjects(kind: GoogleRef['kind']) {
  return useLiveQuery(async () => {
    const out = new Map<string, Project[]>()
    for (const p of (await db.projects.toArray()).filter(isLive)) for (const g of p.google ?? []) if (g.kind === kind) out.set(g.id, [...(out.get(g.id) ?? []), p])
    return out
  }, [kind]) ?? new Map<string, Project[]>()
}

/** Everything in DevFlow tied to a Google item: the projects it is in, and the tasks and notes made from it. */
export function useLinked(kind: GoogleRef['kind'], id: string) {
  return useLiveQuery(async () => {
    const has = (r: { google?: GoogleRef[] }) => !!r.google?.some(g => g.kind === kind && g.id === id)
    const all = (await db.projects.toArray()).filter(isLive)
    const byId = new Map(all.map(p => [p.id, p]))
    const tasks = (await db.tasks.toArray()).filter(t => isLive(t) && has(t)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    const notes = (await db.notes.toArray()).filter(n => isLive(n) && has(n)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    return { projects: all.filter(has), tasks, notes, byId }
  }, [kind, id])
}

/**
 * The DevFlow side of an event or a conversation: put it in projects (as many as it belongs to), take notes on it,
 * make a task of it or add it to one, and see all of those, each with its project.
 */
export function InDevflow({ from, notes: notesFor, task: taskFor }: { from: GoogleRef; notes: () => { title: string; body: string }; task: () => { title: string; description: string } }) {
  const linked = useLinked(from.kind, from.id)
  const inProjects = linked?.projects ?? []
  const first = inProjects[0]?.id
  const put = (projectId: string, remove = false) => putInProject(from, projectId, remove)
  const addToProject = () => void addToProjectOf(from)
  const takeNotes = () => void takeNotesOn(from, notesFor, first)
  const where = (projectId: string | null) => (projectId ? linked?.byId.get(projectId)?.name ?? 'A project' : 'Unsorted')
  const nothing = linked && !inProjects.length && !linked.tasks.length && !linked.notes.length
  return (
    <section className="g-devflow" aria-label="In DevFlow">
      <div className="g-devflow-actions">
        <Button size="s" icon={<FolderPlus size={13} />} onClick={addToProject}>Add to project</Button>
        <Button size="s" icon={<NotebookPen size={13} />} onClick={takeNotes}>Take notes</Button>
        <TaskMenu from={from} onNew={() => makeTask({ from, projectId: first, ...taskFor() })} />
      </div>
      {!nothing && linked && (
        <ul className="g-devflow-list">
          {inProjects.map(p => (
            <li key={p.id}>
              <FolderKanban size={14} aria-hidden="true" />
              <a className="g-name" href={href(projectHref(p))}>{p.name}</a>
              <span className="faint">Project</span>
              <IconButton small label={`Take it out of ${p.name}`} onClick={() => void put(p.id, true)}><X size={13} /></IconButton>
            </li>
          ))}
          {linked.tasks.map(t => {
            const p = t.projectId ? linked.byId.get(t.projectId) : undefined
            return (
              <li key={t.id}>
                <CheckSquare size={14} aria-hidden="true" />
                <a className="g-name" href={href(placeHref(t.projectId, 'tasks'), { task: t.id })}>{p && <span className="key">{taskKey(t, p)} </span>}{t.title}</a>
                <span className="faint g-name">{where(t.projectId)}{isClosed(t) ? ' · finished' : ''}</span>
                <IconButton small label={`Unlink ${t.title}`} onClick={() => void act('task.google.unlink', { id: t.id, ref: { kind: from.kind, id: from.id } })}><X size={13} /></IconButton>
              </li>
            )
          })}
          {linked.notes.map(n => (
            <li key={n.id}>
              <StickyNote size={14} aria-hidden="true" />
              <a className="g-name" href={href(placeHref(n.projectId, 'notes'), { note: n.id })}>{n.title || n.body.split('\n')[0] || 'Note'}</a>
              <span className="faint g-name">{where(n.projectId)}</span>
              <IconButton small label={`Unlink ${n.title || 'the note'}`} onClick={() => void act('note.google.unlink', { id: n.id, ref: { kind: from.kind, id: from.id } })}><X size={13} /></IconButton>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
