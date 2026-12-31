import { isOn } from '@devflow/core/modules/flags'
import React, { useMemo, useState } from 'react'
import { Copy, ChevronDown, FolderSync, HardDrive, Github, Image, FileText, Globe, FolderKanban, MapPin, MoreHorizontal, Paperclip, Pencil, Trash2, Upload } from 'lucide-react'
import { pageStarter, starter, TEMPLATES, type Template } from '@devflow/core/docs/templates'
import { type FileStore } from '@devflow/core/google/fileStore'
import { kindOf } from '@devflow/kit/files/driveKind'
import { useGoogle } from '@devflow/kit/google/google'
import { type Doc, type Project } from '@devflow/core/model/schemas'
import { act, copyLocation, inScope, placeHref, type Scope, useBusy, useProjects, useRecords } from '@devflow/kit/data/hooks'
import { downloadPlaced, downloadRecords } from '@devflow/kit/downloads/downloads'
import { pickedFormat, recordDownload } from '@devflow/kit/downloads/formats'
import { ago, fileSize, personOf, useAccount } from '@devflow/kit/data/format'
import { listedDocs } from '@devflow/core/docs/embedded'
import { href, navigate } from '@devflow/kit/routing/router'
import { Thumb, docPicture } from '@devflow/kit/layout/Thumb'
import { PutInProject } from '@devflow/kit/projects/PutInProject'
import { StoreMark } from '@devflow/kit/files/StoreMark'
import { TemplatePicker } from './TemplatePicker'
import { SourceBar, WaitingBar } from './sources/SourceBar'
import { sourceItems, SourceMark } from './sources/items'
import { openAdd, openDetails } from './sources/open'
import { listeningAbove, useLooked, useSources } from './sources/store'
import { useUi } from '@devflow/kit/data/state'
import { Button, DataTable, EmptyState, Ghost, IconButton, Menu, Select, pageViewKey, type TableColumn, type TableFilter } from '@devflow/ui'
import { projectOptions } from '@devflow/kit/forms/options'
import { itemBulkActions } from '@devflow/kit/folders/bulk'
import { DRAG_DOC, FolderGrid, FolderPath, moveItem as folderItem, moveToFolder, NewFolderButton, useFolders, type FolderView } from '@devflow/kit/folders/Folders'
import { type Place, attachFiles, moveDocFile, placeItems, canDownload, useAddPhotos, moveToPhotos, fromDrive, fromPhotos } from '@devflow/kit/files/attach'

export const FORMAT_ICON = { md: FileText, page: Globe, file: Paperclip }

/** Where a doc came from, for the "From" filter. Files kept in Google Drive count as Drive's; linked ones go by what kind of Google file they are. */
const ORIGINS = [
  { value: 'devflow', label: 'Written in DevFlow' }, { value: 'upload', label: 'Uploaded' }, { value: 'photos', label: 'Google Photos' },
  { value: 'drive', label: 'Google Drive' }, { value: 'docs', label: 'Google Docs' }, { value: 'sheets', label: 'Google Sheets' }, { value: 'slides', label: 'Google Slides' },
]
function originOf(d: Doc) {
  if (d.from) return d.from
  if (!d.file) return 'devflow'
  if (!d.file.linked) return d.file.store === 'drive' ? 'drive' : 'upload'
  const m = d.file.mime
  return m === 'application/vnd.google-apps.document' ? 'docs' : m === 'application/vnd.google-apps.spreadsheet' ? 'sheets' : m === 'application/vnd.google-apps.presentation' ? 'slides' : 'drive'
}

/** A project's docs, or with null those of every project and of none, as `scope` says. */
export function ProjectDocs({ project, scope = 'all' }: { project: Project | null; scope?: Scope }) {
  const projectId = project?.id ?? null
  const all = useRecords('doc', d => (projectId ? d.projectId === projectId : inScope(scope, d.projectId)), [projectId, scope])
  // In a project: what is in the open folder. On the page of every doc, all of them.
  const folders = useFolders(projectId)
  const here = project ? folders?.current ?? null : null
  // What a doc or note shows inside itself is part of it, not listed beside it.
  const notes = useRecords('note', n => (projectId ? n.projectId === projectId : inScope(scope, n.projectId)), [projectId, scope])
  const docs = useMemo(() => all && listedDocs(all, [...all, ...(notes ?? [])]).filter(d => !project || !folders || folders.placeOf(d) === (here?.id ?? null)), [all, notes, folders, project, here])
  const place: Place = { projectId, folderId: here?.id ?? null }
  const looked = useSources(projectId), listening = folders ? listeningAbove(folders.path, looked) : null
  const projects = useProjects()
  const me = useAccount()
  const columns = useMemo<TableColumn<Doc>[]>(() => {
    const all = docColumns(!project, me?.login)
    if (project || !isOn('projects')) return all
    const name = (d: Doc) => projects?.find(p => p.id === d.projectId)?.name
    const [title, type, ...rest] = all
    return [title, type, { id: 'project', header: 'Project', width: '10rem', card: 'meta', sortValue: name, searchValue: d => name(d) ?? '', cardCell: d => name(d) ?? <PutInProject inline type="doc" id={d.id} title={d.title} />, cell: d => name(d) ?? <PutInProject type="doc" id={d.id} title={d.title} /> }, ...rest]
  }, [project, projects, me?.login])
  // What was written first, then the files, each in its own order.
  const rows = useMemo(() => [...(docs ?? [])].sort((a, b) => Number(a.format === 'file') - Number(b.format === 'file') || a.order - b.order), [docs])
  // Listed even before there are any, so it's clear photos are told apart.
  const photos = !!useGoogle()?.services.includes('photos')
  const filters = useMemo<TableFilter<Doc>[]>(() => [
    { id: 'from', label: 'From', options: ORIGINS.filter(o => (o.value === 'photos' && photos) || rows.some(d => originOf(d) === o.value)), value: originOf },
    { id: 'kind', label: 'Kind', options: [{ value: 'written', label: 'Written' }, { value: 'file', label: 'Files' }], value: d => (d.format === 'file' ? 'file' : 'written') },
    { id: 'type', label: 'Type', options: [...new Set(rows.map(typeOf))].sort().map(v => ({ value: v, label: v })), value: typeOf },
    { id: 'by', label: 'Changed by', options: [...new Set(rows.map(d => personOf(d.updatedBy, me?.login)))].sort().map(v => ({ value: v, label: v })), value: d => personOf(d.updatedBy, me?.login) },
    { kind: 'date-range', id: 'updated', label: 'Changed', value: d => new Date(d.updatedAt) },
  ], [rows, photos, me?.login])
  const [over, setOver] = useState(false)
  const add = <div className="rows"><AddDoc project={project} folders={project ? folders : undefined} autoFocus={!docs?.length} /></div>
  const grid = project && folders && <FolderGrid view={folders} project={project} items={all ?? []} noun={['doc', 'docs']} moreOf={f => (listening && !looked?.has(f.id) ? undefined : sourceItems(f, looked))} />
  return (
    <div className="stack drop-zone" data-over={over || undefined}
      onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }} onDragLeave={() => setOver(false)}
      onDrop={e => { if (!e.dataTransfer.files.length) return; e.preventDefault(); setOver(false); attachFiles(place, [...e.dataTransfer.files]) }}>
      {!docs || (project && !folders) ? <Ghost><ProjectDocs project={project} scope={scope} /></Ghost> : <Ghost on={false}>{folders && <FolderPath view={folders} root="Docs" />}
        {!here && <WaitingBar looked={looked} here={p => (projectId ? p === projectId : inScope(scope, p))} />}
        <SourceBar at={listening} onDetails={() => { const f = folders?.path.find(x => x.id === listening?.link.link); if (f) openDetails(f, f.id) }} />{!docs.length ? <>
        {add}{grid}
        {!folders?.inside.length && <EmptyState art="docs" title={here ? `Nothing in ${here.name} yet` : 'No docs yet'}>{here ? 'Name a doc above or drop a file here.' : project ? 'Name a doc above or drop a file here.' : scope === 'project' ? 'Docs from your projects show up here.' : 'Name a doc above or drop a file here.'}</EmptyState>}
      </> : (
        <DataTable label="Docs" noun={['doc', 'docs']} data={rows} columns={columns} filters={filters} getRowId={d => d.id} searchPlaceholder={here ? `Find a doc in ${here.name}…` : 'Find a doc…'} persistKey={pageViewKey('docs', projectId)} pageKey={scope}
          downloadAll={project && folders ? as => void downloadPlaced(here?.name ?? `${project.name} docs`, { type: 'doc', items: all ?? [] }, folders.all, here ?? null, as) : undefined}
          savable bulkActions={some => itemBulkActions('doc', some, { project, folders, projects: projects ?? [] })} cardIcon={iconOf} defaultState={{ pageSize: 25 }} top={<>{add}{grid}</>} onRowOpen={d => navigate(openHref(d, !project))} rowDrag={project && folders?.all.length ? d => ({ type: DRAG_DOC, value: d.id }) : undefined} rowActions={d => <DocActions doc={d} project={project} folders={project ? folders : undefined} />} />
      )}</Ghost>}
    </div>
  )
}

/** What a doc is: its template, or for a file what kind of file. */
const typeOf = (d: Doc) => (d.format === 'file' && !d.file?.written ? /\.([a-z0-9]{1,8})$/i.exec(d.file?.name ?? '')?.[1]?.toUpperCase() ?? 'File' : (d.file?.written ?? d.format) === 'page' ? 'Web page' : d.template === 'blank' ? 'Doc' : TEMPLATES[d.template].label)
/** A file leads with what it is, as it does in Drive; docs and pages with DevFlow's own icons. */
const iconOf = (d: Doc) => {
  if (d.format !== 'file' || !d.file) return { icon: React.createElement(FORMAT_ICON[d.format], { size: 18 }), tone: d.format === 'page' ? 'violet' as const : 'accent' as const }
  const kind = kindOf({ mimeType: d.file.mime, name: d.file.name })
  return { icon: <Thumb picture={docPicture(d)} icon={<kind.icon size={18} />} />, tone: kind.tone }
}
/** A project's docs open in the project; on the page of all docs they open in place, beside every doc it lists. */
const openHref = (d: Doc, all: boolean) => (all ? `inbox/docs/${d.id}` : placeHref(d.projectId, 'docs', d.id))
const docColumns = (all: boolean, me?: string): TableColumn<Doc>[] => [
  { id: 'title', header: 'Doc', hideable: false, card: 'title', sortValue: d => d.title, searchValue: d => `${d.title} ${d.file?.name ?? ''}`,
    cell: d => <a className="cell-open" href={href(openHref(d, all))} aria-label={`Open ${d.title}`}>
      <Thumb picture={docPicture(d)} icon={React.createElement(FORMAT_ICON[d.format], { size: 15, className: 'faint' })} />
      <span className="cell-name" title={d.title}>{d.title}</span><StoreMark doc={d} className="faint" /><SourceMark id={d.id} /></a> },
  { id: 'type', header: 'Type', width: '8rem', card: 'subtitle', sortValue: typeOf, cell: typeOf },
  { id: 'size', header: 'Size', width: '6rem', align: 'end', card: 'meta', cardCell: d => d.file && d.file.size > 0 && fileSize(d.file.size), sortValue: d => d.file?.size, cell: d => (d.file ? fileSize(d.file.size) : <span className="faint">—</span>) },
  { id: 'by', header: 'Changed by', width: '9rem', card: 'meta', sortValue: d => personOf(d.updatedBy, me),
    // Your own name on every card says nothing; an agent's or a teammate's does.
    cardCell: d => { const who = personOf(d.updatedBy, me); return who !== 'You' && who }, cell: d => personOf(d.updatedBy, me) },
  { id: 'updated', header: 'Changed', width: '8rem', align: 'end', card: 'meta', sortValue: d => new Date(d.updatedAt), cell: d => <span className="muted">{ago(d.updatedAt)}</span> },
]

function DocActions({ doc, project, folders }: { doc: Doc; project?: Project | null; folders?: FolderView }) {
  const google = useGoogle(), listens = sourceItems(doc, useLooked(s => s.looked))
  const more = (v: string) => {
    if (listens?.run(v)) return
    if (v === 'folder' && project && folders) { moveToFolder({ type: 'doc', id: doc.id, title: doc.title, folderId: folders.placeOf(doc) }, project, folders.all); return }
    if (v === 'to-photos') { void moveToPhotos(doc); return }
    if (v === 'to-drive' || v === 'to-github') { moveDocFile(doc, v === 'to-drive' ? 'drive' : 'github'); return }
    if (v === 'edit') navigate(placeHref(doc.projectId, 'docs', doc.id), { edit: '1' })
    else if (v === 'copy') navigator.clipboard.writeText(doc.title).then(() => useUi.getState().toast({ text: 'Copied the title' }))
    else if (v === 'locate') copyLocation('doc', doc.id)
    else if (pickedFormat(v) !== null) void downloadRecords({ type: 'doc', items: [doc] }, pickedFormat(v)!)
    else act('doc.delete', { id: doc.id })
  }
  return <>
    <Menu label={`More for “${doc.title}”`} placement="bottom-end" onPick={more} items={[
      ...(doc.format === 'file' ? [] : [{ value: 'edit', label: 'Edit', icon: <Pencil size={14} /> }]),
      { value: 'copy', label: 'Copy title', icon: <Copy size={14} /> },
      { value: 'locate', label: 'Copy location for AI', icon: <MapPin size={14} /> },
      ...(canDownload(doc) ? [recordDownload({ type: 'doc', items: [doc] })] : []),
      ...(project && folders?.all.length ? [folderItem] : []),
      ...(listens?.items ?? []),
      ...placeItems(doc, google),
      'divider',
      { value: 'trash', label: doc.file?.linked ? 'Take out of the project' : 'Move to Trash', icon: <Trash2 size={14} />, danger: true },
    ]} trigger={p => <IconButton small label={`More for “${doc.title}”`} {...p}><MoreHorizontal size={16} /></IconButton>} />
  </>
}

/**
 * Attach files: from this computer, into the GitHub backup, Google Drive or Google Photos, or picked in Drive or Photos.
 * Without Google connected it is a plain file picker into the backup.
 */
function AttachFiles({ place }: { place: Place }) {
  const google = useGoogle()
  const input = React.useRef<HTMLInputElement>(null)
  const target = React.useRef<FileStore | undefined>(undefined)
  const addPhotos = useAddPhotos(place)
  const drive = !!google?.services.includes('drive'), photos = !!google?.services.includes('photos')
  const picker = <input ref={input} type="file" multiple className="visually-hidden" onChange={e => { attachFiles(place, [...(e.target.files ?? [])], target.current); e.target.value = '' }} />
  const listen = isOn('docs.sources')
  const add = () => openAdd(typeof place === 'object' && place ? place : { projectId: place, folderId: null })
  if (!drive && !photos) return <>
    <label className="option-toggle"><Upload size={13} />Attach files{picker}</label>
    {listen && <button type="button" className="option-toggle" onClick={add}><FolderSync size={13} />Listen to files and folders</button>}
  </>
  const pick = (v: string) => {
    if (v === 'photos') { void fromPhotos(place); return }
    if (v === 'into-photos') { void addPhotos.choose(); return }
    if (v === 'from-drive') { fromDrive(place); return }
    if (v === 'listen') { add(); return }
    target.current = v as FileStore
    input.current?.click()
  }
  return <>
    {picker}{addPhotos.picker}
    <Menu label="Attach files" onPick={pick} items={[
      { heading: 'From this computer' },
      { value: 'github', label: 'Into the GitHub backup', icon: <Github size={14} /> },
      ...(drive ? [{ value: 'drive', label: 'Into Google Drive', icon: <HardDrive size={14} /> }] : []),
      ...(photos ? [{ value: 'into-photos', label: 'Into Google Photos', icon: <Image size={14} /> }] : []),
      ...(listen ? [{ value: 'listen', label: 'Files and folders to listen to…', icon: <FolderSync size={14} /> }] : []),
      'divider', { heading: 'Pick one from' },
      ...(drive ? [{ value: 'from-drive', label: 'Google Drive…', icon: <HardDrive size={14} /> }] : []),
      ...(photos ? [{ value: 'photos', label: 'Google Photos…', icon: <Image size={14} /> }] : []),
    ]} trigger={p => <button type="button" className="option-toggle" {...p}><Upload size={13} />Attach files<ChevronDown size={12} /></button>} />
  </>
}

/** The add line of a docs page, like the one for tasks: a name, with template and format under it. Opens the new doc to write in. */
function AddDoc({ project, folders, autoFocus }: { project: Project | null; /** The project's folders: a new doc goes in the open one. */ folders?: FolderView; autoFocus?: boolean }) {
  const projects = useProjects()
  const [template, setTemplate] = useState<Template>('plan')
  const [format, setFormat] = useState<'md' | 'page'>('md')
  const [title, setTitle] = useState('')
  const [into, setInto] = useState<string | null>(null)
  const [busy, run] = useBusy()
  const home = project ?? projects?.find(p => p.id === into) ?? null
  const name = title.trim() || (template === 'blank' ? 'Untitled' : home ? `${home.name}: ${TEMPLATES[template].label.toLowerCase()}` : TEMPLATES[template].label)
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    run(async () => {
      const doc = await act('doc.create', { projectId: home?.id ?? null, ...(project && folders?.current ? { folderId: folders.current.id } : {}), title: name, template: format === 'page' ? 'blank' : template, format, body: format === 'page' ? pageStarter(name) : starter(template) }, { quiet: true })
      if (doc) navigate(placeHref(doc.projectId, 'docs', doc.id), { edit: '1' })
    })
  }
  return (
    <form className="quick-add add-task" onSubmit={submit}>
      <div className="add-task-line">
        <span className="quick-add-plus" aria-hidden>+</span>
        <input className="input bare" value={title} onChange={e => setTitle(e.target.value)} placeholder="Name a new doc…" aria-label="Name of the new doc" title={`Without a name it’s called “${name}”`} autoFocus={autoFocus} />
        <Button small type="submit" variant={title.trim() ? 'primary' : undefined} loading={busy}>Create doc</Button>
      </div>
      <div className="task-options">
        {format === 'md' && <TemplatePicker value={template} onChange={setTemplate} />}
        <Select size="s" searchable={false} icon={React.createElement(FORMAT_ICON[format], { size: 13 })} label="Format" value={format} onChange={v => v && setFormat(v)} options={[
          { value: 'md', label: 'Markdown', description: 'Written docs, with diagrams and tasks' },
          { value: 'page', label: 'Web page', description: 'HTML, CSS and JavaScript, sandboxed' },
        ]} />
        {!project && !!projects?.length && <Select size="s" icon={<FolderKanban size={13} />} label="Project" prefix={into ? undefined : 'Project'} allowEmpty="Unsorted" value={into}
          options={projectOptions(projects)} onChange={setInto} />}
        <AttachFiles place={{ projectId: home?.id ?? null, folderId: project ? folders?.current?.id ?? null : null }} />
        {project && folders && <NewFolderButton project={project} view={folders} />}
      </div>
    </form>
  )
}
