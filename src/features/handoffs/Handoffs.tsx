import React, { useMemo } from 'react'
import { Bot, Check, Copy, FolderKanban, GitBranch, Maximize2, MoreHorizontal, Pencil, Plus, RotateCcw, Trash2, TriangleAlert } from 'lucide-react'
import { currentHandoffs, handoffBody, handoffPrompt, readHandoff, type HandoffParts } from '../../core/model/handoff'
import { activeClaim, isClosed, taskKey } from '../../core/model/plan'
import type { Note, Project, Task } from '../../core/model/schemas'
import { openForm } from '../../app/FormDialog'
import { ago } from '../../app/format'
import { act, useRecords, useTasks } from '../../app/hooks'
import { setParam, setParams } from '../../app/router'
import { useUi } from '../../app/state'
import { Button, DataTable, EmptyState, IconButton, Menu, Pill, Skeleton, type TableColumn, type TableFilter } from '../../ui'
import { Markdown } from '../../ui/Markdown'
import { previewOf } from '../notes/NoteItem'
import { StatusLabel } from '../statuses/status'
import './handoffs.css'

const copy = (text: string, said: string) => navigator.clipboard.writeText(text).then(() => useUi.getState().toast({ text: said }), () => useUi.getState().toast({ text: 'Can’t copy here', tone: 'error' }))

/** Where to pick up: what the last session on each unfinished task, and on the project, left for the next one. */
export function Handoffs({ project }: { project: Project }) {
  const notes = useRecords('note', n => n.projectId === project.id && n.kind === 'handoff', [project.id])
  const tasks = useTasks()
  const list = useMemo(() => {
    if (!notes || !tasks) return null
    const taskOf = (n: Note) => (n.taskId ? tasks.byId.get(n.taskId) ?? null : null)
    // What somebody already works on, or has in review, isn't waiting for anyone: after the ones that are.
    const taken = (n: Note) => { const t = taskOf(n); return !!t && (!!activeClaim(t) || t.status === 'In Review') }
    const current = currentHandoffs(notes, tasks.byId).sort((a, b) => Number(taken(a)) - Number(taken(b)))
    const ids = new Set(current.map(n => n.id))
    const past = notes.filter(n => !ids.has(n.id)).sort((a, b) => b.id.localeCompare(a.id))
    const item = (note: Note, waiting: boolean): Handoff => { const task = taskOf(note); return { note, task, waiting, why: waiting ? 'Waiting' : whyPast(note, task), about: task ? task.title : 'The whole project', next: previewOf(note).text } }
    return [...current.map(n => item(n, true)), ...past.map(n => item(n, false))]
  }, [notes, tasks])
  const columns = useMemo<TableColumn<Handoff>[]>(() => [
    { id: 'next', header: 'Next', hideable: false, sortValue: h => h.next, searchValue: h => h.note.body, cell: h => <button type="button" className="cell-open" onClick={() => setParam('note', h.note.id)}><span className="clamp-2">{h.next}</span></button> },
    { id: 'about', header: 'About', width: '11rem', sortValue: h => h.about, searchValue: h => `${h.about} ${h.task ? taskKey(h.task, project) : ''}`, cell: h => (h.task ? <button type="button" className="handoff-about" onClick={() => setParam('task', h.task!.id)}><span className="key">{taskKey(h.task, project)}</span><span>{h.task.title}</span></button> : h.about) },
    { id: 'state', header: 'State', width: '7.5rem', sortValue: h => h.why, searchValue: () => '', cell: h => <span className={h.waiting ? undefined : 'muted'}>{h.why}</span> },
    { id: 'by', header: 'By', width: '7rem', sortValue: h => h.note.createdBy ?? 'You', cell: h => h.note.createdBy ?? 'You' },
    { id: 'written', header: 'Written', width: '7rem', align: 'end', sortValue: h => new Date(h.note.createdAt), cell: h => <span className="muted">{ago(h.note.createdAt)}</span> },
  ], [project])
  const filters = useMemo<TableFilter<Handoff>[]>(() => [
    { id: 'state', label: 'State', options: [{ value: 'waiting', label: 'Waiting' }, { value: 'past', label: 'Earlier' }], value: h => (h.waiting ? 'waiting' : 'past') },
    { id: 'about', label: 'About', options: [{ value: 'project', label: 'The whole project' }, { value: 'task', label: 'A task' }], value: h => (h.note.taskId ? 'task' : 'project') },
    { id: 'by', label: 'By', options: [...new Set((list ?? []).map(h => h.note.createdBy ?? 'You'))].sort().map(v => ({ value: v, label: v })), value: h => h.note.createdBy ?? 'You' },
    { kind: 'date-range', id: 'written', label: 'Written', value: h => new Date(h.note.createdAt) },
  ], [list])
  if (!list || !tasks) return <Skeleton />

  const write = () => openForm({
    title: 'Write a handoff', description: 'For whoever continues, with none of your context: an agent, or you next week.', submitLabel: 'Hand off',
    fields: [
      { key: 'about', label: 'About', type: 'select', required: true, initial: 'project', options: [{ value: 'project', label: 'The whole project' },
        ...tasks.list.filter(t => t.projectId === project.id && !isClosed(t)).sort((a, b) => Number(b.status === 'In Progress') - Number(a.status === 'In Progress') || a.order - b.order).map(t => ({ value: t.id, label: `${taskKey(t, project)} ${t.title}` }))] },
      { key: 'next', label: 'Next', type: 'textarea', required: true, placeholder: 'The very next thing to do, concrete enough to start at once' },
      { key: 'done', label: 'Already done', type: 'textarea', required: true, placeholder: 'What works now, and where' },
      { key: 'watchOut', label: 'Watch out', type: 'textarea', placeholder: 'What failed and why, what isn’t sure yet' },
      { key: 'branch', label: 'Branch', placeholder: 'Where the work is' },
    ],
    onSubmit: async ({ about, done, next, watchOut, branch }) => {
      const parts: HandoffParts = { done, next, ...(watchOut ? { watchOut } : {}), ...(branch ? { branch } : {}) }
      const ok = about === 'project' ? await act('note.create', { projectId: project.id, kind: 'handoff', title: 'Handoff', body: handoffBody(parts) }, { quiet: true }) : await act('task.handoff', { id: about, ...parts })
      if (!ok) return 'It wasn’t saved.'
    },
  })
  const button = <Button small icon={<Plus size={14} />} onClick={write}>Write a handoff</Button>

  if (!list.length) {
    return <EmptyState art="notes" title="Nothing handed off yet" actions={<Button variant="primary" icon={<Plus size={14} />} onClick={write}>Write a handoff</Button>}>
      When an agent stops before a task is finished, it leaves what is done and what comes next. It shows up here, and the next one picks up from it.</EmptyState>
  }
  return (
    <DataTable label="Handoffs" noun={['handoff', 'handoffs']} data={list} columns={columns} filters={filters} getRowId={h => h.note.id} searchPlaceholder="Find a handoff…" persistKey="handoffs"
      selectable={false} defaultView="cards" defaultState={{ filters: { state: ['waiting'] } }} actions={button} onRowOpen={h => setParam('note', h.note.id)}
      empty={{ art: 'clear' }} cardsClassName="handoff-list" renderCard={h => <HandoffCard item={h} project={project} />}
      rowActions={h => <HandoffMenu item={h} />} />
  )
}

/** One handoff as the list knows it. `why`: whether it waits, or why not any more. */
interface Handoff { note: Note; task: Task | null; waiting: boolean; why: string; about: string; next: string }
const whyPast = (note: Note, task: Task | null) => (note.doneAt ? `Done ${ago(note.doneAt)}` : task && isClosed(task) ? (task.status === 'Done' ? 'Task finished' : 'Task cancelled') : note.taskId && !task ? 'Task is gone' : 'Replaced by a newer one')

const menuFor = (note: Note) => (v: string) => {
  if (v === 'open') setParam('note', note.id)
  else if (v === 'edit') setParams({ note: note.id, noteEdit: '1' })
  else if (v === 'done' || v === 'reopen') act('handoff.done', { id: note.id, done: v === 'done' })
  else act('note.delete', { id: note.id })
}

function HandoffMenu({ item: { note, waiting } }: { item: Handoff }) {
  return <Menu label="Handoff actions" placement="bottom-end" onPick={menuFor(note)} items={[
    { value: 'open', label: 'Open', icon: <Maximize2 size={14} /> }, { value: 'edit', label: 'Edit', icon: <Pencil size={14} /> },
    ...(waiting ? [{ value: 'done', label: 'Mark as done', icon: <Check size={14} /> }] : note.doneAt ? [{ value: 'reopen', label: 'Open it again', icon: <RotateCcw size={14} /> }] : []),
    'divider', { value: 'trash', label: 'Move to Trash', icon: <Trash2 size={14} />, danger: true },
  ]} trigger={p => <IconButton small label="Handoff actions" {...p}><MoreHorizontal size={16} /></IconButton>} />
}

/** One handoff to pick up. The next step is its headline: that is what the reader came for, and what tells two apart. */
function HandoffCard({ item, project }: { item: Handoff; project: Project }) {
  const { note, task, waiting, why } = item
  const { next, done, watchOut, branch } = readHandoff(note.body)
  const claim = task && activeClaim(task)
  return (
    <article className="card handoff" data-past={!waiting || undefined}>
      <header>
        {task ? <button type="button" className="handoff-about" onClick={() => setParam('task', task.id)}><span className="key">{taskKey(task, project)}</span><span>{task.title}</span></button>
          : <span className="handoff-about"><FolderKanban size={14} aria-hidden="true" /><span>The whole project</span></span>}
        {!waiting ? <Pill outline>{why}</Pill> : claim ? <Pill tone="accent"><Bot size={13} aria-hidden="true" />{claim.agent} is on it</Pill> : task?.status === 'In Review' && <Pill outline><StatusLabel record={task} /></Pill>}
        <span className="page-spacer" />
        <span className="handoff-by">{note.createdBy ?? 'You'} · <time dateTime={note.createdAt} title={new Date(note.createdAt).toLocaleString()}>{ago(note.createdAt)}</time></span>
        <HandoffMenu item={item} />
      </header>
      <section className="handoff-next"><h3>Next</h3><Markdown source={next ?? note.body} /></section>
      {(done || watchOut) && <div className="handoff-rest">
        {done && <section><h3><Check size={14} aria-hidden="true" />Already done</h3><Markdown source={done} /></section>}
        {watchOut && <section className="handoff-watch"><h3><TriangleAlert size={14} aria-hidden="true" />Watch out</h3><Markdown source={watchOut} /></section>}
      </div>}
      <footer>
        <Button small variant="primary" icon={<Copy size={13} />} onClick={() => copy(handoffPrompt(note, project, task), 'Copied. Paste it into your agent.')}>Copy prompt for an agent</Button>
        {waiting ? <Button small icon={<Check size={14} />} onClick={() => act('handoff.done', { id: note.id })}>Mark as done</Button>
          : note.doneAt && <Button small icon={<RotateCcw size={14} />} onClick={() => act('handoff.done', { id: note.id, done: false })}>Open it again</Button>}
        {branch && <button type="button" className="handoff-branch" title="Copy branch name" onClick={() => copy(branch, `Copied ${branch}`)}><GitBranch size={13} aria-hidden="true" /><span>{branch}</span></button>}
      </footer>
    </article>
  )
}
