import { db } from '../../database/db'
import { base64ToBytes, bytesToBase64 } from '../github/client'
import { getLocal, setLocal } from '../session'
import { writtenFile, type Doc } from '../model/schemas'
import { wsKey } from '../workspace/scope'
import { driveDownload, driveFolder, driveTrash, driveUpload, photosGet, type Watch } from './api'
import { getGoogle } from './auth'

/*
 * Where attached files are kept. The GitHub backup is the default; with Google Drive connected a person can
 * keep them in Drive instead (DevFlow/<project> in their Drive). Then the backup only describes the file and
 * each computer fetches the contents from Drive when it is opened. Photos and videos added to Google Photos are
 * kept there in the same way.
 */

export type FileStore = 'github' | 'drive'
const KEY = 'devflow_file_store'
export const getFileStore = async (): Promise<FileStore> => ((await getGoogle())?.services.includes('drive') ? await getLocal<FileStore>(wsKey(KEY), 'github') : 'github')
export const setFileStore = (s: FileStore) => setLocal(wsKey(KEY), s)

const folderFor = async (projectId: string | null) => {
  const project = projectId ? await db.projects.get(projectId) : null
  return driveFolder(project?.name ?? 'Unsorted')
}

/** Upload to the project's folder in Drive. */
export async function uploadToDrive(projectId: string | null, file: { name: string; mime: string; bytes: Uint8Array }, watch?: Watch) {
  const f = await driveUpload('drive', { ...file, folder: await folderFor(projectId) }, watch)
  return f.id
}

/** A file kept in Drive, fetched once and kept on this computer. */
async function loadFromDrive(doc: Doc): Promise<string> {
  if (!doc.file?.driveId) throw new Error('This file has no Drive copy.')
  const data = bytesToBase64(await driveDownload(doc.file.driveId))
  // A linked file is the person's own Drive file: read each time, never kept here.
  if (!doc.file.linked) await db.files.put({ id: doc.id, data })
  return data
}

/** A file kept in Google Drive or Google Photos, fetched once and kept on this computer. */
export async function loadFromGoogle(doc: Doc): Promise<string> {
  if (doc.file?.store !== 'photos') return loadFromDrive(doc)
  if (!doc.file.photosId) throw new Error('This file has no copy in Google Photos.')
  const data = bytesToBase64(await photosGet(doc.file.photosId))
  await db.files.put({ id: doc.id, data })
  return data
}

/** The bytes of an attached file, from this computer or from Google. */
export async function bytesOf(doc: Doc) {
  const row = await db.files.get(doc.id)
  return base64ToBytes(row?.data ?? await loadFromGoogle(doc))
}

/**
 * Move a file to the other place. To Drive: uploaded, then the backup stops carrying it. Back to GitHub:
 * the backup carries it again; then trashDriveCopy puts the Drive copy in the Drive trash (restorable there
 * for 30 days). Returns what the doc.store action needs.
 */
export async function moveFile(doc: Doc, to: FileStore): Promise<{ id: string; store: FileStore; driveId?: string; body?: string }> {
  // A doc written here goes as a Markdown or HTML file, and comes back with the text it has in Drive by then.
  if (doc.format !== 'file') {
    if (to !== 'drive') return { id: doc.id, store: 'github' }
    const { name, mime } = writtenFile(doc)
    return { id: doc.id, store: 'drive', body: doc.body, driveId: await uploadToDrive(doc.projectId, { name, mime, bytes: new TextEncoder().encode(doc.body) }) }
  }
  if (!doc.file) throw new Error('That doc isn’t a file.')
  if (doc.file.written && to === 'github') return { id: doc.id, store: 'github', body: new TextDecoder().decode(base64ToBytes(await loadFromDrive(doc))) }
  const bytes = await bytesOf(doc)
  if (to === 'drive') return { id: doc.id, store: 'drive', driveId: await uploadToDrive(doc.projectId, { name: doc.file.name, mime: doc.file.mime, bytes }) }
  return { id: doc.id, store: 'github' }
}
/** After a move back to GitHub: the Drive copy to the Drive trash. A failure leaves a spare copy, nothing worse. */
export const trashDriveCopy = (driveId: string) => driveTrash('drive', driveId).catch(() => {})
