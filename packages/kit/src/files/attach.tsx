import React, { useState } from 'react'
import { HardDrive, Github, Image } from 'lucide-react'
import { bytesToBase64 } from '@devflow/core/b64'
import { erdFence } from '@devflow/core/erd/block'
import { MAX_FILE_BYTES, MAX_MEDIA_BYTES } from '@devflow/core/actions/entities/files'
import { compressMedia, isMediaFile } from '@devflow/core/media/compress'
import { driveDownload, photosAdd } from '@devflow/core/google/api'
import { bytesOf, moveFile, trashDriveCopy, uploadToDrive } from '@devflow/core/google/files'
import { getFileStore, type FileStore } from '@devflow/core/google/fileStore'
import { pickFromPhotos } from '@devflow/core/google/photos'
import { canSave } from '@devflow/core/google/save'
import { pickFromDrive } from './PickDrive'
import { connectServices } from '../google/google'
import { openForm } from '../forms/FormDialog'
import { addsPhotos, getGoogle, type GoogleAccount, type GoogleError } from '@devflow/core/google/auth'
import { type Doc } from '@devflow/core/model/schemas'
import { act } from '../data/hooks'
import { fileSize } from '../data/format'
import { useUi } from '../data/state'
import { webPicture } from '@devflow/core/media/picture'
import { backUpFiles, Sending } from './uploads'

/* Files kept with a project, a note or a doc: attached, moved between where they can be kept, and taken from Google. */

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
      const doc = await act('doc.attach', { projectId, ...inFolder, name: file.name, mime, data: bytesToBase64(bytes), ...(driveId ? { store, driveId } : photoIds ? { store, photosId: photoIds[i] } : {}), ...(from ? { from } : {}), ...(opts.embed ? { embed: true } : {}) })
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
export function fromDrive(place: Place) {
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
