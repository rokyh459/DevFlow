import { isOn } from '@devflow/core/modules/flags'
import React, { useMemo, useRef, useState } from 'react'
import { FolderKanban, Heading, Pin } from 'lucide-react'
import { taskKey } from '@devflow/core/model/plan'
import { type Note, type Project } from '@devflow/core/model/schemas'
import { act, inScope, useProjects, useRecords, useTasks, type Scope } from '@devflow/kit/data/hooks'
import { downloadPlaced } from '@devflow/kit/downloads/downloads'
import { ago, personOf, useAccount } from '@devflow/kit/data/format'
import { projectOptions } from '@devflow/kit/forms/options'
import { hasDraft } from '@devflow/kit/forms/popupDrafts'
import { setParam } from '@devflow/kit/routing/router'
import { NoteText } from '@devflow/kit/notes/NoteText'
import { Button, DataTable, EmptyState, Ghost, pageViewKey, Select, type TableColumn, type TableFilter } from '@devflow/ui'
import { KIND, NOTE_KINDS, NoteItem, NoteMenu, previewOf } from '@devflow/kit/notes/NoteItem'
import { itemBulkActions } from '@devflow/kit/folders/bulk'
import { FolderGrid, FolderPath, NewFolderButton, useFolders } from '@devflow/kit/folders/Folders'

/** A project's notes (or, with null, those of every project and of none, as `scope` says): its own, and what was written on its tasks. Pinned first. Handoffs have their own tab. */
export function ProjectNotes({ project, scope = 'all' }: { project: Project | null; scope?: Scope }) {
  const me = useAccount()
  const projectId = project?.id ?? null
  const all = useRecords('note', n => (projectId ? n.projectId === projectId : inScope(scope, n.projectId)) && n.kind !== 'handoff', [projectId, scope])
  // In a project: what is in the open folder. On the page of every note, all of them.
  const folders = useFolders(projectId)
  const notes = useMemo(() => (project && folders ? all?.filter(n => folders.placeOf(n) === (folders.current?.id ?? null)) : all), [all, folders, project])
  const tasks = useTasks()
  const projects = useProjects()
  const projectOf = useMemo(() => { const byId = new Map(projects?.map(p => [p.id, p])); return (n: Note) => project ?? byId.get(n.projectId ?? '') }, [project, projects])
  const rows = useMemo(() => [...(notes ?? [])].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.id.localeCompare(a.id)), [notes])
  const columns = useMemo<TableColumn<Note>[]>(() => {
    const taskOf = (n: Note) => (n.taskId ? tasks?.byId.get(n.taskId) : undefined)
    const heading = (n: Note) => { const p = previewOf(n); return p.heading ?? p.text }
    return [
      { id: 'title', header: 'Note', hideable: false, sortValue: heading, searchValue: n => `${n.title} ${n.body}${project ? '' : ` ${projectOf(n)?.name ?? ''}`}`,
        cell: n => <button type="button" className="cell-open" onClick={() => setParam('note', n.id)}>{n.pinned && <Pin size={12} className="note-pin" aria-label="Pinned" />}<span className="clamp-2">{heading(n)}</span></button> },
      { id: 'kind', header: 'Kind', width: '8rem', sortValue: n => KIND[n.kind].label, searchValue: () => '', cell: n => <span data-kind={n.kind}><span className="note-kind">{React.createElement(KIND[n.kind].icon, { size: 13 })}{KIND[n.kind].label}</span></span> },
      ...(!project && scope !== 'none' && isOn('projects') ? [{ id: 'project', header: 'Project', width: '10rem', sortValue: (n: Note) => projectOf(n)?.name, searchValue: () => '', cell: (n: Note) => projectOf(n)?.name ?? <span className="faint">None</span> }] : []),
      { id: 'task', header: 'Task', width: '7rem', sortValue: n => taskOf(n)?.number, cell: n => { const t = taskOf(n); return t ? <button type="button" className="key link-btn" title={t.title} onClick={() => setParam('task', t.id)}>{taskKey(t, projectOf(n))}</button> : <span className="faint">—</span> } },
      { id: 'by', header: 'Written by', width: '9rem', sortValue: n => personOf(n.createdBy, me?.login), cell: n => personOf(n.createdBy, me?.login) },
      { id: 'created', header: 'Written', width: '8rem', align: 'end', sortValue: n => new Date(n.createdAt), cell: n => <span className="muted">{ago(n.createdAt)}</span> },
    ]
  }, [tasks, project, projectOf, scope, me?.login])
  const onTasks = rows.some(n => n.taskId)
  const filters = useMemo<TableFilter<Note>[]>(() => [
    { id: 'kind', label: 'Kind', options: NOTE_KINDS.map(k => ({ value: k, label: KIND[k].label })), value: n => n.kind },
    ...(onTasks ? [{ id: 'on', label: 'Written on', options: [{ value: 'here', label: project ? 'The project' : 'Not on a task' }, { value: 'task', label: 'A task' }], value: (n: Note) => (n.taskId ? 'task' : 'here') }] : []),
    { id: 'by', label: 'By', options: [...new Set(rows.map(n => personOf(n.createdBy, me?.login)))].sort().map(v => ({ value: v, label: v })), value: n => personOf(n.createdBy, me?.login) },
    { kind: 'date-range', id: 'created', label: 'Written', value: n => new Date(n.createdAt) },
  ], [rows, onTasks, project, me?.login])
  if (!notes || !tasks || (project && !folders)) return <Ghost><ProjectNotes project={project} scope={scope} /></Ghost>
  const here = folders?.current
  const add = <div className="rows"><AddNote projectId={projectId} folderId={here?.id ?? null} listed={id => inScope(scope, id)} autoFocus={!notes.length}
    extra={project && folders && <NewFolderButton project={project} view={folders} />} /></div>
  const grid = project && folders && <FolderGrid view={folders} project={project} items={all ?? []} noun={['note', 'notes']} />
  const path = folders && <FolderPath view={folders} root="Notes" />
  if (!notes.length) return <Ghost on={false}><div className="stack">{path}{add}{grid}{!folders?.inside.length && <EmptyState art="notes" title={here ? `Nothing in ${here.name} yet` : 'No notes yet'}>{here ? 'Write a note above.' : project ? 'Write a note above.' : scope === 'project' ? 'Notes from your projects show up here.' : 'Write a note above.'}</EmptyState>}</div></Ghost>
  return (
    <Ghost on={false}><div className="stack">{path}<DataTable label="Notes" noun={['note', 'notes']} data={rows} columns={columns} filters={filters} getRowId={n => n.id} searchPlaceholder={here ? `Find a note in ${here.name}…` : 'Find a note…'} persistKey={pageViewKey('notes', projectId)} pageKey={scope}
      downloadAll={project && folders ? as => void downloadPlaced(here?.name ?? `${project.name} notes`, { type: 'note', items: all ?? [] }, folders.all, here ?? null, as) : undefined}
      savable bulkActions={some => itemBulkActions('note', some, { project, folders, projects: projects ?? [] })} defaultView="cards" pageSizes={[12, 24, 48]} defaultState={{ pageSize: 12 }} top={<>{add}{grid}</>} onRowOpen={n => setParam('note', n.id)} rowActions={n => <NoteMenu note={n} project={project ?? undefined} folders={project ? folders : undefined} />}
      cardsClassName="note-list" renderCard={(n, tick) => <NoteItem tick={tick} note={n} project={projectOf(n)} showProject={!project} task={n.taskId ? tasks.byId.get(n.taskId) : null} folders={project ? folders : undefined} />} /></div></Ghost>
  )
}

/** The add line of a notes page, like the one for tasks: write, with the options under it. ⌘↵ adds. */
function AddNote({ projectId, folderId = null, kind: startKind = 'note', autoFocus, listed = id => !id, extra }: { /** Whether the list shows what goes to that project (or none). */ listed?: (projectId: string | null) => boolean; projectId: string | null; /** The open folder of the project, where it goes. */ folderId?: string | null; kind?: Note['kind']; autoFocus?: boolean; /** More options at the end of the line. */ extra?: React.ReactNode }) {
  const projects = useProjects()
  const [body, setBody] = useState('')
  const [title, setTitle] = useState<string | null>(() => (hasDraft('Title') ? '' : null)) // null: no title field
  const [kind, setKind] = useState<Note['kind']>(startKind)
  const [pinned, setPinned] = useState(false)
  const [into, setInto] = useState<string | null>(null)
  const form = useRef<HTMLFormElement>(null)
  const write = () => form.current?.querySelector<HTMLElement>('[aria-label="Note"]')?.focus()
  const ready = !!(body.trim() || title?.trim())
  const save = async () => {
    if (!ready) return write()
    // One that doesn't show up in this list: say where it went.
    if (!(await act('note.create', { projectId: projectId ?? into, ...(projectId && folderId ? { folderId } : {}), title: title?.trim() ?? '', body: body.trim(), kind, pinned }, { quiet: !!projectId || listed(into) }))) return
    setBody(''); setTitle(null); setPinned(false); setInto(null); setKind(startKind); write()
  }
  return (
    <form ref={form} className="quick-add add-task" onSubmit={e => { e.preventDefault(); save() }}
      onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save() } }}>
      {title !== null && <div className="add-task-line add-title"><span className="quick-add-plus" aria-hidden /><input className="input bare" autoFocus value={title} onChange={e => setTitle(e.target.value)} placeholder="Title" aria-label="Title" /></div>}
      <div className="add-task-line">
        <span className="quick-add-plus" aria-hidden>+</span>
        <NoteText className="input bare add-text" place={{ projectId: projectId ?? into, folderId: projectId ? folderId : null }} value={body} onChange={setBody} placeholder="Write a note, or type “/”" autoFocus={autoFocus} />
        <Button small type="submit" variant={ready ? 'primary' : undefined} disabled={!ready}>Add note</Button>
      </div>
      <div className="task-options">
        <Select size="s" label="Kind of note" value={kind} onChange={k => k && setKind(k as Note['kind'])}
          options={NOTE_KINDS.map(k => ({ value: k, label: KIND[k].label, icon: React.createElement(KIND[k].icon, { size: 14 }) }))} />
        <button type="button" className="option-toggle" aria-pressed={title !== null} onClick={() => setTitle(t => (t === null ? '' : null))}><Heading size={13} />Title</button>
        <button type="button" className="option-toggle" aria-pressed={pinned} onClick={() => setPinned(p => !p)}><Pin size={13} />{pinned ? 'Pinned' : 'Pin'}</button>
        {!projectId && !!projects?.length && <Select size="s" icon={<FolderKanban size={13} />} label="Project" prefix={into ? undefined : 'Project'} allowEmpty="Unsorted" value={into}
          options={projectOptions(projects)} onChange={setInto} />}
        {extra}
      </div>
    </form>
  )
}
