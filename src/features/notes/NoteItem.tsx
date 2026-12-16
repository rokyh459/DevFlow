import React, { useMemo, useRef, useState } from 'react'
import { ArrowRightLeft, FolderKanban, Gavel, Heading, MoreHorizontal, Check, MapPin, RotateCcw, Pencil, Pin, PinOff, StickyNote, Trash2, TrendingUp } from 'lucide-react'
import { NOTE_KIND, type Note, type Project, type Task } from '../../core/model/schemas'
import { readHandoff } from '../../core/model/handoff'
import { taskKey } from '../../core/model/plan'
import { act, copyLocation, useProjects } from '../../app/hooks'
import { ago } from '../../app/format'
import { setParam, setParams } from '../../app/router'
import { Button, IconButton, Menu, Segmented, Select } from '../../ui'
import { PutInProject } from '../projects/PutInProject'
import { renderMarkdown } from '../../ui/Markdown'

export const KIND = {
  note: { label: 'Note', plural: 'Notes', icon: StickyNote }, decision: { label: 'Decision', plural: 'Decisions', icon: Gavel },
  progress: { label: 'Progress', plural: 'Progress', icon: TrendingUp }, handoff: { label: 'Handoff', plural: 'Handoffs', icon: ArrowRightLeft },
} as const

/** What people file under Notes. Handoffs have a tab of their own (features/handoffs). */
export const NOTE_KINDS = NOTE_KIND.filter(k => k !== 'handoff')

/** Markdown as plain words, for a preview. */
function plain(source: string) {
  const html = renderMarkdown(source.slice(0, 1200)).replace(/<\/(p|li|h\d|blockquote|pre|tr|td|th)>|<br\s*\/?>/g, ' $&')
  return (new DOMParser().parseFromString(html, 'text/html').body.textContent ?? '').replace(/\s+/g, ' ').trim()
}

/** A heading and a few words of a note. Without a title, its first line is the heading, when more follows. */
export function previewOf(note: Note): { heading: string | null; text: string } {
  if (note.kind === 'handoff') return { heading: null, text: plain(readHandoff(note.body).next ?? note.body) }
  if (note.title) return { heading: note.title, text: plain(note.body) }
  const [first, ...rest] = note.body.trim().split('\n')
  return rest.join('').trim() ? { heading: plain(first) || null, text: plain(rest.join('\n')) } : { heading: null, text: plain(first) }
}

/** What can be done with a note, on its card and in its row. */
export function NoteMenu({ note }: { note: Note }) {
  const pick = (v: string) => {
    if (v === 'edit') setParams({ note: note.id, noteEdit: '1' })
    else if (v === 'pin') act('note.update', { id: note.id, pinned: !note.pinned }, { quiet: true })
    else if (v === 'done' || v === 'reopen') act('handoff.done', { id: note.id, done: v === 'done' })
    else if (v === 'locate') copyLocation('note', note.id)
    else if (v === 'trash') act('note.delete', { id: note.id })
    else act('note.update', { id: note.id, kind: v }, { quiet: true })
  }
  return (
    <Menu label="Note actions" placement="bottom-end" onPick={pick} items={[
      { value: 'edit', label: 'Edit', icon: <Pencil size={14} /> },
      { value: 'locate', label: 'Copy location for AI', icon: <MapPin size={14} /> },
      ...(note.kind === 'handoff' ? [{ value: note.doneAt ? 'reopen' : 'done', label: note.doneAt ? 'Open it again' : 'Mark as done', icon: note.doneAt ? <RotateCcw size={14} /> : <Check size={14} /> }] : [
        { value: 'pin', label: note.pinned ? 'Unpin' : note.projectId ? 'Pin to the project' : 'Pin to the top', icon: note.pinned ? <PinOff size={14} /> : <Pin size={14} /> },
        'divider' as const, { heading: 'Kind' }, ...NOTE_KINDS.map(k => ({ value: k as string, label: KIND[k].label, icon: React.createElement(KIND[k].icon, { size: 14 }), checked: k === note.kind }))]),
      'divider',
      { value: 'trash', label: 'Move to Trash', icon: <Trash2 size={14} />, danger: true },
    ]} trigger={p => <IconButton small className="note-more" label="Note actions" {...p}><MoreHorizontal size={15} /></IconButton>} />
  )
}

/** A note in a list: what it is about, in a few lines. A click opens all of it (NoteDialog). */
export function NoteItem({ note, task, project }: { note: Note; task?: Task | null; project?: Project }) {
  const Kind = KIND[note.kind]
  const { heading, text } = useMemo(() => previewOf(note), [note])
  return (
    <article className="item-card note" data-kind={note.kind}>
      <button type="button" className="note-open" aria-label={`Open ${heading ?? (text.slice(0, 60) || 'this note')}`} onClick={() => setParam('note', note.id)} />
      <header>
        <span className="note-kind"><Kind.icon size={13} />{Kind.label}{note.doneAt ? ', done' : ''}</span>
        {note.pinned && <Pin size={12} className="note-pin" aria-label="Pinned" />}
        <span className="page-spacer" />
        {!note.projectId && !note.taskId && <PutInProject type="note" id={note.id} title={note.title || 'this note'} />}
        <NoteMenu note={note} />
      </header>
      {heading && <h3>{heading}</h3>}
      {text && <p className="note-text">{text}</p>}
      <footer>{note.createdBy ?? 'You'} · <time dateTime={note.createdAt} title={new Date(note.createdAt).toLocaleString()}>{ago(note.createdAt)}</time>
        {task && <button type="button" className="key link-btn" onClick={() => setParam('task', task.id)}>{taskKey(task, project)}</button>}</footer>
    </article>
  )
}

/** The add line of a notes page, like the one for tasks: write, with the options under it. ⌘↵ adds. */
export function AddNote({ projectId, kind: startKind = 'note', autoFocus }: { projectId: string | null; kind?: Note['kind']; autoFocus?: boolean }) {
  const projects = useProjects()
  const [body, setBody] = useState('')
  const [title, setTitle] = useState<string | null>(null) // null: no title field
  const [kind, setKind] = useState<Note['kind']>(startKind)
  const [pinned, setPinned] = useState(false)
  const [into, setInto] = useState<string | null>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const ready = !!(body.trim() || title?.trim())
  const save = async () => {
    if (!ready) return box.current?.focus()
    // One that goes straight to a project doesn't show up in this list, so say where it went.
    if (!(await act('note.create', { projectId: projectId ?? into, title: title?.trim() ?? '', body: body.trim(), kind, pinned }, { quiet: !into }))) return
    setBody(''); setTitle(null); setPinned(false); setInto(null); setKind(startKind); box.current?.focus()
  }
  return (
    <form className="quick-add add-task" onSubmit={e => { e.preventDefault(); save() }}
      onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save() } }}>
      {title !== null && <div className="add-task-line add-title"><span className="quick-add-plus" aria-hidden /><input className="input bare" autoFocus value={title} onChange={e => setTitle(e.target.value)} placeholder="Title" aria-label="Title" /></div>}
      <div className="add-task-line">
        <span className="quick-add-plus" aria-hidden>+</span>
        <textarea ref={box} className="input bare add-text" rows={1} value={body} onChange={e => setBody(e.target.value)} placeholder="Write a note…" autoFocus={autoFocus} aria-label="Note" title="Markdown works here. ⌘↵ or Ctrl+↵ adds it." />
        <Button small type="submit" variant={ready ? 'primary' : undefined} disabled={!ready}>Add note</Button>
      </div>
      <div className="task-options">
        <Select size="s" label="Kind of note" value={kind} onChange={k => k && setKind(k as Note['kind'])}
          options={NOTE_KINDS.map(k => ({ value: k, label: KIND[k].label, icon: React.createElement(KIND[k].icon, { size: 14 }) }))} />
        <button type="button" className="option-toggle" aria-pressed={title !== null} onClick={() => setTitle(t => (t === null ? '' : null))}><Heading size={13} />Title</button>
        <button type="button" className="option-toggle" aria-pressed={pinned} onClick={() => setPinned(p => !p)}><Pin size={13} />{pinned ? 'Pinned' : 'Pin'}</button>
        {!projectId && !!projects?.length && <Select size="s" icon={<FolderKanban size={13} />} label="Project" prefix={into ? undefined : 'Project'} allowEmpty="Unsorted" value={into}
          options={projects.map(p => ({ value: p.id, label: p.name }))} onChange={setInto} />}
      </div>
    </form>
  )
}

/** Writing a note on a task: one line until you start, then a text box with a kind. ⌘↵ saves. */
export function NoteComposer({ projectId, taskId }: { projectId: string | null; taskId: string }) {
  const [open, setOpen] = useState(false)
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
      <textarea autoFocus value={body} onChange={e => setBody(e.target.value)} placeholder="Markdown works here" aria-label="Note" rows={Math.min(20, Math.max(3, body.split('\n').length + 1))} />
      <footer>
        <Segmented size="s" label="Kind of note" value={kind} onChange={setKind} options={NOTE_KINDS.map(k => ({ value: k as Note['kind'], label: KIND[k].label }))} />
        <span className="page-spacer" />
        <Button small variant="ghost" onClick={close}>Cancel</Button>
        <Button small type="submit" variant="primary">Add note</Button>
      </footer>
    </form>
  )
}
