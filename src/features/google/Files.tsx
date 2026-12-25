import React, { useMemo, useRef, useState } from 'react'
import { ClipboardList, ArrowUpRight, ChevronRight, Download, File, FileImage, FileInput, FolderKanban, FileSpreadsheet, FileText, FileVideo, Folder, FolderInput, FolderPlus, HardDrive, MapPin, MoreHorizontal, Pencil, Plus, Presentation, RotateCcw, Star, TextCursorInput, Trash2, Upload, type LucideIcon } from 'lucide-react'
import { DRIVE_TYPE, OFFICE_TYPE, driveBrowse, driveExport, drivePath, driveUpload, type DriveFile, type DriveView } from '../../core/google/api'
import { canSave, FORM } from '../../core/google/save'
import { seesWholeDrive, type GoogleAccount } from '../../core/google/auth'
import type { GoogleService } from '../../core/google/config'
import { confirmAction, openForm } from '../../app/FormDialog'
import { downloadDrive, downloadDriveList } from '../../app/downloads'
import { downloadItem, driveFormats, pickedFormat } from '../../app/formats'
import { ago, fileSize, todayIso } from '../../app/format'
import { googleAct, touch, useGoogleData, useGooglePages } from '../../app/google'
import { GOOGLE } from '../../app/nav'
import { href, navigate, setParam, useRoute } from '../../app/router'
import { Page } from '../../app/Shell'
import { keysNow, useCommands } from '../../app/shortcuts'
import { useUi } from '../../app/state'
import { Sending } from '../../app/uploads'
import { Button, DataTable, Ghost, IconButton, Menu, Segmented, TabNav, WindowForm, openWindow, type BulkAction, type CardTone, type TableColumn } from '../../ui'
import { FilePage } from './FilePage'
import { AgentNote, Connect, Reload, Trouble } from './Google'
import { editorUrl, mayEdit } from './GoogleEditor'
import { DRIVE } from './samples'
import { pickProject, useFilePlaces, type FilePlace } from './links-ui'
import { act, copyGoogleLocation, placeHref } from '../../app/hooks'
import type { Doc } from '../../core/model/schemas'

type Service = 'drive' | 'docs'
const MAX_UPLOAD = 100 * 1024 * 1024
export const isFolder = (f: DriveFile) => f.mimeType === DRIVE_TYPE.folder

/** Google's own small copy of a picture. Its address runs out after a few hours: then the icon stands in. */
function DriveThumb({ file, icon }: { file: DriveFile; icon: React.ReactNode }) {
  const [gone, setGone] = useState<string | null>(null), src = file.mimeType.startsWith('image/') && file.thumbnailLink !== gone ? file.thumbnailLink : undefined
  return <span className="thumb" aria-hidden="true">{src ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setGone(src)} /> : icon}</span>
}

/** What a file is, in the words people use, with its icon and the colour people know it by. */
export function kindOf(f: Pick<DriveFile, 'mimeType' | 'name'>): { label: string; icon: LucideIcon; tone?: CardTone } {
  const m = f.mimeType
  if (m === DRIVE_TYPE.folder) return { label: 'Folder', icon: Folder, tone: 'accent' }
  if (m === DRIVE_TYPE.doc) return { label: 'Google Doc', icon: FileText, tone: 'blue' }
  if (m === DRIVE_TYPE.sheet) return { label: 'Google Sheet', icon: FileSpreadsheet, tone: 'green' }
  if (m === DRIVE_TYPE.slides) return { label: 'Google Slides', icon: Presentation, tone: 'amber' }
  if (m === FORM) return { label: 'Google Form', icon: ClipboardList, tone: 'violet' }
  if (m.startsWith('application/vnd.google-apps.')) return { label: 'Google file', icon: File }
  if (OFFICE_TYPE.doc.includes(m)) return { label: 'Word document', icon: FileText, tone: 'blue' }
  if (OFFICE_TYPE.sheet.includes(m)) return { label: 'Excel sheet', icon: FileSpreadsheet, tone: 'green' }
  if (OFFICE_TYPE.slides.includes(m)) return { label: 'PowerPoint', icon: Presentation, tone: 'amber' }
  if (m.startsWith('image/')) return { label: 'Image', icon: FileImage, tone: 'violet' }
  if (m.startsWith('video/')) return { label: 'Video', icon: FileVideo, tone: 'violet' }
  if (m === 'application/pdf') return { label: 'PDF', icon: FileText, tone: 'red' }
  if (/spreadsheet|excel|csv/.test(m)) return { label: 'Spreadsheet', icon: FileSpreadsheet, tone: 'green' }
  const ext = /\.([a-z0-9]{1,8})$/i.exec(f.name)?.[1]
  return { label: ext ? ext.toUpperCase() : 'File', icon: /^text\/|word|document/.test(m) ? FileText : File }
}

const VIEWS: { id: DriveView; label: string; whole?: boolean }[] = [
  { id: 'folder', label: 'My Drive' }, { id: 'recent', label: 'Recent' }, { id: 'starred', label: 'Starred' },
  { id: 'shared', label: 'Shared with me', whole: true }, { id: 'trash', label: 'Trash' },
]
/** What each kind covers: Google's own files, and the Office files Google opens in the same editor. */
const DOC_KINDS = { docs: [DRIVE_TYPE.doc, ...OFFICE_TYPE.doc], sheets: [DRIVE_TYPE.sheet, ...OFFICE_TYPE.sheet], slides: [DRIVE_TYPE.slides, ...OFFICE_TYPE.slides] }
const DOC_TYPES = { all: Object.values(DOC_KINDS).flat(), ...DOC_KINDS }

const EMPTY: Record<DriveView, { title: string; body?: string }> = {
  folder: { title: 'This folder is empty', body: 'Drop files here, or use New.' }, recent: { title: 'No files yet' },
  starred: { title: 'Nothing is starred', body: 'Star a file from its menu to find it here.' }, shared: { title: 'Nobody has shared anything with you' },
  trash: { title: 'The trash is empty', body: 'Files stay here for 30 days, then Google deletes them for good.' },
}

/**
 * Google Drive, and Google Docs and Sheets: the same files, as folders or as a list of documents.
 * #/google/drive/<folder>, ?view=recent|starred|shared|trash, ?q=<search>; #/google/<service>/file/<id> opens one.
 */
export function Files({ service, google }: { service: Service; google: GoogleAccount }) {
  const { path, params } = useRoute()
  if (path[2] === 'file' && path[3]) return <FilePage key={path[3]} id={path[3]} service={service} google={google} />
  return <FileList service={service} google={google} folder={path[2] ?? 'root'} view={(service === 'docs' ? 'recent' : (params.get('view') as DriveView | null) ?? 'folder')} text={params.get('q') ?? ''} />
}

/** A new folder, Google Doc or Sheet, by its name; a doc opens once it is made. */
export function newGoogleFile(what: 'folder' | 'sheet' | 'doc', service: GoogleService = 'docs', here = 'root') {
  const [title, action] = what === 'folder' ? ['New folder', 'drive.folder'] : what === 'sheet' ? ['New Google Sheet', 'sheets.create'] : ['New Google Doc', 'docs.create']
  openForm({
    title, submitLabel: `Create ${what}`, fields: [{ key: 'name', label: 'Name', required: true }],
    onSubmit: async ({ name }) => {
      const made = await googleAct(action, what === 'folder' ? { name, folderId: here } : { title: name }, { quiet: true })
      if (!made) return 'It wasn’t created.'
      if (what === 'folder') return
      const id = made.documentId ?? made.spreadsheetId
      if (here !== 'root') await googleAct('drive.move', { fileId: id, folderId: here }, { quiet: true })
      navigate(`google/${service}/file/${id}`)
    },
  })
}

const openFile = (service: GoogleService, f: DriveFile) => (isFolder(f) ? navigate(`google/drive/${f.id}`) : navigate(`google/${service}/file/${f.id}`))

function FileList({ service, google, folder, view, text }: { service: Service; google: GoogleAccount; folder: string; view: DriveView; text: string }) {
  const nav = GOOGLE.find(n => n.path === `google/${service}`)!
  const whole = seesWholeDrive(google)
  const [type, setType] = useState<keyof typeof DOC_TYPES>('all')
  const types = service === 'docs' ? DOC_TYPES[type] : undefined
  const pageOf = (page?: string) => driveBrowse(service, { view, folder, text, types, page }).then(r => ({ items: r.files, next: r.nextPageToken }))
  const list = useGooglePages<DriveFile>('files', `${whole}:${service}:${view}:${folder}:${type}:${text}`, pageOf)
  const inFolder = view === 'folder' && folder !== 'root'
  const trail = useGoogleData('files', inFolder ? `path:${folder}` : null, () => drivePath(service, folder))
  const [over, setOver] = useState(false)
  const upload = useRef<HTMLInputElement>(null)
  const here = view === 'folder' ? folder : 'root'

  const send = async (files: File[]) => {
    const toast = useUi.getState().toast
    let done = 0
    const rows = files.map(f => new Sending(f.name, f.size))
    for (const [i, f] of files.entries()) {
      const row = rows[i]
      if (f.size > MAX_UPLOAD) { row.done(); toast({ text: `${f.name} is ${fileSize(f.size)}. Files can be up to ${fileSize(MAX_UPLOAD)} here.`, tone: 'error' }); continue }
      try { row.to('drive'); await driveUpload('drive', { name: f.name, mime: f.type || 'application/octet-stream', bytes: new Uint8Array(await f.arrayBuffer()), folder: here }, row.watch); done++ }
      catch (e) { if ((e as Error).name === 'AbortError') toast({ text: `Stopped ${f.name}` }); else toast({ text: `${f.name} wasn’t uploaded: ${(e as Error).message}`, tone: 'error' }) }
      finally { row.done() }
    }
    if (done) { touch('files'); toast({ text: done === 1 ? 'Uploaded 1 file' : `Uploaded ${done} files` }) }
  }
  const create = (what: string) => {
    if (what === 'upload') { upload.current?.click(); return }
    newGoogleFile(what as 'folder' | 'sheet' | 'doc', service, here)
  }
  useCommands({ 'files.refresh': list.reload, ...(service === 'drive' ? { 'files.folder': () => create('folder'), 'files.upload': () => create('upload') } : {}) })
  const docsOn = google.services.includes('docs')
  const items = [
    ...(service === 'drive' ? [{ value: 'upload', label: 'Upload files', icon: <Upload size={14} /> }, { value: 'folder', label: 'Folder', icon: <FolderPlus size={14} /> }] : []),
    ...(docsOn ? [...(service === 'drive' ? ['divider' as const] : []), { value: 'doc', label: 'Google Doc', icon: <FileText size={14} /> }, { value: 'sheet', label: 'Google Sheet', icon: <FileSpreadsheet size={14} /> }] : []),
  ]
  const places = useFilePlaces()
  const columns = useMemo<TableColumn<DriveFile>[]>(() => [
    { id: 'name', header: 'Name', hideable: false, card: 'title', sortValue: f => f.name, cell: f => {
      const Icon = kindOf(f).icon
      return <a className="cell-open" href={href(isFolder(f) ? `google/drive/${f.id}` : `google/${service}/file/${f.id}`)}><DriveThumb file={f} icon={<Icon size={16} className={isFolder(f) ? 'g-folder' : 'faint'} />} /><span className="g-name">{f.name}</span>{f.starred && <Star size={12} className="g-star" fill="currentColor" aria-label="Starred" />}</a>
    } },
    { id: 'kind', header: 'Type', width: '8rem', card: 'subtitle', sortValue: f => kindOf(f).label, cell: f => <span className="muted">{kindOf(f).label}</span> },
    ...(whole ? [{ id: 'owner', header: 'Owner', width: '9rem', card: 'meta' as const, cardCell: (f: DriveFile) => !f.ownedByMe && f.owners?.[0]?.displayName, sortValue: (f: DriveFile) => (f.ownedByMe ? 'Me' : f.owners?.[0]?.displayName), cell: (f: DriveFile) => <span className="muted">{f.ownedByMe ? 'Me' : f.owners?.[0]?.displayName ?? '—'}</span> }] : []),
    ...(service === 'drive' ? [{ id: 'size', header: 'Size', width: '6rem', align: 'end' as const, card: 'meta' as const, cardCell: (f: DriveFile) => !!f.size && fileSize(Number(f.size)), sortValue: (f: DriveFile) => Number(f.size ?? 0), cell: (f: DriveFile) => (f.size ? fileSize(Number(f.size)) : <span className="faint">—</span>) }] : []),
    { id: 'project', header: 'Project', width: '9rem', card: 'meta', sortValue: f => projectsOf(places.get(f.id)).map(p => p.name).join(', '), cardCell: f => inProjects(places.get(f.id)), cell: f => inProjects(places.get(f.id)) ?? <span className="faint">—</span> },
    { id: 'changed', header: 'Changed', width: '8rem', align: 'end', card: 'meta', sortValue: f => f.modifiedTime, cell: f => <span className="muted">{f.modifiedTime ? ago(f.modifiedTime) : ''}</span> },
  ], [service, whole, places])
  const each = async (rows: DriveFile[], name: string, input: (f: DriveFile) => unknown, said: string) => {
    if (rows.length === 1) return googleAct(name, input(rows[0]))
    let n = 0
    for (const f of rows) { if (!await googleAct(name, input(f), { quiet: true })) break; n++ }
    if (n) useUi.getState().toast({ text: `${said} ${n} files` })
  }
  const bulk = (rows: DriveFile[]): BulkAction<DriveFile>[] => (view === 'trash'
    ? [{ id: 'restore', label: 'Take out of the trash', icon: <RotateCcw size={14} />, run: (r, clear) => { void each(r, 'drive.restore', f => ({ fileId: f.id }), 'Restored'); clear() } }]
    : [
      { id: 'download', label: 'Download', icon: <Download size={14} />, formats: driveFormats(rows), run: async (r, clear, as) => { if (await downloadDrive(service, r, as)) clear() } },
      { id: 'move', label: 'Move', icon: <FolderInput size={14} />, run: (r, clear) => { moveFiles(r, service); clear() } },
      { id: 'trash', label: 'Move to trash', icon: <Trash2 size={14} />, danger: true, disabled: rows.some(f => f.capabilities?.canTrash === false), run: (r, clear) => { void each(r, 'drive.trash', f => ({ fileId: f.id }), 'Moved to the trash:'); clear() } },
    ])
  const showView = (v: DriveView) => href('google/drive', { view: v === 'folder' ? null : v })
  const crumbs = trail.data ?? []
  const empty = text ? { title: `Nothing found for “${text}”`, body: 'Google looks in names and in what files say. Try fewer or other words.' } : service === 'docs' ? { title: 'No documents yet', body: 'Make a Google Doc or Sheet here, and it is in your Drive at once.' } : EMPTY[view]

  return (
    <Page title={nav.label} icon={nav.icon} meta={<AgentNote google={google} service={service} />}
      views={service === 'docs' ? <Segmented size="s" label="Show" value={type} onChange={setType} options={[{ value: 'all', label: 'All' }, { value: 'docs', label: 'Docs' }, { value: 'sheets', label: 'Sheets' }, { value: 'slides', label: 'Slides' }]} /> : undefined}
      tabs={service === 'drive' ? <TabNav label="Drive" items={VIEWS.filter(v => whole || !v.whole).map(v => ({ label: v.label, href: showView(v.id), current: v.id === view }))} /> : undefined}
      actions={<><Reload keys={keysNow('files.refresh')} loading={list.loading} onClick={list.reload} />
        {items.length > 0 && <Menu label="New" placement="bottom-end" items={items} onPick={create} trigger={p => <Button variant="primary" icon={<Plus size={14} />} {...p}>New</Button>} />}</>}>
      <input ref={upload} type="file" multiple className="visually-hidden" aria-label="Files to upload" tabIndex={-1} onChange={e => { void send([...(e.target.files ?? [])]); e.target.value = '' }} />
      <div className="stack drop-zone" data-over={over || undefined}
        onDragOver={e => { if (service === 'drive' && view !== 'trash' && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }} onDragLeave={() => setOver(false)}
        onDrop={e => { if (!over) return; e.preventDefault(); setOver(false); void send([...e.dataTransfer.files]) }}>
        {!whole && (
          <div className="notice g-scope">
            <span className="g-scope-icon"><HardDrive size={16} aria-hidden="true" /></span>
            <div className="g-scope-text">
              <strong>Only files made with DevFlow are shown</strong>
              <p>Open your whole Drive to see the rest. Agents with access to {service === 'docs' ? 'Docs and Sheets' : 'Drive'} can then read all of it too, but every change still asks you.</p>
            </div>
            <Connect size="s" variant="secondary" services={[service]} wholeDrive>Show my whole Drive</Connect>
          </div>
        )}
        {inFolder && (
          <nav className="g-path" aria-label="Folder"><a href={href('google/drive')}>My Drive</a>
            {crumbs.map((f, i) => <React.Fragment key={f.id}><ChevronRight size={13} aria-hidden="true" />{i === crumbs.length - 1 ? <span aria-current="page">{f.name}</span> : <a href={href(`google/drive/${f.id}`)}>{f.name}</a>}</React.Fragment>)}</nav>
        )}
        {list.error && <Trouble error={list.error} service={service} retry={list.reload} />}
        {(list.items || !list.error) && (
          <DataTable label={nav.label} noun={['file', 'files']} data={list.items ?? DRIVE} loading={!list.items} columns={columns} getRowId={f => f.id} persistKey={`google-${service}`} cardIcon={f => { const k = kindOf(f); return { icon: <DriveThumb file={f} icon={<k.icon size={18} />} />, tone: k.tone } }}
            remoteSearch={{ value: text, onSearch: t => setParam('q', t || null) }} searchPlaceholder={service === 'docs' ? 'Search your documents…' : 'Search Drive…'}
            more={list.more && { load: list.more, loading: list.loading, failed: !!list.error }} pageKey={`${view}:${folder}:${type}:${text}`}
            pageSizes={[50, 100]} defaultState={{ pageSize: 50 }} bulkActions={bulk} downloadAll={as => void downloadDriveList(`${inFolder ? crumbs[crumbs.length - 1]?.name ?? 'Folder' : text ? `Drive ${text}` : service === 'docs' ? 'Google Docs' : view === 'folder' ? 'My Drive' : `Drive ${view}`} ${todayIso()}`, service, pageOf, as)}
            onRowOpen={f => openFile(service, f)}
            rowActions={f => <FileMenu file={f} places={places.get(f.id)} service={service} onMove={() => moveFiles([f], service)} />}
            empty={{ art: text ? 'search' : view === 'trash' ? 'trash' : 'docs', title: empty.title, body: empty.body }} />
        )}
      </div>
    </Page>
  )
}

export const saveDriveFile = (service: GoogleService, f: DriveFile, as?: string) => downloadDrive(service, [f], as)
export const renameFile = (f: DriveFile) => openForm({
  title: `Rename ${isFolder(f) ? 'folder' : 'file'}`, submitLabel: 'Rename', fields: [{ key: 'name', label: 'Name', required: true, initial: f.name }],
  onSubmit: async ({ name }) => { if (name !== f.name && !await googleAct('drive.rename', { fileId: f.id, name }, { quiet: true })) return 'It wasn’t renamed.' },
})

const projectsOf = (places: FilePlace[] = []) => places.flatMap(p => p.project ?? [])
const inProjects = (places?: FilePlace[]) => { const names = projectsOf(places).map(p => p.name); return names.length ? <span className="g-in-project"><FolderKanban size={12} aria-hidden="true" />{names.join(', ')}</span> : null }

/** `places`: where the file is in DevFlow already. One that is in a project offers the way there, not to add it again. */
export function FileMenu({ file: f, places = [], service, markdown, onMove, onGone }: { file: DriveFile; places?: FilePlace[]; service: Service; /** Offer to write the Doc as Markdown. */ markdown?: boolean; onMove: () => void; onGone?: () => void }) {
  const can = f.capabilities
  const placed = places.filter(p => p.project)
  const pick = (v: string) => {
    if (v === 'google') window.open(f.webViewLink, '_blank', 'noopener')
    else if (v === 'edit' || v === 'markdown') navigate(`google/${service}/file/${f.id}`, v === 'markdown' ? { edit: v } : undefined)
    else if (pickedFormat(v) !== null) void saveDriveFile(service, f, pickedFormat(v)!)
    else if (v === 'locate') void copyGoogleLocation({ kind: 'file', id: f.id, name: f.name, mime: f.mimeType, url: f.webViewLink })
    else if (v === 'rename') renameFile(f)
    else if (v === 'move') onMove()
    else if (v === 'star') void googleAct('drive.star', { fileId: f.id, starred: !f.starred }, { quiet: true })
    else if (v === 'restore') void googleAct('drive.restore', { fileId: f.id })
    else if (v.startsWith('doc:')) { const p = placed.find(x => x.docId === v.slice(4)); if (p) navigate(placeHref(p.project!.id, 'docs', p.docId)) }
    else if (v === 'project') pickProject({
      title: `Add “${f.name}” to a project`, description: 'It shows among the project’s docs and opens from Drive. It stays in Drive: DevFlow keeps only its name.', submit: 'Add to project',
      // One that waits in Unsorted moves from there: it isn't a second doc.
      onPick: projectId => (places[0] ? act('doc.update', { id: places[0].docId, projectId }) : act('doc.link', { projectId, fileId: f.id, name: f.name, mime: f.mimeType })),
    })
    else if (v === 'devflow') pickProject({
      title: `Copy “${f.name}” into DevFlow`, description: 'A DevFlow doc in Markdown with the same text. The two are separate from then on.', submit: 'Copy', none: 'Unsorted',
      onPick: async projectId => {
        try {
          const body = new TextDecoder().decode(await driveExport(service, f.id, 'text/markdown'))
          const d = await act<Doc>('doc.create', { projectId, title: f.name, format: 'md', template: 'blank', body, from: 'docs' }, { quiet: true })
          if (d) { useUi.getState().toast({ text: `Copied “${f.name}” into DevFlow` }); navigate(placeHref(projectId, 'docs', d.id)) }
          return !!d
        } catch (e) { useUi.getState().toast({ text: (e as Error).message, tone: 'error' }); return false }
      },
    })
    else {
      const go = () => googleAct('drive.trash', { fileId: f.id }).then(ok => { if (ok) onGone?.() })
      if (isFolder(f)) confirmAction(`Move “${f.name}” to the trash?`, 'Everything in the folder goes with it. You can bring it back from the Drive trash for 30 days.', 'Move to trash', go)
      else void go()
    }
  }
  return (
    <Menu label={`More for “${f.name}”`} placement="bottom-end" onPick={pick} items={f.trashed
      ? [{ value: 'restore', label: 'Take out of the trash', icon: <RotateCcw size={14} /> }]
      : [
        ...(editorUrl(f) && mayEdit(f) ? [{ value: 'edit', label: 'Edit', icon: <Pencil size={14} /> }] : []),
        ...(markdown ? [{ value: 'markdown', label: 'Edit as Markdown', icon: <FileText size={14} /> }] : []),
        { value: 'google', label: 'Open in Google', icon: <ArrowUpRight size={14} />, disabled: !f.webViewLink },
        ...(canSave(f) ? [downloadItem(driveFormats([f]))] : []),
        { value: 'locate', label: 'Copy location for AI', icon: <MapPin size={14} /> },
        'divider',
        ...(isFolder(f) ? [] : placed.length ? placed.map(p => ({ value: `doc:${p.docId}`, label: `Open in ${p.project!.name}`, icon: <FolderKanban size={14} /> })) : [{ value: 'project', label: 'Add to project…', icon: <FolderKanban size={14} /> }]),
        ...(f.mimeType === DRIVE_TYPE.doc ? [{ value: 'devflow', label: 'Copy into DevFlow…', icon: <FileInput size={14} /> }] : []),
        'divider',
        { value: 'rename', label: 'Rename', icon: <TextCursorInput size={14} />, disabled: can?.canEdit === false },
        { value: 'move', label: 'Move…', icon: <FolderInput size={14} />, disabled: can?.canEdit === false },
        { value: 'star', label: f.starred ? 'Take the star off' : 'Star', icon: <Star size={14} /> },
        'divider',
        { value: 'trash', label: 'Move to trash', icon: <Trash2 size={14} />, danger: true, disabled: can?.canTrash === false },
      ]} trigger={p => <IconButton small label={`More for “${f.name}”`} {...p}><MoreHorizontal size={16} /></IconButton>} />
  )
}

export const moveFiles = (files: DriveFile[], service: Service) =>
  openWindow(close => <MoveTo files={files} service={service} onClose={close} />, { id: `move-${files.map(f => f.id).join('-')}`, icon: <FolderInput size={16} /> })

/** Pick the folder to move into, by walking through them. */
function MoveTo({ files, service, onClose }: { files: DriveFile[]; service: Service; onClose: () => void }) {
  const [trail, setTrail] = useState<{ id: string; name: string }[]>([{ id: 'root', name: 'My Drive' }])
  const [busy, setBusy] = useState(false)
  const at = trail[trail.length - 1]
  const { items, error, more, reload } = useGooglePages<DriveFile>('files', `folders:${at.id}`, page => driveBrowse(service, { view: 'folder', folder: at.id, types: [DRIVE_TYPE.folder], limit: 100, page }).then(r => ({ items: r.files, next: r.nextPageToken })))
  const moved = new Set(files.map(f => f.id))
  const folders = items?.filter(f => !moved.has(f.id)) // not into itself
  const already = files.every(f => f.parents?.includes(at.id))
  const move = async () => {
    setBusy(true)
    let n = 0
    for (const f of files) { if (!await googleAct('drive.move', { fileId: f.id, folderId: at.id }, { quiet: true })) break; n++ }
    if (n) useUi.getState().toast({ text: `Moved ${n === 1 ? `“${files[0].name}”` : `${n} files`} to ${at.name}` })
    onClose()
  }
  return (
    <WindowForm title={files.length === 1 ? `Move “${files[0].name}”` : `Move ${files.length} files`}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={already} onClick={move}>{already ? 'Already here' : `Move to ${at.name}`}</Button></>}>
      <nav className="g-path" aria-label="Folder">{trail.map((t, i) => <React.Fragment key={t.id}>{i > 0 && <ChevronRight size={13} aria-hidden="true" />}{i === trail.length - 1 ? <span aria-current="page">{t.name}</span> : <button type="button" onClick={() => setTrail(trail.slice(0, i + 1))}>{t.name}</button>}</React.Fragment>)}</nav>
      {error ? <Trouble error={error} service={service} retry={reload} /> : <Ghost on={!folders}>{folders && !folders.length ? <p className="muted">No folders in here.</p> : (
        <div className="g-folders">{(folders ?? DRIVE.slice(0, 4)).map(f => <button key={f.id} type="button" onClick={() => setTrail([...trail, { id: f.id, name: f.name }])}><Folder size={16} className="g-folder" /><span>{f.name}</span><ChevronRight size={14} className="faint" /></button>)}
          {more && <Button size="s" variant="ghost" onClick={more}>Show more folders</Button>}</div>
      )}</Ghost>}
    </WindowForm>
  )
}
