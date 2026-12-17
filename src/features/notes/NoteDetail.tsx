import React, { useRef, useState } from 'react'
import { CalendarDays, CheckSquare, CircleCheck, Copy, FolderKanban, History, MapPin, Pencil, Pin, Shapes, Trash2, UserRound, WholeWord, X } from 'lucide-react'
import { readHandoff } from '../../core/model/handoff'
import { taskKey } from '../../core/model/plan'
import type { Note } from '../../core/model/schemas'
import { ago } from '../../app/format'
import { act, copyLocation, projectHref, useBusy, useRecord } from '../../app/hooks'
import { href, setParams, useRoute } from '../../app/router'
import { useUi } from '../../app/state'
import { Button, IconButton, Modal, ScrollArea, Select, Switch } from '../../ui'
import { Markdown } from '../../ui/Markdown'
import { PutInProject } from '../projects/PutInProject'
import { HandoffBrief } from '../handoffs/HandoffBrief'
import { KIND, NOTE_KINDS } from './NoteItem'
import './notes.css'

const close = () => setParams({ note: null, noteEdit: null })
const full = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

/** A whole note in a large window (?note=<id>): its text on the left, what there is to know about it on the right. */
export function NoteDialog({ id }: { id: string }) {
  const note = useRecord('note', id)
  // Once open it stays as it was while the window leaves, also when it was just moved to Trash.
  const shown = useRef<Note | null>(null)
  if (note && !note.deletedAt) shown.current = note
  if (shown.current) return <NoteWindow note={shown.current} />
  if (note === undefined) return null
  return <Modal open onClose={close} title="This note isn’t here" description="It may be in Trash, or deleted on another device." size="s" footer={<Button onClick={close}>Close</Button>} />
}

function NoteWindow({ note }: { note: Note }) {
  const editing = useRoute().params.get('noteEdit') === '1'
  const task = useRecord('task', note.taskId)
  const project = useRecord('project', note.projectId)
  const handoff = note.kind === 'handoff'
  const title = handoff ? task?.title ?? 'The whole project' : note.title
  const brief = handoff ? readHandoff(note.body) : null
  const Kind = KIND[note.kind]
  const update = (patch: Partial<Note>) => act('note.update', { id: note.id, ...patch }, { quiet: true })
  const words = note.body.trim() ? note.body.trim().split(/\s+/).length : 0
  const edited = Date.parse(note.updatedAt) - Date.parse(note.createdAt) > 60_000
  const copy = () => navigator.clipboard.writeText(note.title && !handoff ? `# ${note.title}\n\n${note.body}` : note.body)
    .then(() => useUi.getState().toast({ text: 'Copied as Markdown' }), () => useUi.getState().toast({ text: 'Can’t copy here', tone: 'error' }))
  return (
    // While it is being edited only Save and Cancel close the text box, so a stray click loses nothing.
    <Modal open onClose={close} title={title || Kind.label} label={title || Kind.label} size="xl" className="modal-bare note-modal" bare dismissible={!editing}>
      <div className="note-window">
        {editing ? <NoteEditor key={note.id} note={note} titled={!handoff} /> : (
          <ScrollArea className="note-page" innerClassName="note-page-inner">
            {title && <h2>{title}</h2>}
            {brief?.next ? <HandoffBrief parts={brief} /> : note.body ? <Markdown source={note.body} onDoubleClick={() => setParams({ noteEdit: '1' })} /> : <p className="faint">Only a title so far.</p>}
          </ScrollArea>
        )}
        <aside className="note-side" aria-label="Details">
          <header><h3>Details</h3>{!editing && <IconButton small label="Close" tooltip={false} onClick={close}><X size={16} /></IconButton>}</header>
          <ScrollArea className="note-side-scroll" innerClassName="note-side-inner" focusable={false}>
            <dl className="props side-props">
              <dt><Shapes size={14} />Kind</dt>
              <dd>{handoff ? <span className="prop-text">{Kind.label}</span> : <Select label="Kind of note" value={note.kind} onChange={k => k && update({ kind: k as Note['kind'] })}
                options={NOTE_KINDS.map(k => ({ value: k, label: KIND[k].label, icon: React.createElement(KIND[k].icon, { size: 14 }) }))} />}</dd>
              {(project || !note.taskId) && <><dt><FolderKanban size={14} />Project</dt>
                <dd>{project ? <a className="prop-text" href={href(projectHref(project))}>{project.name}</a> : <PutInProject type="note" id={note.id} title={title || 'this note'} />}</dd></>}
              {task && <><dt><CheckSquare size={14} />Task</dt>
                <dd><button type="button" className="prop-text link-btn" onClick={() => setParams({ note: null, noteEdit: null, task: task.id })}>{task.number ? `${taskKey(task, project)} ` : ''}{task.title}</button></dd></>}
              <dt><UserRound size={14} />Written by</dt><dd><span className="prop-text">{note.createdBy ?? 'You'}</span></dd>
              <dt><CalendarDays size={14} />Written</dt><dd><time className="prop-text" dateTime={note.createdAt}>{full(note.createdAt)}</time></dd>
              {edited && <><dt><History size={14} />Edited</dt><dd><time className="prop-text" dateTime={note.updatedAt} title={full(note.updatedAt)}>{ago(note.updatedAt)}{note.updatedBy && note.updatedBy !== note.createdBy ? ` by ${note.updatedBy}` : ''}</time></dd></>}
              <dt><WholeWord size={14} />Length</dt><dd><span className="prop-text">{words.toLocaleString()} {words === 1 ? 'word' : 'words'}</span></dd>
            </dl>
            {handoff ? <div className="note-pin-row"><CircleCheck size={14} aria-hidden="true" /><div><strong>Done</strong><p>{note.doneAt ? `Since ${full(note.doneAt)}.` : 'What it asks for is finished, so nobody picks it up again.'}</p></div>
              <Switch label="Done" checked={!!note.doneAt} onChange={done => act('handoff.done', { id: note.id, done }, { quiet: true })} /></div>
            : <div className="note-pin-row"><Pin size={14} aria-hidden="true" /><div><strong>Pinned</strong><p>{note.projectId ? 'On the project’s overview. Agents read it before they start on a task.' : 'Stays at the top of the list.'}</p></div>
              <Switch label="Pinned" checked={note.pinned} onChange={pinned => update({ pinned })} /></div>}
          </ScrollArea>
          {!editing && <footer>
            <Button small icon={<Pencil size={13} />} onClick={() => setParams({ noteEdit: '1' })}>Edit</Button>
            <Button small icon={<Copy size={13} />} onClick={copy}>Copy</Button>
            <span className="page-spacer" />
            <IconButton small label="Copy location for AI" onClick={() => copyLocation('note', note.id)}><MapPin size={14} /></IconButton>
            <IconButton small label="Move to Trash" onClick={async () => { if (await act('note.delete', { id: note.id })) close() }}><Trash2 size={14} /></IconButton>
          </footer>}
        </aside>
      </div>
    </Modal>
  )
}

/** The same page, as text. ⌘↵ saves, Escape leaves it as it was. */
function NoteEditor({ note, titled }: { note: Note; titled: boolean }) {
  const [title, setTitle] = useState(note.title)
  const [body, setBody] = useState(note.body)
  const [busy, run] = useBusy()
  const empty = !body.trim() && !(titled && title.trim())
  const done = () => setParams({ noteEdit: null })
  const save = () => { if (!empty) run(async () => { if (await act('note.update', { id: note.id, body: body.trim(), ...(titled ? { title: title.trim() } : {}) }, { quiet: true })) done() }) }
  return (
    <form className="note-editor" onSubmit={e => { e.preventDefault(); save() }}
      onKeyDown={e => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save() }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (title === note.title && body === note.body) done() }
      }}>
      {titled && <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Title (optional)" aria-label="Title" />}
      <textarea autoFocus data-autofocus value={body} onChange={e => setBody(e.target.value)} placeholder="Markdown works here" aria-label="Note" />
      <footer><Button small variant="ghost" onClick={done}>Cancel</Button><Button small type="submit" variant="primary" loading={busy} disabled={empty}>Save</Button></footer>
    </form>
  )
}
