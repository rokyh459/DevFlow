import { isOn } from '@devflow/core/modules/flags'
import React, { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@devflow/core/database/db'
import { base64ToBytes } from '@devflow/core/github/bytes'
import { ArrowRightLeft, Gavel, ListTodo, MoreHorizontal, Check, MapPin, RotateCcw, Pencil, Pin, PinOff, StickyNote, Trash2, TrendingUp, History } from 'lucide-react'
import { NOTE_KIND, type Note, type Project, type Task } from '@devflow/core/model/schemas'
import { readHandoff } from '@devflow/core/model/handoff'
import { tasksIn } from '@devflow/core/notes/tasks'
import { taskKey } from '@devflow/core/model/plan'
import { act, copyLocation } from '../data/hooks'
import { downloadRecords } from '../downloads/downloads'
import { pickedFormat, recordDownload } from '../downloads/formats'
import { ago, useAccount } from '../data/format'
import { setParam, setParams } from '../routing/router'
import { ProjectMark } from '../forms/options'
import { Button, IconButton, Menu, Segmented } from '@devflow/ui'
import { PutInProject } from '../projects/PutInProject'
import { renderMarkdown } from '@devflow/ui/Markdown'
import { DRAG_NOTE, moveItem, moveToFolder, type FolderView } from '../folders/Folders'
import { makeNoteTasks } from './NoteTasks'
import { NoteText } from './NoteText'
import { StoreMark } from '../files/StoreMark'
import { openVersions } from '../workspace/Versions'
import { hasDraft } from '../forms/popupDrafts'

export const KIND = {
  note: { label: 'Note', plural: 'Notes', icon: StickyNote, tone: '' }, decision: { label: 'Decision', plural: 'Decisions', icon: Gavel, tone: 'green' },
  progress: { label: 'Progress', plural: 'Progress', icon: TrendingUp, tone: 'blue' }, handoff: { label: 'Handoff', plural: 'Handoffs', icon: ArrowRightLeft, tone: 'accent' },
} as const

/** What people file under Notes. Handoffs have a tab of their own (modules/handoffs). */
export const NOTE_KINDS = NOTE_KIND.filter(k => k !== 'handoff')

/**
 * Text copied from mail and social posts, made readable in a small space: without the invisible characters used as
 * padding, and with "bold" made of mathematical letters as ordinary ones, which the app's font has.
 */
const tidy = (text: string) => text
  .replace(/[\u{1D400}-\u{1D7FF}]/gu, c => c.normalize('NFKC'))
  .replace(/[\u00AD\u034F\u200B\u2060\uFEFF]/g, '').replace(/[\u2800\u3164]/g, ' ')
  .replace(/\s+/g, ' ').trim()

/** Markdown as plain words, for a preview. Its headings are left out, unless there is nothing else: without their layout they run into the text. */
function plain(source: string) {
  const html = renderMarkdown(source.slice(0, 1200)).replace(/<\/(p|li|h\d|blockquote|pre|tr|td|th)>|<br\s*\/?>/g, ' $&')
  const { body } = new DOMParser().parseFromString(html, 'text/html')
  const all = tidy(body.textContent ?? '')
  body.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach(h => h.remove())
  return tidy(body.textContent ?? '') || all
}

/** A heading and a few words of a note. Without a title, its first line is the heading, when more follows. */
export function previewOf(note: Note): { heading: string | null; text: string } {
  if (note.kind === 'handoff') return { heading: null, text: plain(readHandoff(note.body).next ?? note.body) }
  if (note.title) return { heading: tidy(note.title), text: plain(note.body) }
  const [first, ...rest] = note.body.trim().split('\n')
  return rest.join('').trim() ? { heading: plain(first) || null, text: plain(rest.join('\n')) } : { heading: null, text: plain(first) }
}

/** Whether it has lists to make tasks of. */
const hasTasks = (note: Note) => note.kind !== 'handoff' && tasksIn(note).length > 0

/** What can be done with a note, on its card and in its row. */
export function NoteMenu({ note, project, folders }: { note: Note; /** With these, it can be put in another folder. */ project?: Project; folders?: FolderView }) {
  const tasks = useMemo(() => isOn('tasks') && hasTasks(note), [note])
  const pick = (v: string) => {
    if (v === 'folder' && project && folders) moveToFolder({ type: 'note', id: note.id, title: previewOf(note).heading ?? 'this note', folderId: folders.placeOf(note) }, project, folders.all)
    else if (v === 'tasks') makeNoteTasks({ id: note.id })
    else if (v === 'edit') setParams({ note: note.id, noteEdit: '1' })
    else if (v === 'pin') act('note.update', { id: note.id, pinned: !note.pinned }, { quiet: true })
    else if (v === 'done' || v === 'reopen') act('handoff.done', { id: note.id, done: v === 'done' })
    else if (v === 'locate') copyLocation('note', note.id)
    else if (v === 'history') openVersions('note', note)
    else if (pickedFormat(v) !== null) void downloadRecords({ type: 'note', items: [note] }, pickedFormat(v)!)
    else if (v === 'trash') act('note.delete', { id: note.id })
    else act('note.update', { id: note.id, kind: v }, { quiet: true })
  }
  return (
    <Menu label="Note actions" placement="bottom-end" onPick={pick} items={[
      { value: 'edit', label: 'Edit', icon: <Pencil size={14} /> },
      ...(tasks ? [{ value: 'tasks', label: 'Make tasks…', icon: <ListTodo size={14} /> }] : []),
      { value: 'locate', label: 'Copy location for AI', icon: <MapPin size={14} /> },
      recordDownload({ type: 'note', items: [note] }),
      ...(note.kind !== 'handoff' ? [{ value: 'history', label: 'Earlier versions', icon: <History size={14} /> }] : []),
      ...(project && folders?.all.length && note.kind !== 'handoff' ? [moveItem] : []),
      ...(note.kind === 'handoff' ? [{ value: note.doneAt ? 'reopen' : 'done', label: note.doneAt ? 'Open it again' : 'Mark as done', icon: note.doneAt ? <RotateCcw size={14} /> : <Check size={14} /> }] : [
        { value: 'pin', label: note.pinned ? 'Unpin' : note.projectId ? 'Pin to the project' : 'Pin to the top', icon: note.pinned ? <PinOff size={14} /> : <Pin size={14} /> },
        'divider' as const, { heading: 'Kind' }, ...NOTE_KINDS.map(k => ({ value: k as string, label: KIND[k].label, icon: React.createElement(KIND[k].icon, { size: 14 }), checked: k === note.kind }))]),
      'divider',
      { value: 'trash', label: 'Move to Trash', icon: <Trash2 size={14} />, danger: true },
    ]} trigger={p => <IconButton small className="note-more" label="Note actions" {...p}><MoreHorizontal size={15} /></IconButton>} />
  )
}

/** The first picture in a note, small, under its text. */
function NoteThumb({ body }: { body: string }) {
  const id = /!\[[^\]\n]*\]\(\s*<?file:([\w-]+)/.exec(body)?.[1]
  const found = useLiveQuery(async () => {
    if (!id) return null
    const [doc, row] = await Promise.all([db.docs.get(id), db.files.get(id)])
    return doc?.file && row && !doc.deletedAt && /^image\//.test(doc.file.mime) ? { doc, mime: doc.file.mime, data: row.data } : null
  }, [id])
  const url = useMemo(() => (found ? URL.createObjectURL(new Blob([base64ToBytes(found.data) as BlobPart], { type: found.mime })) : null), [found?.data, found?.mime]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])
  return url && found ? <div className="note-thumb-box"><img className="note-thumb" src={url} alt="" loading="lazy" draggable={false} /><StoreMark doc={found.doc} size={12} /></div> : null
}

/** A note in a list, read from the top: what it is about, what kind and how old, a few lines, then where it belongs. A click opens all of it in a window (NoteDetail). */
export function NoteItem({ note, task, project, showProject, folders, tick }: { /** The box that ticks it. */ tick?: React.ReactNode; note: Note; task?: Task | null; project?: Project; /** Say which project it is in: the list has several. */ showProject?: boolean; folders?: FolderView }) {
  const Kind = KIND[note.kind]
  const { heading, text } = useMemo(() => previewOf(note), [note])
  const tasks = useMemo(() => isOn('tasks') && hasTasks(note), [note])
  const me = useAccount()
  // Your own name on every card says nothing; an agent's or a teammate's does.
  const by = me !== undefined && note.createdBy && note.createdBy !== me?.login ? note.createdBy : null
  // Without a title the kind stands in for it, so it isn't said twice.
  const what = [heading && Kind.label, note.doneAt && 'Done', by && `by ${by}`].filter(Boolean).join(' ')
  const loose = !note.projectId && !note.taskId
  return (
    <article className="item-card note" data-kind={note.kind} draggable={!!folders?.all.length || undefined} onDragStart={folders?.all.length ? e => { e.dataTransfer.setData(DRAG_NOTE, note.id); e.dataTransfer.effectAllowed = 'move' } : undefined}>
      <button type="button" className="note-open" aria-label={`Open ${heading ?? (text.slice(0, 60) || 'this note')}`} onClick={() => setParam('note', note.id)} />
      <header>
        {tick}
        <span className={`dt-card-tile ${Kind.tone}`} aria-hidden="true"><Kind.icon size={16} /></span>
        <div className="note-titles">
          <h3 className="fade-end" title={heading ?? undefined}>{heading ?? Kind.label}</h3>
          <p className="note-meta">{what && <><span>{what}</span> · </>}<time dateTime={note.createdAt} title={new Date(note.createdAt).toLocaleString()}>{ago(note.createdAt)}</time></p>
        </div>
        {note.pinned && <Pin size={14} className="note-pin" aria-label="Pinned" />}
        <NoteMenu note={note} project={folders ? project : undefined} folders={folders} />
      </header>
      {text && <p className="note-text" data-all={!heading || undefined}>{text}</p>}
      <NoteThumb body={note.body} />
      {(loose || task || tasks || (showProject && project)) && <footer>
        {loose ? <PutInProject type="note" id={note.id} title={note.title || 'this note'} /> : showProject && project && <span className="note-project"><ProjectMark project={project} /><span>{project.name}</span></span>}
        {task && <button type="button" className="key link-btn" title={task.title} onClick={() => setParam('task', task.id)}>{project ? taskKey(task, project) : 'Task'}</button>}
        {tasks && <button type="button" className="note-make" onClick={() => makeNoteTasks({ id: note.id })}><ListTodo size={13} aria-hidden="true" />Make tasks</button>}
      </footer>}
    </article>
  )
}

/** Writing a note on a task: one line until you start, then a text box with a kind. ⌘↵ saves. */
export function NoteComposer({ projectId, taskId }: { projectId: string | null; taskId: string }) {
  const [open, setOpen] = useState(() => hasDraft('Note'))
  const [body, setBody] = useState('')
  const [kind, setKind] = useState<Note['kind']>('progress')
  const close = () => { setOpen(false); setBody('') }
  const save = async () => {
    if (!body.trim()) return close()
    if (await act('note.create', { projectId, taskId, body: body.trim(), kind }, { quiet: true })) close()
  }
  if (!open) return <button type="button" className="placeholder-btn" onClick={() => setOpen(true)}>Write a note…</button>
  return (
    <form className="note-composer" onSubmit={e => { e.preventDefault(); save() }}
      onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save() } if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close() } }}>
      <NoteText autoFocus place={{ projectId, folderId: null }} value={body} onChange={setBody} />
      <footer>
        <Segmented size="s" label="Kind of note" value={kind} onChange={setKind} options={NOTE_KINDS.map(k => ({ value: k as Note['kind'], label: KIND[k].label }))} />
        <span className="page-spacer" />
        <Button small variant="ghost" onClick={close}>Cancel</Button>
        <Button small type="submit" variant="primary">Add note</Button>
      </footer>
    </form>
  )
}
