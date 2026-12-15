import React, { useState } from 'react'
import { ArrowRightLeft, Gavel, MoreHorizontal, Pencil, Pin, PinOff, StickyNote, Trash2, TrendingUp } from 'lucide-react'
import { NOTE_KIND, type Note, type Project, type Task } from '../../core/model/schemas'
import { taskKey } from '../../core/model/plan'
import { act } from '../../app/hooks'
import { ago } from '../../app/format'
import { setParam } from '../../app/router'
import { Button, IconButton, Menu, Segmented } from '../../ui'
import { Markdown } from '../../ui/Markdown'

export const KIND = {
  note: { label: 'Note', icon: StickyNote }, decision: { label: 'Decision', icon: Gavel },
  progress: { label: 'Progress', icon: TrendingUp }, handoff: { label: 'Handoff', icon: ArrowRightLeft },
} as const

/** One note, readable as it is; editing happens in place. */
export function NoteItem({ note, task, project }: { note: Note; task?: Task | null; project?: Project }) {
  const [editing, setEditing] = useState(false)
  const Kind = KIND[note.kind]
  const pick = (v: string) => {
    if (v === 'edit') setEditing(true)
    else if (v === 'pin') act('note.update', { id: note.id, pinned: !note.pinned }, { quiet: true })
    else if (v === 'trash') act('note.delete', { id: note.id })
    else act('note.update', { id: note.id, kind: v }, { quiet: true })
  }
  if (editing) return <NoteComposer projectId={note.projectId} taskId={note.taskId} note={note} onDone={() => setEditing(false)} autoFocus />
  return (
    <article className="note" data-kind={note.kind}>
      <header>
        <span className="note-kind"><Kind.icon size={13} />{Kind.label}</span>
        <span className="faint">{note.createdBy ?? 'You'} · <time dateTime={note.createdAt} title={new Date(note.createdAt).toLocaleString()}>{ago(note.createdAt)}</time></span>
        {task && <button type="button" className="key link-btn" onClick={() => setParam('task', task.id)}>{taskKey(task, project)}</button>}
        {note.pinned && <Pin size={12} className="note-pin" aria-label="Pinned" />}
        <Menu label="Note actions" placement="bottom-end" onPick={pick} items={[
          { value: 'edit', label: 'Edit', icon: <Pencil size={14} /> },
          { value: 'pin', label: note.pinned ? 'Unpin' : 'Pin to the project', icon: note.pinned ? <PinOff size={14} /> : <Pin size={14} /> },
          'divider', ...NOTE_KIND.map(k => ({ value: k as string, label: KIND[k].label, checked: k === note.kind })), 'divider',
          { value: 'trash', label: 'Move to Trash', icon: <Trash2 size={14} />, danger: true },
        ]} trigger={p => <IconButton small className="note-more" label="Note actions" {...p}><MoreHorizontal size={15} /></IconButton>} />
      </header>
      {note.title && note.kind !== 'handoff' && <h3>{note.title}</h3>}
      <Markdown source={note.body} onDoubleClick={() => setEditing(true)} />
    </article>
  )
}

/** Writing a note: one line until you start, then a text box with a title and a kind. ⌘↵ saves. */
export function NoteComposer({ projectId, taskId = null, note, onDone, autoFocus }: { projectId: string; taskId?: string | null; note?: Note; onDone?: () => void; autoFocus?: boolean }) {
  const [open, setOpen] = useState(!!note || !!autoFocus)
  const [title, setTitle] = useState(note?.title ?? '')
  const [body, setBody] = useState(note?.body ?? '')
  const [kind, setKind] = useState<Note['kind']>(note?.kind ?? (taskId ? 'progress' : 'note'))
  const close = () => { setOpen(false); if (!note) { setBody(''); setTitle('') } onDone?.() }
  const save = async () => {
    if (!body.trim() && !title.trim()) return close()
    const fields = { title: title.trim(), body: body.trim(), kind }
    if (note ? await act('note.update', { id: note.id, ...fields }, { quiet: true }) : await act('note.create', { projectId, taskId, ...fields }, { quiet: true })) close()
  }
  if (!open) return <button type="button" className="placeholder-btn" onClick={() => setOpen(true)}>Write a note…</button>
  return (
    <form className="note-composer" onSubmit={e => { e.preventDefault(); save() }}
      onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save() } if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close() } }}>
      {!taskId && <input className="note-title-input" value={title} onChange={e => setTitle(e.target.value)} placeholder="Title (optional)" aria-label="Title" />}
      <textarea autoFocus value={body} onChange={e => setBody(e.target.value)} placeholder="Markdown works here" aria-label="Note" rows={Math.min(20, Math.max(taskId ? 3 : 5, body.split('\n').length + 1))} />
      <footer>
        <Segmented size="s" label="Kind of note" value={kind} onChange={setKind} options={(note?.kind === 'handoff' ? NOTE_KIND : NOTE_KIND.filter(k => k !== 'handoff')).map(k => ({ value: k, label: KIND[k].label }))} />
        <span className="page-spacer" />
        <Button small variant="ghost" onClick={close}>Cancel</Button>
        <Button small type="submit" variant="primary">{note ? 'Save' : 'Add note'}</Button>
      </footer>
    </form>
  )
}
