import React, { useMemo, useState } from 'react'
import { BookText, Copy, ChevronDown, FolderSync, HardDrive, Github, Image, FileText, Globe, FolderKanban, MapPin, MoreHorizontal, Paperclip, Pencil, Trash2, Upload } from 'lucide-react'
import { bytesToBase64 } from '../../core/github/client'
import { erdFence } from '../../core/erd/block'
import { pageStarter, starter, TEMPLATES, type Template } from '../../core/docs/templates'
import { MAX_FILE_BYTES, MAX_MEDIA_BYTES } from '../../core/actions/entities'
import { compressMedia, isMediaFile } from '../../core/media/compress'
import { driveDownload, photosAdd } from '../../core/google/api'
import { bytesOf, moveFile, trashDriveCopy, uploadToDrive } from '../../core/google/files'
import { getFileStore, type FileStore } from '../../core/google/fileStore'
import { pickFromPhotos } from '../../core/google/photos'
import { canSave } from '../../core/google/save'
import { kindOf } from '../google/Files'
import { pickFromDrive } from '../google/PickDrive'
import { connectServices, useGoogle } from '../../app/google'
import { openForm } from '../../app/FormDialog'
import { addsPhotos, getGoogle, type GoogleAccount, type GoogleError } from '../../core/google/auth'
import { type Doc, type Project } from '../../core/model/schemas'
import { act, copyLocation, inScope, placeHref, type Scope, useBusy, useProjects, useRecords } from '../../app/hooks'
import { SourceBar } from './sources/ui/SourceBar'
import { sourceItems, SourceMark } from './sources/ui/items'
import { openAdd, openDetails } from './sources/ui/open'
import { listeningAbove, useLooked, useSources } from './sources/ui/store'
import { downloadPlaced, downloadRecords } from '../../app/downloads'
import { pickedFormat, recordDownload } from '../../app/formats'
import { ago, fileSize, personOf, useAuth } from '../../app/format'
import { listedDocs } from '../../core/docs/embedded'
import { href, navigate } from '../../app/router'
import { Thumb, docPicture } from '../../app/Thumb'
import { PutInProject } from '../projects/PutInProject'
import { StoreMark } from './StoreMark'
import { TemplatePicker } from './TemplatePicker'
import { useUi } from '../../app/state'
import { webPicture } from '../../core/media/picture'
import { backUpFiles, Sending } from '../../app/uploads'
import { Button, DataTable, EmptyState, Ghost, IconButton, Menu, Select, pageViewKey, type TableColumn, type TableFilter } from '../../ui'
import { projectOptions } from '../../app/options'
import { itemBulkActions } from '../folders/bulk'
import { DRAG_DOC, FolderGrid, FolderPath, moveItem as folderItem, moveToFolder, NewFolderButton, useFolders, type FolderView } from '../folders/Folders'

export const FORMAT_ICON = { md: FileText, page: Globe, file: Paperclip }

/** Where new docs go: a project (or none), and in a project maybe one of its folders. */
export type Place = string | null | { projectId: string | null; folderId: string | null }
const placeOf = (p: Place) => (p !== null && typeof p === 'object' ? p : { projectId: p, folderId: null })

/** Files dropped or picked. Markdown and HTML become docs you can edit; everything else is kept as a file and shown when it can be. Returns the files kept. */
export async function attachFiles(place: Place, files: File[], to?: FileStore, from?: 'photos', sendings?: Sending[], photoIds?: string[], opts: { /** Put in a doc or note, where it is shown: kept as a file even when it is Markdown, and not listed by itself. */ embed?: boolean } = {}): Promise<Doc[]> {
  const toast = useUi.getState().toast
  const { projectId, folderId } = placeOf(place)
  const inFolder = projectId && folderId ? { folderId } : {}
  // All of them are listed at once, the later ones waiting their turn.
  const rows = sendings ?? files.map(f => new Sending(f.name, f.size))
  // Already added to Google Photos: kept there, and the backup only says so.
  const store = photoIds ? 'photos' : to ?? await getFileStore()
  const attached: { doc: Doc; row: Sending }[] = []
  const kept: Doc[] = []
  for (const [i, f] of files.entries()) {
    const row = rows[i]
    let waits = false
    try {
      row.signal.throwIfAborted()
      const writable = /\.(md|markdown)$/i.test(f.name) ? 'md' : /\.html?$/i.test(f.name) ? 'page' : /\.erd$/i.test(f.name) ? 'erd' : null
      if (writable && !opts.embed && f.size <= 2 * 1024 * 1024) {
        await act('doc.create', { projectId, ...inFolder, title: f.name.replace(/\.[^.]+$/, ''), format: writable === 'erd' ? 'md' : writable, template: 'blank', body: writable === 'erd' ? `${erdFence({ text: await f.text(), places: {} })}\n` : await f.text() })
        continue
      }
      let file = f
      if (isMediaFile(f)) {
        // Everything attached goes to GitHub or Drive, so audio and video are made small first.
        if (f.size > 1024 * 1024 * 1024) { toast({ text: `${f.name} is ${fileSize(f.size)}, too big to compress here.`, tone: 'error' }); continue }
        row.to('compressing')
        const result = await compressMedia(f, MAX_MEDIA_BYTES, row.progress, row.signal)
        file = result.file
        if (file.size > MAX_MEDIA_BYTES) {
          toast({ text: result.compressed
            ? `${f.name} is still ${fileSize(file.size)}. The most is 20 MB.`
            : `${f.name} wasn’t attached: ${result.problem ?? 'too big'}. The most is 20 MB.`, tone: 'error' })
          continue
        }
        if (result.compressed) toast({ text: `${f.name}: ${fileSize(f.size)} → ${fileSize(file.size)}` })
      } else if (f.size > (store === 'github' ? MAX_FILE_BYTES : MAX_MEDIA_BYTES)) { toast({ text: photoIds ? `${f.name} is in Google Photos. Over 20 MB, so it can’t be shown here.` : store === 'drive' ? `${f.name} is ${fileSize(f.size)}. The most is 20 MB.` : `${f.name} is ${fileSize(f.size)}. The most is 5 MB, or 20 MB in Google Drive.`, tone: 'error' }); continue }
      const bytes = new Uint8Array(await file.arrayBuffer())
      const mime = file.type || 'application/octet-stream'
      if (store === 'drive') row.to('drive', file.size)
      const driveId = store === 'drive' ? await uploadToDrive(projectId, { name: file.name, mime, bytes }, row.watch) : undefined
      row.to('saving', file.size)
      const doc = await act<Doc>('doc.attach', { projectId, ...inFolder, name: file.name, mime, data: bytesToBase64(bytes), ...(driveId ? { store, driveId } : photoIds ? { store, photosId: photoIds[i] } : {}), ...(from ? { from } : {}), ...(opts.embed ? { embed: true } : {}) })
      if (doc) kept.push(doc)
      if (doc && store === 'github') { attached.push({ doc, row }); waits = true; row.to('backup') }
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') toast({ text: `Stopped ${f.name}` })
      else toast({ text: `${f.name} couldn’t be attached: ${(e as Error)?.message ?? e}`, tone: 'error' })
    } finally { if (!waits) row.done() }
  }
  // They are on this computer and can be shown: nobody has to wait for GitHub. The corner says how far that is.
  void backUpFiles(attached).catch(e => console.warn('[DevFlow] backup:', (e as Error).message))
  return kept
}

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
  const me = useAuth()
  const columns = useMemo<TableColumn<Doc>[]>(() => {
    const all = docColumns(!project, me?.login)
    if (project) return all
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

/** Move a doc or an attached file between the GitHub backup and Google Drive. */
export function moveDocFile(doc: Doc, to: FileStore) {
  if (doc.format === 'file' || to !== 'drive') return void move(doc, to)
  openForm({
    title: `Move “${doc.title}” to Google Drive?`, submitLabel: 'Move to Google Drive', fields: [],
    description: 'It can’t be edited in DevFlow until you move it back.',
    onSubmit: async () => { await move(doc, to) },
  })
}
/** The menu items that put it somewhere else: moved to or from Drive, and a photo or video to Google Photos. */
export const placeItems = (doc: Doc, google: GoogleAccount | null | undefined) => doc.file?.linked ? [] : [
  ...moveItem(doc, google),
  ...(google?.services.includes('photos') && doc.file && doc.file.store !== 'photos' && forPhotos(doc.file.mime) ? [{ value: 'to-photos', label: 'Move to Google Photos', icon: <Image size={14} /> }] : []),
]
const moveItem = (doc: Doc, google: GoogleAccount | null | undefined) => {
  const drive = !!google?.services.includes('drive'), away = (doc.file?.store ?? 'github') !== 'github'
  return [
    ...(drive && doc.file?.store !== 'drive' ? [{ value: 'to-drive', label: 'Move to Google Drive', icon: <HardDrive size={14} /> }] : []),
    ...(away && (drive || doc.file?.store === 'photos') ? [{ value: 'to-github', label: doc.file?.written ? 'Move back into DevFlow' : 'Move into the GitHub backup', icon: <Github size={14} /> }] : []),
  ]
}
async function move(doc: Doc, to: FileStore) {
  const toast = useUi.getState().toast
  try {
    toast({ text: to === 'drive' ? `Moving ${doc.title} to Google Drive…` : `Moving ${doc.title} ${doc.file?.written ? 'back into DevFlow' : 'into the GitHub backup'}…` })
    const old = doc.file?.driveId
    const moved = await moveFile(doc, to)
    const r = await act('doc.store', moved)
    if (r && to === 'github' && old) await trashDriveCopy(old)
    if (!r && moved.driveId) await trashDriveCopy(moved.driveId) // it stayed here: no stray copy
  } catch (e) { toast({ text: `${doc.title} wasn’t moved: ${(e as Error).message}`, tone: 'error' }) }
}

/** A linked Google form or map has no file to save. */
export const canDownload = (doc: Doc) => !doc.file?.linked || canSave({ mimeType: doc.file.mime })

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
  const add = () => openAdd(typeof place === 'object' && place ? place : { projectId: place, folderId: null })
  if (!drive && !photos) return <>
    <label className="option-toggle"><Upload size={13} />Attach files{picker}</label>
    <button type="button" className="option-toggle" onClick={add}><FolderSync size={13} />Listen to files and folders</button>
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
      { value: 'listen', label: 'Files and folders to listen to…', icon: <FolderSync size={14} /> },
      'divider', { heading: 'Pick one from' },
      ...(drive ? [{ value: 'from-drive', label: 'Google Drive…', icon: <HardDrive size={14} /> }] : []),
      ...(photos ? [{ value: 'photos', label: 'Google Photos…', icon: <Image size={14} /> }] : []),
    ]} trigger={p => <button type="button" className="option-toggle" {...p}><Upload size={13} />Attach files<ChevronDown size={12} /></button>} />
  </>
}

/** What Google Photos takes: pictures and videos, but not drawings. */
export const forPhotos = (mime: string) => /^(image|video)\//.test(mime) && mime !== 'image/svg+xml'
/** Adding to Google Photos is a permission of its own, asked for the first time. Call it from a click. */
const mayAddPhotos = async () => addsPhotos(await getGoogle()) || connectServices(['photos'], { addPhotos: true })

/**
 * Photos and videos from this computer, into Google Photos and among the docs. Draw `picker` and call `choose` from a click.
 * `one`: a single picture or video for a doc being written, handed to `onAdded`.
 */
export function useAddPhotos(place: Place, one?: { accept: string; onAdded: (doc: Doc) => void }) {
  const input = React.useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const picker = <input ref={input} type="file" multiple={!one} hidden={!!one} accept={one?.accept ?? 'image/*,video/*'} aria-label="Photos to add to Google Photos" className="visually-hidden" tabIndex={-1}
    onChange={async e => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (!files.length) return
      setBusy(true)
      const [made] = await toPhotos(place, files, !!one).finally(() => setBusy(false))
      if (made) one?.onAdded(made) }} />
  const choose = async () => {
    const had = addsPhotos(await getGoogle())
    if (!had && !(await mayAddPhotos())) return
    // Chrome opens a file window only right after a click, and Google's window may have come in between.
    if (had || navigator.userActivation?.isActive) input.current?.click()
    else useUi.getState().toast({ text: 'Google Photos is ready. Choose it again.' })
  }
  return { picker, choose, busy }
}

/** Google Photos gets each file as it is. `forDoc`: the copy kept here is one a doc can show (a HEIC as WebP, a huge one smaller). */
async function toPhotos(place: Place, files: File[], forDoc = false): Promise<Doc[]> {
  const toast = useUi.getState().toast
  const rows = files.map(f => new Sending(f.name, f.size))
  const added: File[] = [], going: Sending[] = [], ids: string[] = []
  for (const [i, f] of files.entries()) {
    const row = rows[i]
    try {
      row.to('photos')
      if (!forPhotos(f.type)) throw new Error('Google Photos takes only photos and videos')
      const shown = forDoc && f.type.startsWith('image/') ? await webPicture(f, MAX_FILE_BYTES) : f
      const item = await photosAdd({ name: f.name, mime: f.type, bytes: new Uint8Array(await f.arrayBuffer()) }, row.watch)
      added.push(shown); going.push(row); ids.push(item.id)
      row.to('waiting')
    } catch (e) {
      if (!going.includes(row)) row.done()
      if ((e as Error).name === 'AbortError') { toast({ text: `Stopped ${f.name}` }); continue }
      // Not about this photo: the others would fail the same way.
      if (['setup', 'reconnect', 'not_connected'].includes((e as GoogleError).code)) { toast({ text: (e as Error).message, tone: 'error' }); break }
      toast({ text: `${f.name} wasn’t added to Google Photos: ${(e as Error).message}`, tone: 'error' })
    }
  }
  for (const row of rows) if (!going.includes(row)) row.done() // those after one that stopped them all
  if (!added.length) return []
  toast({ text: added.length === 1 ? `Added ${added[0].name} to Google Photos` : `Added ${added.length} files to Google Photos` })
  return attachFiles(place, added, undefined, 'photos', going, ids, { embed: forDoc })
}

/** A photo or video that is already here, moved to Google Photos: it still shows here, but the backup or Drive no longer holds it. */
export async function moveToPhotos(doc: Doc) {
  const toast = useUi.getState().toast
  let row: Sending | undefined
  try {
    if (!(await mayAddPhotos())) return
    row = new Sending(doc.title, doc.file!.size)
    row.to('photos')
    const item = await photosAdd({ name: doc.file!.name, mime: doc.file!.mime, bytes: await bytesOf(doc) }, row.watch)
    const r = await act('doc.store', { id: doc.id, store: 'photos', photosId: item.id })
    if (r && doc.file!.driveId) await trashDriveCopy(doc.file!.driveId)
  } catch (e) {
    if ((e as Error).name === 'AbortError') toast({ text: `Stopped ${doc.title}` })
    else toast({ text: `${doc.title} wasn’t moved: ${(e as Error).message}`, tone: 'error' })
  } finally { row?.done() }
}

/** A file picked in Google Drive, copied to where new files go. The one in Drive stays as it is. */
function fromDrive(place: Place) {
  pickFromDrive('file', async f => {
    const size = Number(f.size ?? 0), row = new Sending(f.name, size)
    try {
      if (size > 1024 * 1024 * 1024) throw new Error(`it is ${fileSize(size)}, too big to bring in here`)
      row.to('fetching')
      const file = new File([await driveDownload(f.id) as BlobPart], f.name, { type: f.mimeType })
      row.done()
      await attachFiles(place, [file])
    } catch (e) { row.done(); useUi.getState().toast({ text: `${f.name} wasn’t attached: ${(e as Error).message}`, tone: 'error' }) }
  })
}

/** Photos and videos picked in Google Photos, attached where new files go. */
export async function fromPhotos(place: Place) {
  const toast = useUi.getState().toast
  try {
    toast({ text: 'Pick in the Google Photos tab, then press Done.' })
    let row: Sending | undefined
    const files = await pickFromPhotos({ onProgress: (done, total) => {
      if (!total) return
      if (!row) { row = new Sending(total === 1 ? '1 photo or video' : `${total} photos and videos`); row.to('fetching') }
      row.progress(done / total)
    } }).finally(() => row?.done())
    if (!files.length) return
    await attachFiles(place, files, undefined, 'photos')
  } catch (e) {
    toast({ text: (e as Error).message, tone: (e as { code?: string }).code === 'cancelled' ? undefined : 'error' })
  }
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
      const doc = await act<Doc>('doc.create', { projectId: home?.id ?? null, ...(project && folders?.current ? { folderId: folders.current.id } : {}), title: name, template: format === 'page' ? 'blank' : template, format, body: format === 'page' ? pageStarter(name) : starter(template) }, { quiet: true })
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
