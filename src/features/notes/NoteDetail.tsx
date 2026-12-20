import React, { useEffect, useMemo, useState } from 'react'
import { CalendarDays, CheckSquare, CircleCheck, Copy, FolderKanban, History, ListTodo, MapPin, Pencil, Pin, Shapes, Trash2, UserRound, WholeWord } from 'lucide-react'
import { readHandoff } from '../../core/model/handoff'
import { countTasks, tasksOf, tick } from '../../core/notes/tasks'
import { taskKey } from '../../core/model/plan'
import type { Note } from '../../core/model/schemas'
import { ago, personOf, useAuth } from '../../app/format'
import { act, copyLocation, projectHref, useBusy, useRecord } from '../../app/hooks'
import { href, setParam, useRoute } from '../../app/router'
import { useUi } from '../../app/state'
import { Button, IconButton, ScrollArea, Select, Switch, WindowPanel, useWindow } from '../../ui'
import { Markdown } from '../../ui/Markdown'
import { PutInProject } from '../projects/PutInProject'
import { HandoffBrief } from '../handoffs/HandoffBrief'
import { KIND, NOTE_KINDS } from './NoteItem'
import { makeNoteTasks } from './NoteTasks'
import { NoteText } from './NoteText'
import './notes.css'

const full = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

/** A whole note in a window (?note=<id>): its text on the left, what there is to know about it on the right. */
export function NoteDetail({ id, editing }: { id: string; editing: boolean }) {
  const note = useRecord('note', id)
  if (note === undefined) return null
  if (!note || note.deletedAt) return <WindowPanel label="Note"><p className="muted">This note isn’t here. It may be in Trash, or deleted on another device.</p></WindowPanel>
  return <NoteWindow note={note} startEditing={editing} />
}

function NoteWindow({ note, startEditing }: { note: Note; startEditing: boolean }) {
  const me = useAuth()
  const { close } = useWindow()
  const [editing, setEditing] = useState(startEditing)
  // “Edit” on the note in the page, while it's open here.
  const { params } = useRoute()
  const asked = params.get('note') === note.id && params.get('noteEdit') === '1'
  useEffect(() => { if (asked) { setEditing(true); setParam('noteEdit', null) } }, [asked])
  const task = useRecord('task', note.taskId)
  const project = useRecord('project', note.projectId)
  const handoff = note.kind === 'handoff'
  const title = handoff ? task?.title ?? 'The whole project' : note.title
  const brief = handoff ? readHandoff(note.body) : null
  const Kind = KIND[note.kind]
  const update = (patch: Partial<Note>) => act('note.update', { id: note.id, ...patch }, { quiet: true })
  const tasks = useMemo(() => (handoff ? 0 : countTasks(tasksOf(note))), [note, handoff])
  // One that can't be told apart in the text is ticked there.
  const check = (index: number, on: boolean, total: number) => { const body = tick(note.body, index, on, total); if (body === null) setEditing(true); else update({ body }) }
  const words = note.body.trim() ? note.body.trim().split(/\s+/).length : 0
  const edited = Date.parse(note.updatedAt) - Date.parse(note.createdAt) > 60_000
  const copy = () => navigator.clipboard.writeText(note.title && !handoff ? `# ${note.title}\n\n${note.body}` : note.body)
    .then(() => useUi.getState().toast({ text: 'Copied as Markdown' }), () => useUi.getState().toast({ text: 'Can’t copy here', tone: 'error' }))
  return (
    <WindowPanel label={Kind.label} name={title} bare width={1040} height={640}>
      <div className="note-window">
        {editing ? <NoteForm note={note} titled={!handoff} done={() => setEditing(false)} /> : (
          <ScrollArea className="note-page" innerClassName="note-page-inner">
            {(title || tasks > 0) && <div className="note-head">{title && <h2>{title}</h2>}{tasks > 0 && <Button small icon={<ListTodo size={14} />} onClick={() => makeNoteTasks({ id: note.id })}>Make {tasks === 1 ? 'a task' : `${tasks} tasks`}</Button>}</div>}
            {brief?.next ? <HandoffBrief parts={brief} /> : note.body ? <Markdown source={note.body} onDoubleClick={() => setEditing(true)} onTick={check} /> : <p className="faint">Only a title so far.</p>}
          </ScrollArea>
        )}
        <aside className="note-side" aria-label="Details">
          <header><h3>Details</h3></header>
          <ScrollArea className="note-side-scroll" innerClassName="note-side-inner" focusable={false}>
            <dl className="props side-props">
              <dt><Shapes size={14} />Kind</dt>
              <dd>{handoff ? <span className="prop-text">{Kind.label}</span> : <Select label="Kind of note" value={note.kind} onChange={k => k && update({ kind: k as Note['kind'] })}
                options={NOTE_KINDS.map(k => ({ value: k, label: KIND[k].label, icon: React.createElement(KIND[k].icon, { size: 14 }) }))} />}</dd>
              {(project || !note.taskId) && <><dt><FolderKanban size={14} />Project</dt>
                <dd>{project ? <a className="prop-text" href={href(projectHref(project))}>{project.name}</a> : <PutInProject type="note" id={note.id} title={title || 'this note'} />}</dd></>}
              {task && <><dt><CheckSquare size={14} />Task</dt>
                <dd><button type="button" className="prop-text link-btn" onClick={() => setParam('task', task.id)}>{task.number ? `${taskKey(task, project)} ` : ''}{task.title}</button></dd></>}
              <dt><UserRound size={14} />Written by</dt><dd><span className="prop-text">{personOf(note.createdBy, me?.login)}</span></dd>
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
            <Button small icon={<Pencil size={13} />} onClick={() => setEditing(true)}>Edit</Button>
            <Button small icon={<Copy size={13} />} onClick={copy}>Copy</Button>
            <span className="page-spacer" />
            <IconButton small label="Copy location for AI" onClick={() => copyLocation('note', note.id)}><MapPin size={14} /></IconButton>
            <IconButton small label="Move to Trash" onClick={async () => { if (await act('note.delete', { id: note.id })) close() }}><Trash2 size={14} /></IconButton>
          </footer>}
        </aside>
      </div>
    </WindowPanel>
  )
}

/** The same page, to write in. ⌘↵ saves, Escape leaves it as it was. */
function NoteForm({ note, titled, done }: { note: Note; titled: boolean; done: () => void }) {
  const [title, setTitle] = useState(note.title)
  const [body, setBody] = useState(note.body)
  const [busy, run] = useBusy()
  const empty = !body.trim() && !(titled && title.trim())
  const clean = title === note.title && body === note.body
  const save = () => { if (!empty) run(async () => { if (await act('note.update', { id: note.id, body: body.trim(), ...(titled ? { title: title.trim() } : {}) }, { quiet: true })) done() }) }
  return (
    <form className="note-editor" data-clean={clean || undefined} onSubmit={e => { e.preventDefault(); save() }}
      onKeyDown={e => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save() }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (clean) done() }
      }}>
      {titled && <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Title (optional)" aria-label="Title" />}
      <NoteText autoFocus value={body} onChange={setBody} />
      <footer><Button small variant="ghost" onClick={done}>Cancel</Button><Button small type="submit" variant="primary" loading={busy} disabled={empty}>Save</Button></footer>
    </form>
  )
}
