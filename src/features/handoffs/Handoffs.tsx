import React, { useMemo } from 'react'
import { Bot, Check, Copy, Download, FolderKanban, Maximize2, MoreHorizontal, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { currentHandoffs, handoffBody, handoffPrompt, readHandoff, type HandoffParts } from '../../core/model/handoff'
import { activeClaim, isClosed, taskKey } from '../../core/model/plan'
import type { Note, Project, Task } from '../../core/model/schemas'
import { db } from '../../database/db'
import { openForm } from '../../app/FormDialog'
import { downloadRecords } from '../../app/downloads'
import { pickedFormat, recordDownload, recordFormats } from '../../app/formats'
import { ago, personOf, plural, useAuth } from '../../app/format'
import { act, actMany, useRecords, useTasks } from '../../app/hooks'
import { setParam, setParams } from '../../app/router'
import { Button, DataTable, EmptyState, Ghost, IconButton, Menu, Pill, pageViewKey, type TableColumn, type TableFilter } from '../../ui'
import { Markdown } from '../../ui/Markdown'
import { previewOf } from '../notes/NoteItem'
import { StatusLabel } from '../statuses/status'
import { copyText, HandoffBrief } from './HandoffBrief'
import './handoffs.css'

/** What the next session needs to go on, written by hand. */
export async function writeHandoff(project: Project) {
  const tasks = await db.tasks.where('projectId').equals(project.id).toArray()
  openForm({
    title: 'Write a handoff', description: 'For whoever continues, with none of your context: an agent, or you next week.', submitLabel: 'Hand off',
    fields: [
      { key: 'about', label: 'About', type: 'select', required: true, initial: 'project', options: [{ value: 'project', label: 'The whole project' },
        ...tasks.filter(t => !t.deletedAt && t.projectId === project.id && !isClosed(t)).sort((a, b) => Number(b.status === 'In Progress') - Number(a.status === 'In Progress') || a.order - b.order).map(t => ({ value: t.id, label: `${taskKey(t, project)} ${t.title}` }))] },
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
}

/** Where to pick up: what the last session on each unfinished task, and on the project, left for the next one. */
export function Handoffs({ project }: { project: Project }) {
  const me = useAuth()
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
    { id: 'by', header: 'By', width: '7rem', sortValue: h => personOf(h.note.createdBy, me?.login), cell: h => personOf(h.note.createdBy, me?.login) },
    { id: 'written', header: 'Written', width: '7rem', align: 'end', sortValue: h => new Date(h.note.createdAt), cell: h => <span className="muted">{ago(h.note.createdAt)}</span> },
  ], [project, me?.login])
  const filters = useMemo<TableFilter<Handoff>[]>(() => [
    { id: 'state', label: 'State', options: [{ value: 'waiting', label: 'Waiting' }, { value: 'past', label: 'Earlier' }], value: h => (h.waiting ? 'waiting' : 'past') },
    { id: 'about', label: 'About', options: [{ value: 'project', label: 'The whole project' }, { value: 'task', label: 'A task' }], value: h => (h.note.taskId ? 'task' : 'project') },
    { id: 'by', label: 'By', options: [...new Set((list ?? []).map(h => personOf(h.note.createdBy, me?.login)))].sort().map(v => ({ value: v, label: v })), value: h => personOf(h.note.createdBy, me?.login) },
    { kind: 'date-range', id: 'written', label: 'Written', value: h => new Date(h.note.createdAt) },
  ], [list, me?.login])
  if (!list || !tasks) return <Ghost><Handoffs project={project} /></Ghost>

  const write = () => void writeHandoff(project)
  const button = <Button small icon={<Plus size={14} />} onClick={write}>Write a handoff</Button>

  if (!list.length) {
    return <Ghost on={false}><EmptyState art="notes" title="Nothing handed off yet" actions={<Button variant="primary" icon={<Plus size={14} />} onClick={write}>Write a handoff</Button>}>
      When an agent stops before a task is finished, it leaves what is done and what comes next. It shows up here, and the next one picks up from it.</EmptyState></Ghost>
  }
  return (
    <Ghost on={false}><DataTable label="Handoffs" noun={['handoff', 'handoffs']} data={list} columns={columns} filters={filters} getRowId={h => h.note.id} searchPlaceholder="Find a handoff…" persistKey={pageViewKey('handoffs', project.id)}
      bulkActions={rows => [{ id: 'download', label: 'Download', icon: <Download size={15} />, formats: recordFormats({ type: 'note', items: rows.map(h => h.note) }), run: async (some, clear, as) => { if (await downloadRecords({ type: 'note', items: some.map(h => h.note) }, as)) clear() } },
        { id: 'trash', label: 'Move to Trash', icon: <Trash2 size={15} />, danger: true, run: async (some, clear) => { if (await actMany('note.delete', some.map(h => ({ id: h.note.id })), n => `Moved ${plural(n, 'handoff')} to Trash`)) clear() } }]} defaultView="cards" defaultState={{ filters: { state: ['waiting'] } }} actions={button} onRowOpen={h => setParam('note', h.note.id)}
      empty={{ art: 'clear' }} cardsClassName="handoff-list" renderCard={(h, tick) => <HandoffCard item={h} project={project} tick={tick} />}
      rowActions={h => <HandoffMenu item={h} />} /></Ghost>
  )
}

/** One handoff as the list knows it. `why`: whether it waits, or why not any more. */
interface Handoff { note: Note; task: Task | null; waiting: boolean; why: string; about: string; next: string }
const whyPast = (note: Note, task: Task | null) => (note.doneAt ? `Done ${ago(note.doneAt)}` : task && isClosed(task) ? (task.status === 'Done' ? 'Task finished' : 'Task cancelled') : note.taskId && !task ? 'Task is gone' : 'Replaced by a newer one')

const menuFor = (note: Note) => (v: string) => {
  if (v === 'open') setParam('note', note.id)
  else if (v === 'edit') setParams({ note: note.id, noteEdit: '1' })
  else if (v === 'done' || v === 'reopen') act('handoff.done', { id: note.id, done: v === 'done' })
  else if (pickedFormat(v) !== null) void downloadRecords({ type: 'note', items: [note] }, pickedFormat(v)!)
  else act('note.delete', { id: note.id })
}

function HandoffMenu({ item: { note, waiting } }: { item: Handoff }) {
  return <Menu label="Handoff actions" placement="bottom-end" onPick={menuFor(note)} items={[
    { value: 'open', label: 'Open', icon: <Maximize2 size={14} /> }, { value: 'edit', label: 'Edit', icon: <Pencil size={14} /> },
    ...(waiting ? [{ value: 'done', label: 'Mark as done', icon: <Check size={14} /> }] : note.doneAt ? [{ value: 'reopen', label: 'Open it again', icon: <RotateCcw size={14} /> }] : []),
    recordDownload({ type: 'note', items: [note] }),
    'divider', { value: 'trash', label: 'Move to Trash', icon: <Trash2 size={14} />, danger: true },
  ]} trigger={p => <IconButton small label="Handoff actions" {...p}><MoreHorizontal size={16} /></IconButton>} />
}

/**
 * One handoff to pick up, as a card in the grid; a click opens it whole. The next step is its headline: that is what
 * the reader came for, and what tells two apart. What it is about stays quiet above, what to do with it sits at the foot.
 */
function HandoffCard({ item, project, tick }: { item: Handoff; project: Project; tick?: React.ReactNode }) {
  const me = useAuth()
  const { note, task, waiting, why, about } = item
  const parts = useMemo(() => readHandoff(note.body), [note.body])
  const claim = task && activeClaim(task)
  const state = !waiting ? <Pill outline>{why}</Pill> : claim ? <Pill tone="accent"><Bot size={13} aria-hidden="true" />{claim.agent} is on it</Pill> : task?.status === 'In Review' && <Pill outline><StatusLabel record={task} /></Pill>
  return (
    <article className="item-card handoff" data-past={!waiting || undefined}>
      <button type="button" className="row-open" aria-label={`Open the handoff about ${about}`} onClick={() => setParam('note', note.id)} />
      <header className="handoff-head">
        {tick}
        <div className="handoff-meta">
          {task ? <button type="button" className="handoff-about" title={task.title} onClick={() => setParam('task', task.id)}><span className="key">{taskKey(task, project)}</span><span>{task.title}</span></button>
            : <span className="handoff-about"><FolderKanban size={14} aria-hidden="true" /><span>The whole project</span></span>}
          <span>{personOf(note.createdBy, me?.login)}, <time dateTime={note.createdAt} title={new Date(note.createdAt).toLocaleString()}>{ago(note.createdAt)}</time></span>
        </div>
        <HandoffMenu item={item} />
      </header>
      {state && <div className="handoff-state">{state}</div>}
      {parts.next ? <HandoffBrief parts={parts} /> : <Markdown source={note.body} />}
      <footer className="handoff-actions">
        <Button small icon={<Copy size={13} />} onClick={() => copyText(handoffPrompt(note, project, task), 'Copied. Paste it into your agent.')}>Copy for an agent</Button>
        {waiting ? <Button small variant="ghost" icon={<Check size={14} />} onClick={() => act('handoff.done', { id: note.id })}>Mark as done</Button>
          : note.doneAt && <Button small variant="ghost" icon={<RotateCcw size={14} />} onClick={() => act('handoff.done', { id: note.id, done: false })}>Open it again</Button>}
      </footer>
    </article>
  )
}
