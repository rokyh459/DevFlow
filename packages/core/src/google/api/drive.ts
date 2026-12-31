import { getGoogle, GoogleError, seesWholeDrive } from '../auth'
import { adoptOldIds, googleIds, rememberGoogleId, shortHash } from '../ids'
import type { GoogleService } from '../config'
import { googleSpace } from '../space'
import { currentWorkspace, DEFAULT_WORKSPACE } from '../../workspace/scope'
import { call, q, quoted, type Watch, send } from './call'

/* ── Drive (files DevFlow made, or the whole Drive once the person allows that) ── */

export const DRIVE = 'https://www.googleapis.com/drive/v3'
export interface DriveFile { id: string; name: string; mimeType: string; size?: string; modifiedTime?: string; webViewLink?: string; thumbnailLink?: string; parents?: string[]; starred?: boolean; trashed?: boolean; ownedByMe?: boolean; owners?: { displayName?: string }[]; capabilities?: { canEdit?: boolean; canTrash?: boolean } }
export const FIELDS = 'id,name,mimeType,size,modifiedTime,webViewLink,thumbnailLink,parents,starred,trashed,ownedByMe,owners(displayName),capabilities(canEdit,canTrash)'
export const DRIVE_TYPE = {
  folder: 'application/vnd.google-apps.folder', doc: 'application/vnd.google-apps.document',
  sheet: 'application/vnd.google-apps.spreadsheet', slides: 'application/vnd.google-apps.presentation',
}
const OFFICE = 'application/vnd.openxmlformats-officedocument.'
/** Word, Excel and PowerPoint files, old and new. Google opens them in the editor of the same kind. */
export const OFFICE_TYPE = {
  doc: [`${OFFICE}wordprocessingml.document`, 'application/msword'],
  sheet: [`${OFFICE}spreadsheetml.sheet`, 'application/vnd.ms-excel'],
  slides: [`${OFFICE}presentationml.presentation`, 'application/vnd.ms-powerpoint'],
}

const FOLDER_MARK = 'devflowFolder'
const findingFolder = new Map<string, Promise<string>>()
/**
 * DevFlow's folder in the person's Drive, or a project's folder inside it: the one known from this or another
 * computer, one found in Drive, or a new one. Several files at once wait for the same answer.
 */
export function driveFolder(name = ''): Promise<string> {
  const key = `${currentWorkspace()}:${name}`
  const going = findingFolder.get(key)
  if (going) return going
  const p = findOrMakeFolder(name).finally(() => findingFolder.delete(key))
  findingFolder.set(key, p)
  return p
}
async function findOrMakeFolder(name: string): Promise<string> {
  // Each workspace's folders are its own (space.ts): the first one's are DevFlow and DevFlow/<project>.
  const space = await googleSpace()
  const own = space.workspace === DEFAULT_WORKSPACE
  const marks = { [FOLDER_MARK]: name ? await shortHash(space.markPrefix + name) : space.rootMark }
  await adoptOldIds()
  const known = (await googleIds()).folders?.[name]
  if (known) {
    // Only "it isn't there" means it is gone. Any other failure must not lead to a second folder.
    const f = await call<DriveFile & { appProperties?: Record<string, string> }>('drive', `${DRIVE}/files/${known}?fields=id,trashed,appProperties`)
      .catch(e => { if ((e as GoogleError).status === 404) return null; throw e })
    if (f && !f.trashed) {
      if (f.appProperties?.[FOLDER_MARK] !== marks[FOLDER_MARK]) await driveMark('drive', known, marks).catch(() => {})
      return known
    }
  }
  // A project's folder is in its workspace's folder; another workspace's folder is in DevFlow's.
  const parent = name ? await driveFolder() : own ? undefined : await devflowTop()
  let [found] = (await driveFindMarked('drive', FOLDER_MARK, marks[FOLDER_MARK])).filter(f => !parent || f.parents?.includes(parent)).sort((a, b) => a.id.localeCompare(b.id))
  // A folder from before they were marked goes by its name, but only while DevFlow sees nothing but its own files.
  if (!found && own && !seesWholeDrive(await getGoogle())) {
    const r = await call<{ files: DriveFile[] }>('drive', `${DRIVE}/files?${q({ q: `name=${quoted(name || 'DevFlow')} and mimeType='${DRIVE_TYPE.folder}' and ${quoted(parent ?? 'root')} in parents and trashed=false`, fields: `files(${FIELDS})`, pageSize: 5 })}`)
    found = r.files.sort((a, b) => a.id.localeCompare(b.id))[0]
    if (found) await driveMark('drive', found.id, marks).catch(() => {})
  }
  const id = found?.id ?? (await call<DriveFile>('drive', `${DRIVE}/files?fields=id`, { method: 'POST', json: { name: name || space.folder, mimeType: DRIVE_TYPE.folder, appProperties: marks, ...(parent ? { parents: [parent] } : {}) } })).id
  await rememberGoogleId({ folder: name, id })
  return id
}

/** DevFlow's own folder, which holds the folders of workspaces after the first: found by its mark, or made. */
async function devflowTop(): Promise<string> {
  const [found] = (await driveFindMarked('drive', FOLDER_MARK, 'root')).sort((a, b) => a.id.localeCompare(b.id))
  return found?.id ?? (await call<DriveFile>('drive', `${DRIVE}/files?fields=id`, { method: 'POST', json: { name: 'DevFlow', mimeType: DRIVE_TYPE.folder, appProperties: { [FOLDER_MARK]: 'root' } } })).id
}

/** Upload a file (resumable, so 20 MB videos go through). */
export async function driveUpload(service: GoogleService, file: { name: string; mime: string; bytes: Uint8Array; folder?: string }, watch?: Watch): Promise<DriveFile> {
  const start = await call<Response>(service, `https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=${FIELDS}`, {
    method: 'POST', raw: true, json: { name: file.name, mimeType: file.mime, ...(file.folder ? { parents: [file.folder] } : {}) },
    headers: { 'X-Upload-Content-Type': file.mime, 'X-Upload-Content-Length': String(file.bytes.byteLength) },
  })
  const at = start.headers.get('Location')
  if (!at) throw new GoogleError('Google Drive didn’t accept the upload.')
  watch?.signal?.throwIfAborted()
  const res = await send(at, { method: 'PUT', headers: { 'Content-Type': file.mime }, body: file.bytes as BodyInit }, watch)
  if (!res.ok) throw new GoogleError(`Google Drive upload failed (${res.status}).`, 'api', res.status)
  return res.json()
}
export const driveDownload = async (id: string, service: GoogleService = 'drive') =>
  new Uint8Array(await (await call<Response>(service, `${DRIVE}/files/${id}?alt=media`, { raw: true })).arrayBuffer())
export type DriveView = 'folder' | 'recent' | 'starred' | 'shared' | 'trash'
export interface DriveQuery { view?: DriveView; folder?: string; text?: string; types?: string[]; /** Only pictures, or only videos. */ media?: 'image' | 'video'; /** With `media`: folders too, to look inside them. */ folders?: boolean; /** Another order than newest changed first. */ order?: string; limit?: number; page?: string }
/** The search Google is asked for. A search by text looks everywhere but in the trash. */
export function driveQuery({ view = 'recent', folder = 'root', text, types, media, folders }: DriveQuery) {
  const words = text?.trim()
  return [
    `trashed=${view === 'trash'}`,
    words ? `(name contains ${quoted(words)} or fullText contains ${quoted(words)})`
      : view === 'folder' ? `${quoted(folder)} in parents` : view === 'starred' ? 'starred=true' : view === 'shared' ? 'sharedWithMe=true' : '',
    media ? folders ? `(mimeType contains ${quoted(`${media}/`)} or mimeType=${quoted(DRIVE_TYPE.folder)})` : `mimeType contains ${quoted(`${media}/`)}` : '',
    types?.length ? `(${types.map(t => `mimeType=${quoted(t)}`).join(' or ')})` : view === 'recent' && !words ? `mimeType!=${quoted(DRIVE_TYPE.folder)}` : '',
  ].filter(Boolean).join(' and ')
}
/** One page of files, folders first inside a folder, newest first everywhere else. */
export const driveBrowse = (service: GoogleService, opts: DriveQuery = {}) =>
  call<{ files: DriveFile[]; nextPageToken?: string }>(service, `${DRIVE}/files?${q({
    // Google sorts by how well a file matches when it searches the text inside files, and refuses another order.
    q: driveQuery(opts), pageSize: opts.limit ?? 50, orderBy: opts.text?.trim() ? undefined : opts.order ?? (opts.view === 'folder' ? 'folder,name_natural' : 'modifiedTime desc'), pageToken: opts.page, fields: `nextPageToken,files(${FIELDS})`,
  })}`)
export const driveList = (service: GoogleService, opts: DriveQuery = {}) => driveBrowse(service, opts).then(r => r.files)
/** The folders a folder is in, the outermost first, without My Drive itself. */
export async function drivePath(service: GoogleService, id: string): Promise<DriveFile[]> {
  const out: DriveFile[] = []
  for (let at: string | undefined = id; at && at !== 'root' && out.length < 12;) {
    const f: DriveFile | null = await driveGet(service, at).catch(() => null)
    if (!f?.parents?.length && out.length) break // My Drive has no parent
    if (!f) break
    out.unshift(f)
    at = f.parents?.[0]
  }
  return out
}
export const driveMakeFolder = (service: GoogleService, name: string, parent?: string) =>
  call<DriveFile>(service, `${DRIVE}/files?fields=${FIELDS}`, { method: 'POST', json: { name, mimeType: DRIVE_TYPE.folder, ...(parent ? { parents: [parent] } : {}) } })
export const driveUpdate = (service: GoogleService, id: string, patch: { name?: string; starred?: boolean; trashed?: boolean }) =>
  call<DriveFile>(service, `${DRIVE}/files/${id}?fields=${FIELDS}`, { method: 'PATCH', json: patch })
export async function driveMove(service: GoogleService, id: string, folder: string) {
  const f = await driveGet(service, id)
  return call<DriveFile>(service, `${DRIVE}/files/${id}?${q({ addParents: folder, removeParents: f.parents?.join(','), fields: FIELDS })}`, { method: 'PATCH', json: {} })
}
/** New contents for a file. Markdown sent to a Google Doc becomes the doc's text; Google keeps the earlier version. */
export const driveReplace = (service: GoogleService, id: string, mime: string, bytes: Uint8Array) =>
  call<DriveFile>(service, `https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=media&fields=${FIELDS}`, { method: 'PATCH', headers: { 'Content-Type': mime }, body: bytes as BodyInit })
/** A Google file as another kind (a Doc as Markdown, Slides as PDF). */
export const driveExport = async (service: GoogleService, id: string, mime: string) =>
  new Uint8Array(await (await call<Response>(service, `${DRIVE}/files/${id}/export?mimeType=${encodeURIComponent(mime)}`, { raw: true })).arrayBuffer())
/** The account's space in bytes, shared by Drive, Gmail and Photos. `limit` is null on a plan without one. */
export interface DriveQuota { limit: number | null; used: number; drive: number; trash: number }
export async function driveQuota(service: GoogleService): Promise<DriveQuota> {
  const { storageQuota: s } = await call<{ storageQuota: Record<'limit' | 'usage' | 'usageInDrive' | 'usageInDriveTrash', string | undefined> }>(service, `${DRIVE}/about?fields=storageQuota`)
  return { limit: s.limit ? Number(s.limit) : null, used: Number(s.usage ?? 0), drive: Number(s.usageInDrive ?? 0), trash: Number(s.usageInDriveTrash ?? 0) }
}
export const driveGet = (service: GoogleService, id: string) => call<DriveFile>(service, `${DRIVE}/files/${id}?fields=${FIELDS}`)
/** Moved to the Drive trash, where it can be restored for 30 days. */
export const driveTrash = (service: GoogleService, id: string) => call(service, `${DRIVE}/files/${id}`, { method: 'PATCH', json: { trashed: true } })
export const isTextFile = (f: { mimeType: string; name: string }) => /^text\/|json|xml|csv|yaml|javascript/.test(f.mimeType) && !f.mimeType.startsWith('application/vnd.') || /\.(md|txt|log|ya?ml|toml|ini|json|csv)$/i.test(f.name)

/** Files DevFlow marked with one of its own notes (appProperties): which Doc came from which DevFlow doc, which Sheet is a project's export. */
export const driveFindMarked = (service: GoogleService, key: string, value: string) =>
  call<{ files: DriveFile[] }>(service, `${DRIVE}/files?${q({ q: `appProperties has { key=${quoted(key)} and value=${quoted(value)} } and trashed=false`, fields: `files(${FIELDS})`, pageSize: 5 })}`).then(r => r.files)
export const driveMark = (service: GoogleService, id: string, marks: Record<string, string>) =>
  call<DriveFile>(service, `${DRIVE}/files/${id}?fields=${FIELDS}`, { method: 'PATCH', json: { appProperties: marks } })
