import { isOn } from '@devflow/core/modules/flags'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarDays, CheckSquare, CircleCheck, Copy, Download, FolderKanban, History, ListTodo, MapPin, Pin, Shapes, Trash2, UserRound, WholeWord } from 'lucide-react'
import { readHandoff } from '@devflow/core/model/handoff'
import { countTasks, tasksOf } from '@devflow/core/notes/tasks'
import { taskKey } from '@devflow/core/model/plan'
import type { Note } from '@devflow/core/model/schemas'
import { downloadRecords } from '@devflow/kit/downloads/downloads'
import { recordFormats } from '@devflow/kit/downloads/formats'
import { ago, personOf, useAccount } from '@devflow/kit/data/format'
import { act, copyLocation, projectHref, useProjects, useRecord } from '@devflow/kit/data/hooks'
import { href, setParam, useRoute } from '@devflow/kit/routing/router'
import { useUi } from '@devflow/kit/data/state'
import { Button, IconButton, Menu, PanelIcon, ScrollArea, Select, Switch, WindowPanel, useWindow } from '@devflow/ui'
import { PutInProject } from '@devflow/kit/projects/PutInProject'
import { HandoffBrief } from '@devflow/kit/notes/HandoffBrief'
import { KIND, NOTE_KINDS } from '@devflow/kit/notes/NoteItem'
import { openVersions } from '@devflow/kit/workspace/Versions'
import { makeNoteTasks } from '@devflow/kit/notes/NoteTasks'
import { NoteText } from '@devflow/kit/notes/NoteText'
import '@devflow/kit/notes/notes.css'

const full = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

/** A whole note in a window (?note=<id>): its text on the left, what there is to know about it on the right. */
export function NoteDetail({ id, editing }: { id: string; editing: boolean }) {
  const note = useRecord('note', id)
  if (note === undefined) return null
  if (!note || note.deletedAt) return <WindowPanel label="Note"><p className="muted">This note was deleted.</p></WindowPanel>
  return <NoteWindow note={note} startEditing={editing} />
}

function NoteWindow({ note, startEditing }: { note: Note; startEditing: boolean }) {
  const me = useAccount()
  const { close } = useWindow()
  // “Edit” on the note in the page, while it's open here: the text is always open to write in, so it only takes the focus.
  const { params } = useRoute()
  const asked = params.get('note') === note.id && params.get('noteEdit') === '1'
  useEffect(() => { if (asked) setParam('noteEdit', null) }, [asked])
  const [sideOpen, setSideOpen] = useState(() => localStorage.getItem(SIDE_KEY) !== 'closed')
  // Folded details stay laid out, for the slide, but out of reach of Tab and screen readers: all but the header is inert.
  const side = useRef<HTMLElement>(null)
  useEffect(() => { for (const el of side.current?.children ?? []) if (el.tagName !== 'HEADER') (el as HTMLElement).inert = !sideOpen }, [sideOpen])
  const toggleSide = () => setSideOpen(o => { localStorage.setItem(SIDE_KEY, o ? 'closed' : 'open'); return !o })
  const task = useRecord('task', note.taskId)
  const project = useRecord('project', note.projectId)
  const anyProject = !!useProjects()?.length
  const handoff = note.kind === 'handoff'
  const title = handoff ? task?.title ?? 'The whole project' : note.title
  const brief = handoff ? readHandoff(note.body) : null
  const Kind = KIND[note.kind]
  const update = (patch: Partial<Note>) => act('note.update', { id: note.id, ...patch }, { quiet: true })
  const tasks = useMemo(() => (handoff || !isOn('tasks') ? 0 : countTasks(tasksOf(note))), [note, handoff])
  // A handoff's brief is read here, not written in.
  const reads = !!brief?.next
  const words = note.body.trim() ? note.body.trim().split(/\s+/).length : 0
  const edited = Date.parse(note.updatedAt) - Date.parse(note.createdAt) > 60_000
  const copy = () => navigator.clipboard.writeText(note.title && !handoff ? `# ${note.title}\n\n${note.body}` : note.body)
    .then(() => useUi.getState().toast({ text: 'Copied as Markdown' }), () => useUi.getState().toast({ text: 'Can’t copy here', tone: 'error' }))
  return (
    <WindowPanel label={Kind.label} name={title} bare width={1040} height={640}>
      <div className="note-window" data-side={sideOpen ? undefined : 'closed'}>
        {reads ? (
          <ScrollArea className="note-page" innerClassName="note-page-inner">
            {title && <div className="note-head"><h2>{title}</h2></div>}
            <HandoffBrief parts={brief!} />
          </ScrollArea>
        ) : <NoteForm key={note.id} note={note} titled={!handoff} focus={startEditing || asked} />}
        <aside ref={side} className="note-side" aria-label="Details">
          <header>
            <h3>Details</h3>
            <IconButton small label={sideOpen ? 'Hide the details' : 'Show the details'} aria-expanded={sideOpen} onClick={toggleSide}><PanelIcon open={sideOpen} side="right" size={16} /></IconButton>
          </header>
          <ScrollArea className="note-side-scroll" innerClassName="note-side-inner" focusable={false}>
            <dl className="props side-props">
              <dt><Shapes size={14} />Kind</dt>
              <dd>{handoff ? <span className="prop-text">{Kind.label}</span> : <Select label="Kind of note" value={note.kind} onChange={k => k && update({ kind: k as Note['kind'] })}
                options={NOTE_KINDS.map(k => ({ value: k, label: KIND[k].label, icon: React.createElement(KIND[k].icon, { size: 14 }) }))} />}</dd>
              {(project || (anyProject && !note.taskId)) && <><dt><FolderKanban size={14} />Project</dt>
                <dd>{project ? <a className="prop-text" href={href(projectHref(project))}>{project.name}</a> : <PutInProject type="note" id={note.id} title={title || 'this note'} />}</dd></>}
              {task && <><dt><CheckSquare size={14} />Task</dt>
                <dd><button type="button" className="prop-text link-btn" onClick={() => setParam('task', task.id)}>{task.number && project ? `${taskKey(task, project)} ` : ''}{task.title}</button></dd></>}
              <dt><UserRound size={14} />Written by</dt><dd><span className="prop-text">{personOf(note.createdBy, me?.login)}</span></dd>
              <dt><CalendarDays size={14} />Written</dt><dd><time className="prop-text" dateTime={note.createdAt}>{full(note.createdAt)}</time></dd>
              {edited && <><dt><History size={14} />Edited</dt><dd><time className="prop-text" dateTime={note.updatedAt} title={full(note.updatedAt)}>{ago(note.updatedAt)}{note.updatedBy && note.updatedBy !== note.createdBy ? ` by ${note.updatedBy}` : ''}</time></dd></>}
              <dt><WholeWord size={14} />Length</dt><dd><span className="prop-text">{words.toLocaleString()} {words === 1 ? 'word' : 'words'}</span></dd>
            </dl>
            {handoff ? <div className="note-pin-row"><CircleCheck size={14} aria-hidden="true" /><div><strong>Done</strong><p>{note.doneAt ? `Since ${full(note.doneAt)}.` : 'Finished.'}</p></div>
              <Switch label="Done" checked={!!note.doneAt} onChange={done => act('handoff.done', { id: note.id, done }, { quiet: true })} /></div>
            : <div className="note-pin-row"><Pin size={14} aria-hidden="true" /><div><strong>Pinned</strong><p>{note.projectId ? 'Agents read it before each task.' : ''}</p></div>
              <Switch label="Pinned" checked={note.pinned} onChange={pinned => update({ pinned })} /></div>}
          </ScrollArea>
          <footer>
            {tasks > 0 && <Button small className="note-side-make" icon={<ListTodo size={13} />} onClick={() => makeNoteTasks({ id: note.id })}>Make {tasks === 1 ? 'a task' : `${tasks} tasks`}</Button>}
            <Button small icon={<Copy size={13} />} onClick={copy}>Copy</Button>
            <span className="page-spacer" />
            {!handoff && <IconButton small label="Earlier versions" onClick={() => openVersions('note', note)}><History size={14} /></IconButton>}
            <Menu label="Download as" placement="top-end" items={recordFormats({ type: 'note', items: [note] })} onPick={as => void downloadRecords({ type: 'note', items: [note] }, as)} trigger={p => <IconButton small label="Download" {...p}><Download size={14} /></IconButton>} />
            <IconButton small label="Copy location for AI" onClick={() => copyLocation('note', note.id)}><MapPin size={14} /></IconButton>
            <IconButton small label="Move to Trash" onClick={async () => { if (await act('note.delete', { id: note.id })) close() }}><Trash2 size={14} /></IconButton>
          </footer>
        </aside>
      </div>
    </WindowPanel>
  )
}

const SIDE_KEY = 'devflow-note-details'
/** How long typing rests before it is saved. */
const SAVE_AFTER = 600

/**
 * The note, always open to write in: it saves itself a moment after typing stops, and when the window closes.
 * A change made elsewhere (another window, another device) comes in when nothing typed here is waiting.
 */
function NoteForm({ note, titled, focus }: { note: Note; titled: boolean; focus: boolean }) {
  const [title, setTitle] = useState(note.title)
  const [body, setBody] = useState(note.body)
  const saved = useRef({ title: note.title, body: note.body })
  const latest = useRef({ title, body })
  latest.current = { title, body }
  const timer = useRef(0)
  const flush = () => {
    window.clearTimeout(timer.current); timer.current = 0
    const { title: t, body: b } = latest.current
    if (t === saved.current.title && b === saved.current.body) return
    if (!b.trim() && !(titled && t.trim())) return // nothing to keep yet
    saved.current = { title: t, body: b }
    void act('note.update', { id: note.id, body: b, ...(titled ? { title: t } : {}) }, { quiet: true })
  }
  const later = () => { window.clearTimeout(timer.current); timer.current = window.setTimeout(flush, SAVE_AFTER) }
  useEffect(() => () => flush(), [])
  // From outside: taken only when what's here is what was last saved.
  useEffect(() => {
    if (note.title === saved.current.title && note.body === saved.current.body) return
    if (latest.current.title !== saved.current.title || latest.current.body !== saved.current.body) return
    saved.current = { title: note.title, body: note.body }
    setTitle(note.title); setBody(note.body)
  }, [note.title, note.body])
  return (
    <div className="note-editor" onBlur={flush}>
      {/* One line of text that wraps when it is long: Enter goes on to the note. */}
      {titled && <textarea className="note-title" rows={1} value={title} placeholder="Title" aria-label="Title" autoFocus={focus && !title}
        onChange={e => { setTitle(e.target.value.replace(/\s*\n\s*/g, ' ')); later() }}
        onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.metaKey && !e.ctrlKey) { e.preventDefault(); e.currentTarget.parentElement?.querySelector<HTMLElement>('.ProseMirror, .note-stand-in')?.focus() } }} />}
      <NoteText autoFocus={focus && (!titled || !!title)} place={{ projectId: note.projectId ?? null, folderId: note.folderId ?? null }} noteId={note.id} value={body} onChange={b => { setBody(b); later() }} />
    </div>
  )
}
