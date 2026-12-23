import { bytesToBase64 } from '../github/client'
import type { Person } from './ics'
import { dropToken, forgetPhotosAdd, getGoogle, googleToken, GoogleError, seesWholeDrive } from './auth'
import { adoptOldIds, googleIds, rememberGoogleId, shortHash } from './ids'
import type { GoogleService } from './config'
import { columnName } from '../docs/xlsx'
import { excelText, parseRange, powerpointText, readExcel, wordText, writeExcel, type CellChange, type CellValue } from '../docs/office'
import { googleSpace } from './space'
import { currentWorkspace, DEFAULT_WORKSPACE } from '../workspace/scope'

/* Google's REST APIs, only the parts DevFlow uses. Every call renews the token once if Google refuses it. */

/** For an upload: told how much is sent (0 to 1), and able to stop it. */
export interface Watch { onProgress?: (share: number) => void; signal?: AbortSignal }
/** fetch can't say how far an upload is, so a watched one goes by XMLHttpRequest. The service worker has none; nobody watches there. */
function send(url: string, init: RequestInit, watch?: Watch): Promise<Response> {
  if (!watch || typeof XMLHttpRequest === 'undefined') return fetch(url, { ...init, ...(watch?.signal ? { signal: watch.signal } : {}) })
  return new Promise((ok, fail) => {
    const { signal, onProgress } = watch
    const stopped = () => fail(new DOMException('Cancelled', 'AbortError'))
    if (signal?.aborted) return stopped()
    const x = new XMLHttpRequest(), stop = () => x.abort()
    x.open(init.method ?? 'GET', url)
    x.responseType = 'arraybuffer'
    new Headers(init.headers).forEach((v, k) => x.setRequestHeader(k, v))
    x.upload.onprogress = e => { if (e.lengthComputable && e.total) onProgress?.(e.loaded / e.total) }
    x.onload = () => ok(new Response(x.status === 204 ? null : x.response, { status: x.status, statusText: x.statusText }))
    x.onerror = () => fail(new GoogleError('The connection to Google was lost.'))
    x.onabort = stopped
    x.onloadend = () => signal?.removeEventListener('abort', stop)
    signal?.addEventListener('abort', stop)
    x.send(init.body as XMLHttpRequestBodyInit)
  })
}

async function call<T = any>(service: GoogleService, url: string, init: RequestInit & { json?: unknown; raw?: boolean; watch?: Watch } = {}): Promise<T> {
  const go = async () => {
    const headers = new Headers(init.headers)
    headers.set('Authorization', `Bearer ${await googleToken(service)}`)
    if (init.json !== undefined) headers.set('Content-Type', 'application/json')
    const { json, raw: _raw, watch, ...rest } = init
    return send(url, { ...rest, headers, body: json !== undefined ? JSON.stringify(json) : init.body }, watch)
  }
  let res = await go()
  if (res.status === 401) { await dropToken(); res = await go() }
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    const msg = body?.error?.message ?? body?.message ?? (res.statusText || 'it gave no reason')
    if (res.status === 403 && /insufficient|scope/i.test(msg)) throw new GoogleError('Google didn’t give DevFlow that access. Reconnect the service in Settings → Connections.', 'reconnect', 403)
    throw new GoogleError(`Google: ${msg} (${res.status})`, 'api', res.status)
  }
  if (init.raw) return res as unknown as T
  const text = await res.text() // some answers are empty (a delete)
  return (text ? JSON.parse(text) : undefined) as T
}
/** For many requests in a row: when Google says it is too much, waits a little longer each time and asks again. */
export async function patient<T>(ask: () => Promise<T>): Promise<T> {
  for (let wait = 1000; ; wait *= 2) {
    try { return await ask() } catch (e) {
      const { status = 0, message } = e as GoogleError
      if (wait > 16_000 || !(status === 429 || status >= 500 || (status === 403 && /rate|quota/i.test(message)))) throw e
      await new Promise(r => setTimeout(r, wait + Math.random() * 500))
    }
  }
}
const q = (params: Record<string, string | number | boolean | undefined>) =>
  new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)])).toString()

/** A few at a time, in order: Google slows down an account that asks for everything at once. */
async function eachOf<A, B>(list: A[], fn: (a: A) => Promise<B>, width = 8): Promise<B[]> {
  const out: B[] = new Array(list.length)
  let at = 0
  await Promise.all(Array.from({ length: Math.min(width, list.length) }, async () => { while (at < list.length) { const i = at++; out[i] = await fn(list[i]) } }))
  return out
}

/* ── Drive (files DevFlow made, or the whole Drive once the person allows that) ── */

const DRIVE = 'https://www.googleapis.com/drive/v3'
export interface DriveFile { id: string; name: string; mimeType: string; size?: string; modifiedTime?: string; webViewLink?: string; thumbnailLink?: string; parents?: string[]; starred?: boolean; trashed?: boolean; ownedByMe?: boolean; owners?: { displayName?: string }[]; capabilities?: { canEdit?: boolean; canTrash?: boolean } }
const FIELDS = 'id,name,mimeType,size,modifiedTime,webViewLink,thumbnailLink,parents,starred,trashed,ownedByMe,owners(displayName),capabilities(canEdit,canTrash)'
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
const quoted = (v: string) => `'${v.replace(/['\\]/g, '\\$&')}'`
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
/** A file's text: Docs and Sheets exported, text files as they are. */
export async function driveText(service: GoogleService, id: string, limit = 200_000): Promise<string> {
  const f = await driveGet(service, id)
  const exportAs = f.mimeType === 'application/vnd.google-apps.document' ? 'text/markdown' : f.mimeType === 'application/vnd.google-apps.spreadsheet' ? 'text/csv' : f.mimeType === 'application/vnd.google-apps.presentation' ? 'text/plain' : null
  const office = !exportAs && officeText(f.mimeType)
  if (office) return (await office(await officeBytes(service, f))).slice(0, limit)
  const res = await call<Response>(service, exportAs ? `${DRIVE}/files/${id}/export?mimeType=${encodeURIComponent(exportAs)}` : `${DRIVE}/files/${id}?alt=media`, { raw: true })
  if (!exportAs && !isTextFile(f)) throw new GoogleError(`“${f.name}” isn’t text (${f.mimeType}).`)
  return (await res.text()).slice(0, limit)
}

/* Office files: Google's Docs, Sheets and Slides APIs refuse them, so DevFlow reads and changes the file itself. */
const MAX_OFFICE = 25 * 1024 * 1024
export const isExcel = (f: { mimeType: string }) => OFFICE_TYPE.sheet.includes(f.mimeType)
const officeText = (mime: string) => (OFFICE_TYPE.sheet.includes(mime) ? excelText : OFFICE_TYPE.doc.includes(mime) ? wordText : OFFICE_TYPE.slides.includes(mime) ? powerpointText : null)
async function officeBytes(service: GoogleService, f: DriveFile) {
  if (Number(f.size ?? 0) > MAX_OFFICE) throw new GoogleError(`“${f.name}” is too big to read here (over ${MAX_OFFICE / 1024 / 1024} MB).`)
  return driveDownload(f.id, service)
}
async function excelFile(id: string) {
  const f = await driveGet('docs', id)
  if (!isExcel(f)) throw new GoogleError(`“${f.name}” isn’t an Excel file (${f.mimeType}).`)
  return f
}
export const excelRead = async (id: string, range?: string) => readExcel(await officeBytes('docs', await excelFile(id)), range)
export interface ExcelWrite { range: string; rows: CellValue[][] }
export type ExcelChange = CellChange & { sheet: string }
async function changeExcel(bytes: Uint8Array, writes: ExcelWrite[]) {
  const changes: ExcelChange[] = []
  for (const w of writes) { const out = await writeExcel(bytes, w.range, w.rows); bytes = out.bytes; changes.push(...out.changes.map(c => ({ ...c, sheet: out.sheet }))) }
  return { bytes, changes }
}
/** What writing would change, without changing it. */
export async function excelTry(id: string, writes: ExcelWrite[]): Promise<{ file: DriveFile; changes: ExcelChange[] }> {
  const file = await excelFile(id)
  if (file.capabilities?.canEdit === false) throw new GoogleError(`You can only read “${file.name}”, not change it.`)
  return { file, changes: (await changeExcel(await officeBytes('docs', file), writes)).changes }
}
/** The file is sent back whole, so it starts from the newest one again when somebody saved in the meantime. */
export async function excelWrite(id: string, writes: ExcelWrite[]): Promise<{ file: DriveFile; changes: ExcelChange[] }> {
  const version = () => call<{ headRevisionId?: string; modifiedTime?: string }>('docs', `${DRIVE}/files/${id}?fields=headRevisionId,modifiedTime`).then(v => v.headRevisionId ?? v.modifiedTime)
  for (let tries = 0; tries < 3; tries++) {
    const file = await excelFile(id), before = await version()
    const out = await changeExcel(await officeBytes('docs', file), writes)
    if (out.changes.length) {
      if (await version() !== before) continue
      await driveReplace('docs', id, file.mimeType, out.bytes)
    }
    return { file, changes: out.changes }
  }
  throw new GoogleError('Somebody is changing this file right now, so nothing was written. Try again in a minute.')
}

/** Files DevFlow marked with one of its own notes (appProperties): which Doc came from which DevFlow doc, which Sheet is a project's export. */
export const driveFindMarked = (service: GoogleService, key: string, value: string) =>
  call<{ files: DriveFile[] }>(service, `${DRIVE}/files?${q({ q: `appProperties has { key=${quoted(key)} and value=${quoted(value)} } and trashed=false`, fields: `files(${FIELDS})`, pageSize: 5 })}`).then(r => r.files)
export const driveMark = (service: GoogleService, id: string, marks: Record<string, string>) =>
  call<DriveFile>(service, `${DRIVE}/files/${id}?fields=${FIELDS}`, { method: 'PATCH', json: { appProperties: marks } })
/** A new Google Doc made from Markdown: Google turns headings, lists, tables and links into the Doc's own. */
export async function docFromMarkdown(name: string, markdown: string, marks: Record<string, string> = {}, folder?: string) {
  const boundary = `devflow${Math.random().toString(36).slice(2)}`
  const meta = { name, mimeType: DRIVE_TYPE.doc, appProperties: marks, ...(folder ? { parents: [folder] } : {}) }
  const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: text/markdown; charset=UTF-8\r\n\r\n${markdown}\r\n--${boundary}--`
  return call<DriveFile>('docs', `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=${FIELDS}`, { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body })
}

/* ── Docs and Sheets ── */

export async function docCreate(title: string, text?: string) {
  const d = await call<{ documentId: string }>('docs', 'https://docs.googleapis.com/v1/documents', { method: 'POST', json: { title } })
  if (text) await docAppend(d.documentId, text)
  return { id: d.documentId, url: `https://docs.google.com/document/d/${d.documentId}/edit` }
}
export const docAppend = (id: string, text: string) =>
  call('docs', `https://docs.googleapis.com/v1/documents/${id}:batchUpdate`, { method: 'POST', json: { requests: [{ insertText: { endOfSegmentLocation: {}, text } }] } })
export async function docReplace(id: string, find: string, replace: string) {
  const r = await call<any>('docs', `https://docs.googleapis.com/v1/documents/${id}:batchUpdate`, { method: 'POST', json: { requests: [{ replaceAllText: { containsText: { text: find, matchCase: true }, replaceText: replace } }] } })
  return r.replies?.[0]?.replaceAllText?.occurrencesChanged ?? 0
}
export async function sheetCreate(title: string, rows?: unknown[][]) {
  const s = await call<{ spreadsheetId: string }>('docs', 'https://sheets.googleapis.com/v4/spreadsheets', { method: 'POST', json: { properties: { title } } })
  if (rows?.length) await sheetWrite(s.spreadsheetId, 'A1', rows)
  return { id: s.spreadsheetId, url: `https://docs.google.com/spreadsheets/d/${s.spreadsheetId}/edit` }
}
export const sheetRead = (id: string, range: string) =>
  call<{ range?: string; values?: unknown[][] }>('docs', `https://sheets.googleapis.com/v4/spreadsheets/${id}/values/${encodeURIComponent(range)}`).then(r => {
    // Google says which cells it read, also when only a sheet's name was asked for.
    const at = parseRange(r.range ?? range)
    return { ...(at.sheet ? { sheet: at.sheet } : {}), firstRow: at.top + 1, firstColumn: columnName(at.left), rows: (r.values ?? []).map(row => row.map(v => String(v ?? ''))) }
  })
export interface SheetTab { id: number; title: string; rows: number; columns: number }
export const sheetTabs = (id: string) =>
  call<{ properties: { title: string }; sheets: { properties: { sheetId: number; title: string; sheetType?: string; gridProperties?: { rowCount: number; columnCount: number } } }[] }>('docs', `https://sheets.googleapis.com/v4/spreadsheets/${id}?fields=properties.title,sheets.properties`)
    .then(r => r.sheets.filter(s => s.properties.gridProperties).map(({ properties: p }): SheetTab => ({ id: p.sheetId, title: p.title, rows: p.gridProperties!.rowCount, columns: p.gridProperties!.columnCount })))
/** A tab's name in a range: 'Q3 ''26'!A1. */
export const sheetRange = (tab: string, cells: string) => `'${tab.replace(/'/g, "''")}'!${cells}`
/** What each cell shows, and what was typed into it (a formula, where there is one). */
export async function sheetCells(id: string, range: string) {
  const read = (as: string) => call<{ values?: unknown[][] }>('docs', `https://sheets.googleapis.com/v4/spreadsheets/${id}/values/${encodeURIComponent(range)}?valueRenderOption=${as}`).then(r => (r.values ?? []).map(row => row.map(v => String(v ?? ''))))
  const [shown, typed] = await Promise.all([read('FORMATTED_VALUE'), read('FORMULA')])
  return { shown, typed }
}
export const sheetWrite = (id: string, range: string, rows: unknown[][]) =>
  call('docs', `https://sheets.googleapis.com/v4/spreadsheets/${id}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`, { method: 'PUT', json: { values: rows } })
/**
 * Tabs filled from scratch: made where missing, emptied, then written. The note on the first cell says where the
 * rows came from. A new spreadsheet when `id` is null.
 */
export async function sheetFill(id: string | null, title: string, tabs: { title: string; rows: unknown[][] }[], note?: string) {
  const S = 'https://sheets.googleapis.com/v4/spreadsheets'
  const sheetId = id ?? (await call<{ spreadsheetId: string }>('docs', S, { method: 'POST', json: { properties: { title }, sheets: tabs.map(t => ({ properties: { title: t.title, gridProperties: { frozenRowCount: 1 } } })) } })).spreadsheetId
  let have = await sheetTabs(sheetId)
  const missing = tabs.filter(t => !have.some(h => h.title === t.title))
  if (missing.length) {
    await call('docs', `${S}/${sheetId}:batchUpdate`, { method: 'POST', json: { requests: missing.map(t => ({ addSheet: { properties: { title: t.title, gridProperties: { frozenRowCount: 1 } } } })) } })
    have = await sheetTabs(sheetId)
  }
  await call('docs', `${S}/${sheetId}/values:batchClear`, { method: 'POST', json: { ranges: tabs.map(t => sheetRange(t.title, 'A:ZZ')) } })
  await call('docs', `${S}/${sheetId}/values:batchUpdate`, { method: 'POST', json: { valueInputOption: 'RAW', data: tabs.map(t => ({ range: sheetRange(t.title, 'A1'), values: t.rows })) } })
  const first = have.find(h => h.title === tabs[0].title)
  await call('docs', `${S}/${sheetId}:batchUpdate`, { method: 'POST', json: { requests: [
    ...(id ? [] : [{ updateSpreadsheetProperties: { properties: { title }, fields: 'title' } }]),
    ...(note && first ? [{ updateCells: { start: { sheetId: first.id, rowIndex: 0, columnIndex: 0 }, rows: [{ values: [{ note }] }], fields: 'note' } }] : []),
    ...have.filter(h => tabs.some(t => t.title === h.title)).map(h => ({ repeatCell: { range: { sheetId: h.id, startRowIndex: 0, endRowIndex: 1 }, cell: { userEnteredFormat: { textFormat: { bold: true } } }, fields: 'userEnteredFormat.textFormat.bold' } })),
  ] } })
  return { id: sheetId, url: `https://docs.google.com/spreadsheets/d/${sheetId}/edit` }
}
export const sheetAppend = (id: string, range: string, rows: unknown[][]) =>
  call('docs', `https://sheets.googleapis.com/v4/spreadsheets/${id}/values/${encodeURIComponent(range)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`, { method: 'POST', json: { values: rows } })

/* ── Slides ── */

const SLIDES = 'https://slides.googleapis.com/v1/presentations'
interface SlideElement { objectId: string; shape?: { shapeType?: string; placeholder?: { type?: string }; text?: SlideText }; table?: { tableRows?: { tableCells?: { text?: SlideText }[] }[] }; elementGroup?: { children?: SlideElement[] }; image?: object }
interface SlideText { textElements?: { textRun?: { content?: string }; autoText?: { content?: string } }[] }
interface SlidePage { objectId: string; pageElements?: SlideElement[]; slideProperties?: { notesPage?: { notesProperties?: { speakerNotesObjectId?: string }; pageElements?: SlideElement[] } } }
const slideText = (t?: SlideText) => (t?.textElements ?? []).map(e => e.textRun?.content ?? e.autoText?.content ?? '').join('').replace(/\v/g, '\n').replace(/\n$/, '')
export interface SlideBox { id: string; kind: string; text: string }
export interface Slide { id: string; number: number; boxes: SlideBox[]; notes?: string }
export async function slidesRead(id: string): Promise<{ title: string; slides: Slide[] }> {
  const p = await call<{ title?: string; slides?: SlidePage[] }>('docs', `${SLIDES}/${id}`)
  const boxes = (els: SlideElement[] = []): SlideBox[] => els.flatMap(e =>
    e.elementGroup ? boxes(e.elementGroup.children)
      : e.table ? [{ id: e.objectId, kind: 'table', text: (e.table.tableRows ?? []).map(r => (r.tableCells ?? []).map(c => slideText(c.text)).join(' | ')).join('\n') }]
        : e.shape && (e.shape.text || e.shape.placeholder) ? [{ id: e.objectId, kind: (e.shape.placeholder?.type ?? 'text').toLowerCase(), text: slideText(e.shape.text) }]
          : e.image ? [{ id: e.objectId, kind: 'image', text: '' }] : [])
  return {
    title: p.title ?? '',
    slides: (p.slides ?? []).map((s, i) => {
      const notes = s.slideProperties?.notesPage, said = boxes(notes?.pageElements).find(b => b.id === notes?.notesProperties?.speakerNotesObjectId)?.text
      return { id: s.objectId, number: i + 1, boxes: boxes(s.pageElements), ...(said ? { notes: said } : {}) }
    }),
  }
}
const slidesChange = (id: string, requests: object[]) => call<{ replies?: any[] }>('docs', `${SLIDES}/${id}:batchUpdate`, { method: 'POST', json: { requests } })
export interface NewSlide { title: string; body?: string }
/** Slides with a title and, when there is a body, a text under it, in the presentation's own layouts. */
export async function slidesAdd(id: string, slides: NewSlide[], at?: number) {
  const made = slides.map(s => ({ ...s, id: `devflow_${crypto.randomUUID().replace(/-/g, '')}` }))
  await slidesChange(id, made.flatMap((s, i) => [
    { createSlide: {
      objectId: s.id, ...(at === undefined ? {} : { insertionIndex: at + i }), slideLayoutReference: { predefinedLayout: s.body ? 'TITLE_AND_BODY' : 'TITLE_ONLY' },
      placeholderIdMappings: [{ layoutPlaceholder: { type: 'TITLE', index: 0 }, objectId: `${s.id}_t` }, ...(s.body ? [{ layoutPlaceholder: { type: 'BODY', index: 0 }, objectId: `${s.id}_b` }] : [])],
    } },
    { insertText: { objectId: `${s.id}_t`, text: s.title } }, ...(s.body ? [{ insertText: { objectId: `${s.id}_b`, text: s.body } }] : []),
  ]))
  return made.map(s => s.id)
}
export async function slidesCreate(title: string, slides: NewSlide[] = []) {
  const p = await call<{ presentationId: string; slides?: SlidePage[] }>('docs', SLIDES, { method: 'POST', json: { title } })
  if (slides.length) {
    await slidesAdd(p.presentationId, slides)
    // Google starts a presentation with an empty slide.
    if (p.slides?.[0]) await slidesChange(p.presentationId, [{ deleteObject: { objectId: p.slides[0].objectId } }])
  }
  return { id: p.presentationId, url: `https://docs.google.com/presentation/d/${p.presentationId}/edit` }
}
export async function slidesReplace(id: string, find: string, replace: string): Promise<number> {
  const r = await slidesChange(id, [{ replaceAllText: { containsText: { text: find, matchCase: true }, replaceText: replace } }])
  return r.replies?.[0]?.replaceAllText?.occurrencesChanged ?? 0
}
/** Google refuses to delete the text of a box that has none. */
export const slidesWrite = (id: string, box: SlideBox, text: string) =>
  slidesChange(id, [...(box.text ? [{ deleteText: { objectId: box.id, textRange: { type: 'ALL' } } }] : []), ...(text ? [{ insertText: { objectId: box.id, text } }] : [])])
export const slidesDelete = (id: string, slideId: string) => slidesChange(id, [{ deleteObject: { objectId: slideId } }])

/* ── Forms ── */

const FORMS = 'https://forms.googleapis.com/v1/forms'
interface FormQuestion { questionId: string; required?: boolean; choiceQuestion?: { type?: string; options?: { value?: string; isOther?: boolean }[] }; textQuestion?: object; scaleQuestion?: { low?: number; high?: number }; dateQuestion?: object; timeQuestion?: object; fileUploadQuestion?: object; ratingQuestion?: object; rowQuestion?: { title?: string } }
interface FormItem { title?: string; description?: string; questionItem?: { question: FormQuestion }; questionGroupItem?: { questions?: FormQuestion[]; grid?: { columns?: { options?: { value?: string }[] } } } }
const questionKind = (x: FormQuestion) => (x.choiceQuestion ? (x.choiceQuestion.type ?? 'choice').toLowerCase() : x.textQuestion ? 'text' : x.scaleQuestion ? 'scale' : x.dateQuestion ? 'date' : x.timeQuestion ? 'time' : x.fileUploadQuestion ? 'files' : x.ratingQuestion ? 'rating' : 'other')
export interface FormAnswers { at: string; email?: string; answers: Record<string, string> }
/** A form's questions, and its answers by question, newest first. */
export async function formRead(id: string, limit: number) {
  const form = await call<{ info?: { title?: string; documentTitle?: string; description?: string }; responderUri?: string; linkedSheetId?: string; items?: FormItem[] }>('forms', `${FORMS}/${encodeURIComponent(id)}`)
  const questions = (form.items ?? []).flatMap(item => {
    const grid = item.questionGroupItem, options = grid?.grid?.columns?.options
    return [...(item.questionItem ? [item.questionItem.question] : []), ...(grid?.questions ?? [])].map(x => ({
      id: x.questionId, question: [item.title, x.rowQuestion?.title].filter(Boolean).join(': ') || '(no title)', kind: grid ? 'grid' : questionKind(x), required: !!x.required,
      ...(x.choiceQuestion || options ? { options: (x.choiceQuestion?.options ?? options ?? []).map(o => ('isOther' in o && o.isOther ? 'Other…' : o.value ?? '')) } : {}),
    }))
  })
  // Google gives the answers in no order it promises, so all are read before the newest are picked.
  const all: { lastSubmittedTime: string; respondentEmail?: string; answers?: Record<string, { textAnswers?: { answers?: { value?: string }[] }; fileUploadAnswers?: { answers?: { fileName?: string }[] } }> }[] = []
  let page: string | undefined, more = false
  if (limit) do {
    const r = await call<{ responses?: typeof all; nextPageToken?: string }>('forms', `${FORMS}/${encodeURIComponent(id)}/responses?${q({ pageSize: 1000, pageToken: page })}`)
    all.push(...(r.responses ?? []))
    page = r.nextPageToken
    more = !!page && all.length >= 10_000
  } while (page && !more)
  // Two questions may ask the same thing in the same words.
  const name = new Map(questions.map(x => [x.id, questions.filter(y => y.question === x.question).length > 1 ? `${x.question} [${x.id}]` : x.question]))
  const responses: FormAnswers[] = all.sort((a, b) => b.lastSubmittedTime.localeCompare(a.lastSubmittedTime)).slice(0, limit).map(r => ({
    at: r.lastSubmittedTime, ...(r.respondentEmail ? { email: r.respondentEmail } : {}),
    answers: Object.fromEntries(Object.entries(r.answers ?? {}).map(([k, a]) => [name.get(k) ?? k, [...(a.textAnswers?.answers ?? []).map(x => x.value ?? ''), ...(a.fileUploadAnswers?.answers ?? []).map(x => x.fileName ?? '')].join(', ')])),
  }))
  return { title: form.info?.title ?? form.info?.documentTitle ?? '', ...(form.info?.description ? { description: form.info.description } : {}), answerAt: form.responderUri, ...(form.linkedSheetId ? { spreadsheetId: form.linkedSheetId } : {}), questions, ...(limit ? { responseCount: all.length, ...(more ? { countCut: true } : {}), responses } : {}) }
}

/* ── Contacts ── */

const PEOPLE = 'https://people.googleapis.com/v1'
export interface Contact { name: string; emails: string[]; phones?: string[]; company?: string }
interface PersonResult { person?: { names?: { displayName?: string }[]; emailAddresses?: { value?: string }[]; phoneNumbers?: { value?: string }[]; organizations?: { name?: string }[] } }
let warm: Promise<unknown> | null = null
/** Saved contacts first, then people written to before. Google matches the start of words in names and addresses. */
export async function contactsSearch(text: string, limit = 10): Promise<Contact[]> {
  const ask = (path: string, query: string, readMask: string) => call<{ results?: PersonResult[] }>('contacts', `${PEOPLE}/${path}?${new URLSearchParams({ query, readMask, pageSize: String(Math.min(30, limit)) })}`).then(r => r.results ?? [])
  const both = (query: string) => Promise.all([ask('people:searchContacts', query, 'names,emailAddresses,phoneNumbers,organizations'), ask('otherContacts:search', query, 'names,emailAddresses,phoneNumbers')])
  // Google wants one empty search first, so that it has the newest contacts at hand.
  await (warm ??= both('').catch(e => { warm = null; throw e }))
  const seen = new Set<string>(), out: Contact[] = []
  for (const { person: p } of (await both(text.trim())).flat()) {
    const of = (list?: { value?: string }[]) => [...new Set((list ?? []).flatMap(x => x.value ?? []))]
    const emails = of(p?.emailAddresses), phones = of(p?.phoneNumbers), name = p?.names?.[0]?.displayName ?? '', company = p?.organizations?.[0]?.name
    const key = emails[0]?.toLowerCase() ?? `${name}|${phones[0] ?? ''}`
    if ((!emails.length && !phones.length) || seen.has(key)) continue
    seen.add(key)
    out.push({ name, emails, ...(phones.length ? { phones } : {}), ...(company ? { company } : {}) })
  }
  return out.slice(0, limit)
}

interface FullPerson { names?: { displayName?: string; givenName?: string; familyName?: string }[]; emailAddresses?: { value?: string }[]; phoneNumbers?: { value?: string }[]; organizations?: { name?: string; title?: string }[]; addresses?: { formattedValue?: string }[]; birthdays?: { date?: { year?: number; month?: number; day?: number } }[]; biographies?: { value?: string }[]; urls?: { value?: string }[] }
function toPerson(p: FullPerson): Person {
  const of = (list?: { value?: string }[]) => [...new Set((list ?? []).flatMap(x => x.value ?? []))], n = p.names?.[0], born = p.birthdays?.map(b => b.date).find(d => d?.year && d.month && d.day)
  return { name: n?.displayName ?? '', given: n?.givenName, family: n?.familyName, emails: of(p.emailAddresses), phones: of(p.phoneNumbers), company: p.organizations?.[0]?.name, role: p.organizations?.[0]?.title,
    addresses: (p.addresses ?? []).flatMap(a => a.formattedValue ?? []), birthday: born && [born.year, String(born.month).padStart(2, '0'), String(born.day).padStart(2, '0')].join('-'), note: p.biographies?.[0]?.value, links: of(p.urls) }
}
/** Every saved contact, and everyone else Google remembers from mail. */
export async function allContacts(signal?: AbortSignal): Promise<{ saved: Person[]; others: Person[] }> {
  const all = async (path: string, params: Record<string, string>, key: 'connections' | 'otherContacts') => {
    const out: Person[] = []
    let page: string | undefined
    do {
      signal?.throwIfAborted()
      const r = await patient(() => call<{ connections?: FullPerson[]; otherContacts?: FullPerson[]; nextPageToken?: string }>('contacts', `${PEOPLE}/${path}?${q({ ...params, pageSize: 1000, pageToken: page })}`))
      out.push(...(r[key] ?? []).map(toPerson))
      page = r.nextPageToken
    } while (page)
    return out.sort((a, b) => (a.name || a.emails[0] || '').localeCompare(b.name || b.emails[0] || ''))
  }
  const [saved, others] = await Promise.all([
    all('people/me/connections', { personFields: 'names,emailAddresses,phoneNumbers,organizations,addresses,birthdays,biographies,urls' }, 'connections'),
    all('otherContacts', { readMask: 'names,emailAddresses,phoneNumbers' }, 'otherContacts'),
  ])
  return { saved, others }
}

/* ── Calendar ── */

const CAL = 'https://www.googleapis.com/calendar/v3'
export interface CalEvent { id: string; iCalUID?: string; recurrence?: string[]; originalStartTime?: { date?: string; dateTime?: string; timeZone?: string }; updated?: string; extendedProperties?: { private?: Record<string, string> }; summary?: string; description?: string; location?: string; start: { date?: string; dateTime?: string; timeZone?: string }; end: { date?: string; dateTime?: string; timeZone?: string }; htmlLink?: string; attendees?: { email: string; displayName?: string; self?: boolean; organizer?: boolean; responseStatus?: string }[]; status?: string; hangoutLink?: string; recurringEventId?: string; organizer?: { email?: string; displayName?: string; self?: boolean }; guestsCanModify?: boolean; conferenceData?: { createRequest?: { requestId: string; conferenceSolutionKey: { type: 'hangoutsMeet' } } } | null }
/** Asks Google for a new Meet link on an event. */
export const newMeet = (): Pick<CalEvent, 'conferenceData'> => ({ conferenceData: { createRequest: { requestId: crypto.randomUUID(), conferenceSolutionKey: { type: 'hangoutsMeet' } } } })
/** Without this Google leaves an event's video link as it was. */
const withMeet = (body: Partial<CalEvent>) => ('conferenceData' in body ? '&conferenceDataVersion=1' : '')
export interface Cal { id: string; summary: string; description?: string; summaryOverride?: string; primary?: boolean; selected?: boolean; accessRole: string; timeZone?: string; backgroundColor?: string }
export const calendars = () =>
  call<{ items: Cal[] }>('calendar', `${CAL}/users/me/calendarList?minAccessRole=reader`).then(r => r.items)
/** Every event in a span, however many pages that takes. */
export async function allEvents(calendarId: string, from: string, to: string): Promise<CalEvent[]> {
  const out: CalEvent[] = []
  let page: string | undefined
  do {
    const r = await call<{ items?: CalEvent[]; nextPageToken?: string }>('calendar', `${CAL}/calendars/${encodeURIComponent(calendarId)}/events?${q({ timeMin: from, timeMax: to, singleEvents: true, orderBy: 'startTime', maxResults: 250, pageToken: page })}`)
    out.push(...(r.items ?? []))
    page = r.nextPageToken
  } while (page && out.length < 2000)
  return out
}
/** All there is in a calendar: what repeats comes once with its rule, then the days of it that were changed or taken out. */
export async function allCalendarEvents(calendarId: string, signal?: AbortSignal): Promise<CalEvent[]> {
  const out: CalEvent[] = []
  let page: string | undefined
  do {
    signal?.throwIfAborted()
    const r = await patient(() => call<{ items?: CalEvent[]; nextPageToken?: string }>('calendar', `${CAL}/calendars/${encodeURIComponent(calendarId)}/events?${q({ singleEvents: false, maxResults: 2500, pageToken: page })}`))
    out.push(...(r.items ?? []))
    page = r.nextPageToken
  } while (page)
  return out
}
export const events = (calendarId: string, opts: { from: string; to: string; text?: string; limit?: number }) =>
  call<{ items: CalEvent[] }>('calendar', `${CAL}/calendars/${encodeURIComponent(calendarId)}/events?${q({ timeMin: opts.from, timeMax: opts.to, q: opts.text, singleEvents: true, orderBy: 'startTime', maxResults: opts.limit ?? 50 })}`).then(r => r.items)
/** Events DevFlow marked (extendedProperties.private): a project's meetings, a task's planned time, a deadline, a routine. With `value` null one that repeats comes once, not for each of its days. */
export async function eventsMarked(calendarId: string, key: string, value: string | null, opts: { from?: string; to?: string; limit?: number } = {}) {
  const out: CalEvent[] = []
  let page: string | undefined
  do {
    const r = await call<{ items?: CalEvent[]; nextPageToken?: string }>('calendar', `${CAL}/calendars/${encodeURIComponent(calendarId)}/events?${new URLSearchParams([
      // Google takes only name=value here; for "has this mark at all" every event is read and sorted below.
      ...(value === null ? [] : [['privateExtendedProperty', `${key}=${value}`]]), ['singleEvents', String(value !== null)], ['maxResults', String(Math.min(opts.limit ?? 250, 250))],
      ...(value === null ? [['showDeleted', 'false']] : [['orderBy', 'startTime']]), ...(opts.from ? [['timeMin', opts.from]] : []), ...(opts.to ? [['timeMax', opts.to]] : []), ...(page ? [['pageToken', page]] : []),
    ])}`)
    out.push(...(r.items ?? []).filter(e => value !== null || key in (e.extendedProperties?.private ?? {})))
    page = r.nextPageToken
  } while (page && out.length < (opts.limit ?? 2000))
  return out.filter(e => e.status !== 'cancelled')
}
/** A calendar of DevFlow's own (needs calendar.app.created): DevFlow may make and change it, and nothing else. */
export const calendarCreate = (summary: string, description: string) => call<Cal>('calendar', `${CAL}/calendars`, { method: 'POST', json: { summary, description } })
export const calendarRename = (id: string, summary: string) => call<Cal>('calendar', `${CAL}/calendars/${encodeURIComponent(id)}`, { method: 'PATCH', json: { summary } })
export const calendarExists = (id: string) => call<Cal>('calendar', `${CAL}/calendars/${encodeURIComponent(id)}`).then(() => true, e => { if ((e as GoogleError).status === 404) return false; throw e })
/** Quiet: for DevFlow's own calendar, where nobody is invited. */
export const eventPut = (calendarId: string, body: Partial<CalEvent>, id?: string) =>
  call<CalEvent>('calendar', `${CAL}/calendars/${encodeURIComponent(calendarId)}/events${id ? `/${encodeURIComponent(id)}` : ''}?sendUpdates=none`, { method: id ? 'PATCH' : 'POST', json: body })
export const eventRemove = (calendarId: string, id: string) => call('calendar', `${CAL}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(id)}?sendUpdates=none`, { method: 'DELETE' })
export const eventGet = (calendarId: string, id: string) => call<CalEvent>('calendar', `${CAL}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(id)}`)
/** Guests get Google's invitation and update emails, as they would from Google Calendar. */
export const eventCreate = (calendarId: string, body: Partial<CalEvent>) => call<CalEvent>('calendar', `${CAL}/calendars/${encodeURIComponent(calendarId)}/events?sendUpdates=all${withMeet(body)}`, { method: 'POST', json: body })
/** `notify` sends the guests an email about it. */
export const eventUpdate = (calendarId: string, id: string, body: Partial<CalEvent>, notify = false) => call<CalEvent>('calendar', `${CAL}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(id)}?sendUpdates=${notify ? 'all' : 'none'}${withMeet(body)}`, { method: 'PATCH', json: body })
export const eventDelete = (calendarId: string, id: string) => call('calendar', `${CAL}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(id)}?sendUpdates=all`, { method: 'DELETE' })

/* ── Gmail ── */

/** Who a list of addresses names that can't be one: "Ana <ana@example.com>, bo@example.com" is fine. */
export const badAddress = (list: string) => list.replace(/"[^"]*"/g, '').split(',').map(s => s.trim()).filter(Boolean).find(s => !/^[^<>]*<[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+>$|^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(s))

/** Where the address being typed starts: after the last comma that isn't inside quotes. */
export const lastPerson = (list: string) => { let quoted = false, at = 0; [...list].forEach((c, i) => { if (c === '"') quoted = !quoted; else if (!quoted && /[,;\n]/.test(c)) at = i + 1 }); return at }
/** "Ana Reyes <ana@example.com>", with quotes where the name would be read as two people. */
export const address = (p: { name: string; email: string }) => (p.name ? `${/[",;<>@()]/.test(p.name) ? `"${p.name.replace(/["\\]/g, '')}"` : p.name} <${p.email}>` : p.email)

const GM = 'https://gmail.googleapis.com/gmail/v1/users/me'
export interface Mail { id: string; threadId: string; from: string; to: string; cc?: string; subject: string; date: string; snippet: string; text?: string; labels: string[]
  /** The Message-ID header, which an answer points at. */
  messageId?: string; html?: string; files?: MailFile[]
}
export interface MailFile { id: string; name: string; mime: string; size: number }
const header = (m: any, name: string) => m.payload?.headers?.find((h: any) => h.name.toLowerCase() === name.toLowerCase())?.value ?? ''
const b64url = (s: string) => atob(s.replace(/-/g, '+').replace(/_/g, '/'))
const utf8 = (bin: string) => new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)))
/** The message's plain text, or its HTML with the tags taken out. */
function bodyText(part: any): string {
  if (!part) return ''
  if (part.mimeType === 'text/plain' && part.body?.data) return utf8(b64url(part.body.data))
  const kids = part.parts ?? []
  const plain = kids.map(bodyText).find(Boolean)
  if (plain) return plain
  if (part.mimeType === 'text/html' && part.body?.data) return utf8(b64url(part.body.data)).replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
  return ''
}
/** Google writes the snippet as HTML text: "Don&#39;t". */
const unescape = (s: string) => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
const partsOf = (part: any): any[] => (part ? [part, ...(part.parts ?? []).flatMap(partsOf)] : [])
/** The message as it was written, for reading on screen; agents get only its text. */
const readable = (m: any): Pick<Mail, 'html' | 'files'> => {
  const all = partsOf(m.payload)
  const html = all.find(p => p.mimeType === 'text/html' && p.body?.data && !p.filename)
  return { html: html && utf8(b64url(html.body.data)), files: all.filter(p => p.filename && p.body?.attachmentId).map(p => ({ id: p.body.attachmentId, name: p.filename, mime: p.mimeType, size: p.body.size ?? 0 })) }
}
const toMail = (m: any, full: boolean): Mail => ({
  id: m.id, threadId: m.threadId, from: header(m, 'From'), to: header(m, 'To'), subject: header(m, 'Subject'), date: header(m, 'Date'),
  ...(header(m, 'Cc') ? { cc: header(m, 'Cc') } : {}), ...(header(m, 'Message-ID') ? { messageId: header(m, 'Message-ID') } : {}), snippet: unescape(m.snippet ?? ''), labels: m.labelIds ?? [], ...(full ? { text: bodyText(m.payload).slice(0, 50_000) } : {}),
})
export async function mailSearch(text: string, limit = 20): Promise<Mail[]> {
  const list = await call<{ messages?: { id: string }[] }>('gmail', `${GM}/messages?${q({ q: text, maxResults: limit })}`)
  return Promise.all((list.messages ?? []).map(async m => toMail(await call('gmail', `${GM}/messages/${m.id}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date`), false)))
}
export const mailRead = async (id: string) => toMail(await call('gmail', `${GM}/messages/${id}?format=full`), true)
export interface MailThread { id: string; subject: string; people: string[]; date: number; snippet: string; count: number; unread: boolean; starred: boolean; draft: boolean; labels: string[] }
export interface MailLabel { id: string; name: string; type: 'system' | 'user'; threadsUnread?: number }
const META = ['From', 'To', 'Subject', 'Date'].map(h => `metadataHeaders=${h}`).join('&')
const nameOf = (address: string) => address.replace(/<[^>]*>/, '').replace(/^\s*"?|"?\s*$/g, '').trim() || address.replace(/[<>]/g, '')
export function toThread(t: any, box?: string): MailThread {
  const mails = (t.messages ?? []) as any[]
  const last = mails[mails.length - 1]
  const labels = [...new Set(mails.flatMap(m => (m.labelIds ?? []) as string[]))]
  // In Sent and Drafts every sender is you: who it went to says more.
  const who = mails.map(m => ((box === 'SENT' || box === 'DRAFT') ? `To: ${header(m, 'To').split(',').map(nameOf).join(', ') || 'nobody yet'}` : (m.labelIds ?? []).includes('SENT') ? 'me' : nameOf(header(m, 'From'))))
  return {
    id: t.id, subject: header(mails[0], 'Subject'), people: [...new Set(who)], date: Number(last?.internalDate) || 0, snippet: unescape(last?.snippet ?? t.snippet ?? ''), count: mails.length,
    unread: labels.includes('UNREAD'), starred: labels.includes('STARRED'), draft: labels.includes('DRAFT'), labels,
  }
}
/** One page of conversations: in a label (INBOX, SENT …), or found with Gmail's own search. */
export async function mailThreads(opts: { label?: string; text?: string; page?: string; limit?: number }) {
  const list = await call<{ threads?: { id: string }[]; nextPageToken?: string }>('gmail', `${GM}/threads?${q({ q: opts.text, labelIds: opts.label, maxResults: opts.limit ?? 25, pageToken: opts.page, includeSpamTrash: opts.label === 'SPAM' || opts.label === 'TRASH' || undefined })}`)
  const threads = await eachOf(list.threads ?? [], async t => toThread(await call('gmail', `${GM}/threads/${t.id}?format=metadata&${META}`), opts.label))
  return { threads, nextPageToken: list.nextPageToken }
}
export async function mailThread(id: string): Promise<Mail[]> {
  const t = await call<{ messages?: any[] }>('gmail', `${GM}/threads/${id}?format=full`)
  return (t.messages ?? []).map(m => ({ ...toMail(m, true), ...readable(m) }))
}
/* ── For downloads ── */
export async function threadIds(opts: { label?: string; text?: string; page?: string }): Promise<{ ids: string[]; next?: string }> {
  const r = await patient(() => call<{ threads?: { id: string }[]; nextPageToken?: string }>('gmail', `${GM}/threads?${q({ q: opts.text, labelIds: opts.label, maxResults: 500, pageToken: opts.page, includeSpamTrash: opts.label === 'SPAM' || opts.label === 'TRASH' || undefined })}`))
  return { ids: (r.threads ?? []).map(t => t.id), next: r.nextPageToken }
}
export const threadMessages = async (id: string) => ((await patient(() => call<{ messages?: any[] }>('gmail', `${GM}/threads/${id}?format=metadata&metadataHeaders=Subject`))).messages ?? [])
  .map(m => ({ id: m.id as string, subject: header(m, 'Subject'), at: Number(m.internalDate ?? 0), size: Number(m.sizeEstimate ?? 0), draft: !!m.labelIds?.includes('DRAFT') }))
/** A message just as it was sent, attachments and all: what an .eml file is. */
export const mailRaw = async (id: string) => Uint8Array.from(b64url((await patient(() => call<{ raw: string }>('gmail', `${GM}/messages/${id}?format=raw`))).raw), c => c.charCodeAt(0))

/* ── For notifications: what is new since last time ── */

export const mailProfile = () => call<{ historyId: string }>('gmail', `${GM}/profile`)
/** Mail added to the inbox since `historyId`. Null when Google no longer keeps that far back: start again from now. */
export async function mailAdded(historyId: string): Promise<{ added: { id: string; threadId: string; labels: string[] }[]; historyId: string } | null> {
  const added: { id: string; threadId: string; labels: string[] }[] = []
  let page: string | undefined, last = historyId
  for (let n = 0; n < 5; n++) {
    const r = await call<{ history?: { messagesAdded?: { message: { id: string; threadId: string; labelIds?: string[] } }[] }[]; historyId?: string; nextPageToken?: string }>('gmail', `${GM}/history?${q({ startHistoryId: historyId, historyTypes: 'messageAdded', labelId: 'INBOX', pageToken: page, maxResults: 100 })}`)
      .catch(e => { if ((e as GoogleError).status === 404) return null; throw e })
    if (!r) return null
    for (const h of r.history ?? []) for (const { message: m } of h.messagesAdded ?? []) added.push({ id: m.id, threadId: m.threadId, labels: m.labelIds ?? [] })
    last = r.historyId ?? last
    if (!r.nextPageToken) break
    page = r.nextPageToken
  }
  return { added, historyId: last }
}
export const mailHead = async (id: string) => toMail(await call('gmail', `${GM}/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`), false)

export interface DriveChange { fileId: string; removed?: boolean; file?: { id: string; name: string; webViewLink?: string; ownedByMe?: boolean; sharedWithMeTime?: string; sharingUser?: { displayName?: string; me?: boolean }; modifiedTime?: string; trashed?: boolean } }
export const driveStartToken = (service: GoogleService) => call<{ startPageToken: string }>(service, `${DRIVE}/changes/startPageToken`).then(r => r.startPageToken)
/** Changes since `token`, a few pages at most, and the token to ask from next time. */
export async function driveChanges(service: GoogleService, token: string): Promise<{ changes: DriveChange[]; token: string }> {
  const changes: DriveChange[] = []
  let page = token
  for (let n = 0; n < 5; n++) {
    const r = await call<{ changes?: DriveChange[]; nextPageToken?: string; newStartPageToken?: string }>(service, `${DRIVE}/changes?${q({ pageToken: page, pageSize: 100, spaces: 'drive', fields: 'nextPageToken,newStartPageToken,changes(fileId,removed,file(id,name,webViewLink,ownedByMe,sharedWithMeTime,sharingUser(displayName,me),modifiedTime,trashed))' })}`)
    changes.push(...(r.changes ?? []))
    if (r.newStartPageToken) return { changes, token: r.newStartPageToken }
    if (!r.nextPageToken) break
    page = r.nextPageToken
  }
  return { changes, token: page }
}
export interface DriveComment { id: string; content: string; createdTime: string; author?: { displayName?: string; me?: boolean }; replies?: { id: string; content: string; createdTime: string; author?: { displayName?: string; me?: boolean } }[] }
export const driveComments = (service: GoogleService, fileId: string, since: string) =>
  call<{ comments?: DriveComment[] }>(service, `${DRIVE}/files/${fileId}/comments?${q({ startModifiedTime: since, pageSize: 50, fields: 'comments(id,content,createdTime,author(displayName,me),replies(id,content,createdTime,author(displayName,me)))' })}`).then(r => r.comments ?? [])

export const mailLabels = () => call<{ labels?: MailLabel[] }>('gmail', `${GM}/labels`).then(r => r.labels ?? [])
export const labelCreate = (name: string) => call<MailLabel>('gmail', `${GM}/labels`, { method: 'POST', json: { name, labelListVisibility: 'labelShow', messageListVisibility: 'show' } })
export const labelRename = (id: string, name: string) => call<MailLabel>('gmail', `${GM}/labels/${encodeURIComponent(id)}`, { method: 'PATCH', json: { name } })
export const mailLabel = (id: string) => call<MailLabel>('gmail', `${GM}/labels/${encodeURIComponent(id)}`)
export const mailFile = async (messageId: string, id: string) =>
  Uint8Array.from(b64url((await call<{ data: string }>('gmail', `${GM}/messages/${messageId}/attachments/${id}`)).data), c => c.charCodeAt(0))
export const threadLabel = (id: string, change: { add?: string[]; remove?: string[] }) => call('gmail', `${GM}/threads/${id}/modify`, { method: 'POST', json: { addLabelIds: change.add ?? [], removeLabelIds: change.remove ?? [] } })
/** "Invoice for May, from Ana": how a person knows a conversation. */
/** One conversation as a list shows it: subject, people, date. */
export const threadSummary = async (id: string) => toThread(await call('gmail', `${GM}/threads/${id}?format=metadata&${META}`))
export const threadSummaries = (ids: string[]) => eachOf(ids, threadSummary)
export const threadNames = (ids: string[]) => eachOf(ids, async id => { const t = toThread(await call('gmail', `${GM}/threads/${id}?format=metadata&${META}`)); return `${t.subject || '(no subject)'}, from ${t.people.join(', ')}` })
export const threadTrash = (id: string, out = false) => call('gmail', `${GM}/threads/${id}/${out ? 'untrash' : 'trash'}`, { method: 'POST' })
/** A plain-text message, as Gmail wants it (RFC 2822, base64url). */
const oneLine = (s: string) => s.replace(/[\r\n]+/g, ' ').trim()
export function rawMail(m: { to: string; subject: string; text: string; cc?: string; inReplyTo?: string }) {
  const b64 = (s: string) => bytesToBase64(new TextEncoder().encode(s))
  const enc = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`)
  // One line each, so nothing in a field can add a header of its own.
  m = { ...m, to: oneLine(m.to), subject: oneLine(m.subject), ...(m.cc ? { cc: oneLine(m.cc) } : {}), ...(m.inReplyTo ? { inReplyTo: oneLine(m.inReplyTo) } : {}) }
  const people = (s: string) => s.replace(/(^|,)\s*"?([^",<]*[^\x20-\x7e][^",<]*?)"?\s*(?=<)/g, (_, c, name) => `${c}${c ? ' ' : ''}${enc(name.trim())} `)
  const lines = [`To: ${people(m.to)}`, ...(m.cc ? [`Cc: ${people(m.cc)}`] : []), `Subject: ${enc(m.subject)}`, ...(m.inReplyTo ? [`In-Reply-To: ${m.inReplyTo}`, `References: ${m.inReplyTo}`] : []), 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64(m.text).replace(/.{76}/g, '$&\r\n')]
  return b64(lines.join('\r\n')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
export const draftCreate = (raw: string, threadId?: string) => call<{ id: string; message: { id: string } }>('gmail', `${GM}/drafts`, { method: 'POST', json: { message: { raw, ...(threadId ? { threadId } : {}) } } })
export const draftUpdate = (id: string, raw: string, threadId?: string) => call<{ id: string; message: { id: string } }>('gmail', `${GM}/drafts/${id}`, { method: 'PUT', json: { message: { raw, ...(threadId ? { threadId } : {}) } } })
export const draftDelete = (id: string) => call('gmail', `${GM}/drafts/${id}`, { method: 'DELETE' })
/** The draft a message belongs to: Gmail names the two differently. */
export async function draftOf(messageId: string): Promise<string | null> {
  let page: string | undefined
  do {
    const r = await call<{ drafts?: { id: string; message: { id: string } }[]; nextPageToken?: string }>('gmail', `${GM}/drafts?${q({ maxResults: 100, pageToken: page })}`)
    const hit = r.drafts?.find(d => d.message.id === messageId)
    if (hit) return hit.id
    page = r.nextPageToken
  } while (page)
  return null
}
export const draftSend = (id: string) => call<{ id: string; threadId: string }>('gmail', `${GM}/drafts/send`, { method: 'POST', json: { id } })
/** Drafts with their own ids, newest first. */
export async function draftList(limit = 15) {
  const r = await call<{ drafts?: { id: string }[] }>('gmail', `${GM}/drafts?${q({ maxResults: limit })}`)
  return eachOf(r.drafts ?? [], async d => { const { draftId, to, subject, snippet, date } = await draftGet(d.id); return { draftId, to, subject, snippet, date } })
}
export async function draftGet(id: string) {
  const d = await call<any>('gmail', `${GM}/drafts/${id}?format=full`)
  return { draftId: d.id as string, inReplyTo: header(d.message, 'In-Reply-To') || undefined, ...toMail(d.message, true), files: readable(d.message).files }
}

/* ── Photos: only what the person picks, through Google's own picker, and adding new ones ── */

const PICK = 'https://photospicker.googleapis.com/v1'
export interface PickedItem { id: string; type: 'PHOTO' | 'VIDEO' | string; mediaFile: { baseUrl: string; mimeType: string; filename: string } }
export const pickerStart = (most?: number) => call<{ id: string; pickerUri: string; pollingConfig?: { pollInterval?: string; timeoutIn?: string } }>('photos', `${PICK}/sessions`, { method: 'POST', json: most ? { pickingConfig: { maxItemCount: String(most) } } : {} })
export const pickerState = (id: string) => call<{ mediaItemsSet?: boolean; pollingConfig?: { pollInterval?: string; timeoutIn?: string } }>('photos', `${PICK}/sessions/${id}`)
export async function pickerItems(id: string): Promise<PickedItem[]> {
  const out: PickedItem[] = []
  let page: string | undefined
  do {
    const r = await call<{ mediaItems?: PickedItem[]; nextPageToken?: string }>('photos', `${PICK}/mediaItems?${q({ sessionId: id, pageSize: 100, pageToken: page })}`)
    out.push(...(r.mediaItems ?? []))
    page = r.nextPageToken
  } while (page)
  return out
}
export const pickerEnd = (id: string) => call('photos', `${PICK}/sessions/${id}`, { method: 'DELETE' }).catch(() => {})
/** The picked file itself: full size for a photo, the video file for a video. */
export const pickedBytes = async (item: PickedItem) =>
  new Uint8Array(await (await call<Response>('photos', `${item.mediaFile.baseUrl}=${item.type === 'VIDEO' ? 'dv' : 'd'}`, { raw: true })).arrayBuffer())

/** A picked photo as a JPEG or PNG that fits a screen, whatever the camera made (HEIC, 20 MB …). A GIF keeps moving. */
export async function pickedPicture(item: PickedItem): Promise<{ bytes: Uint8Array; mime: string }> {
  if (item.mediaFile.mimeType === 'image/gif') return { bytes: await pickedBytes(item), mime: 'image/gif' }
  const r = await call<Response>('photos', `${item.mediaFile.baseUrl}=w2560-h2560`, { raw: true })
  return { bytes: new Uint8Array(await r.arrayBuffer()), mime: r.headers.get('content-type')?.split(';')[0] || 'image/jpeg' }
}

const LIBRARY = 'https://photoslibrary.googleapis.com/v1'
/** The upload address answers 401 whatever is wrong. The one that makes items says why, so ask that with nothing to make. */
async function whyNoPhotos(refused: GoogleError): Promise<GoogleError> {
  const e = await call('photos', `${LIBRARY}/mediaItems:batchCreate`, { method: 'POST', json: { newMediaItems: [] } }).then(() => null, (e: GoogleError) => e)
  if (e?.status === 403 && /has not been used|disabled/i.test(e.message)) {
    return new GoogleError('The Photos Library API is off in DevFlow’s Google Cloud project. Turn it on there, wait a few minutes and try again.', 'setup', 403)
  }
  if (e?.code === 'reconnect' || e?.status === 401) {
    await forgetPhotosAdd() // so the next try asks Google again
    return new GoogleError('Google hasn’t allowed DevFlow to add photos. Try again and tick the box for Google Photos when Google asks.', 'reconnect', e.status)
  }
  return e?.status === 403 ? e : refused
}
/** Add one photo or video to the person's Google Photos: the bytes first, then the item made from them. */
export async function photosAdd(file: { name: string; mime: string; bytes: Uint8Array }, watch?: Watch) {
  const sent = await call<Response>('photos', `${LIBRARY}/uploads`, {
    method: 'POST', raw: true, body: file.bytes as BodyInit, watch,
    headers: { 'Content-Type': 'application/octet-stream', 'X-Goog-Upload-Content-Type': file.mime, 'X-Goog-Upload-Protocol': 'raw' },
  }).catch(async (e: GoogleError) => { throw e.status === 401 || e.status === 403 ? await whyNoPhotos(e) : e })
  const uploadToken = await sent.text()
  const r = await call<{ newMediaItemResults?: { status?: { code?: number; message?: string }; mediaItem?: { id: string; productUrl?: string } }[] }>('photos', `${LIBRARY}/mediaItems:batchCreate`, {
    method: 'POST', json: { newMediaItems: [{ simpleMediaItem: { fileName: file.name, uploadToken } }] },
  })
  // The answer is fine as a whole even when the photo was refused.
  const one = r.newMediaItemResults?.[0]
  if (!one?.mediaItem) throw new GoogleError(`Google Photos didn’t take it: ${one?.status?.message ?? 'no reason given'}`)
  return one.mediaItem
}
/** A photo or video DevFlow added, read back. Google gives it an address that works for an hour. */
export async function photosGet(id: string) {
  const item = await call<{ baseUrl: string; mimeType: string }>('photos', `${LIBRARY}/mediaItems/${encodeURIComponent(id)}`)
  const res = await fetch(`${item.baseUrl}=${item.mimeType.startsWith('video/') ? 'dv' : 'd'}`)
  if (!res.ok) throw new GoogleError(`Google Photos didn’t send it (${res.status}).`, 'api', res.status)
  return new Uint8Array(await res.arrayBuffer())
}
