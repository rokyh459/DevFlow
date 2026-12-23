import { create } from 'zustand'
import { baseOf, Bundle, safeName, type Content, type OutFile } from '../core/export/bundle'
import { addCalendars, addContacts, addDrive, addMail, eventsFile, everyPage, findMail, googleFiles, mailWritten, MOST_MAIL, type EventFormat, type GoogleFormats, type MailFormat, type PeopleFormat } from '../core/export/google'
import { folderFiles, itemsIn, journalWritten, placedFiles, projectFiles, recordFiles, Records, writtenOf, type Kept, type Kind, type Placed, type RecordFormat } from '../core/export/records'
import type { TableFormat } from '../core/export/table'
import { toHtml, type TextFormat, type Written } from '../core/export/texts'
import type { Cal, CalEvent, DriveFile } from '../core/google/api'
import { DRIVE_TYPE } from '../core/google/api'
import type { GoogleService } from '../core/google/config'
import type { Doc, Folder, Journal } from '../core/model/schemas'
import { download, fileSize, plural, todayIso } from './format'
import { useUi } from './state'

/*
 * Every download of DevFlow's goes through here. One file is saved as it is, several as one .zip. What takes longer than
 * a moment is listed in the bottom right corner (Corner.tsx), with how far it is and a way to stop it.
 */

export interface Download { id: number; name: string; done: number; /** null until it is known. */ total: number | null; packing: boolean; abort: AbortController }
export const useDownloads = create<{ list: Download[] }>(() => ({ list: [] }))
let lastId = 0

/** What is quicker than this shows no row: it would only flash. */
const SHOW_AFTER = 400
const AT_ONCE = 4
/** A .zip is made in memory. */
const MAX_ZIP = 1024 ** 3
/** Pressed again to shrink, these only take time. */
const PACKED = /\.(zip|gz|7z|rar|docx|xlsx|pptx|pdf|png|jpe?g|gif|webp|avif|heic|mp[34]|m4[av]|mov|webm|ogg|opus|woff2?)$/i

export interface Result { saved: number; failed: { path: string; reason: string }[] }

/** Reads the files a few at a time and packs them. Those that can't be read are left out and named in a list inside. */
export async function pack(files: OutFile[], { signal, onRead, onPack }: { signal?: AbortSignal; onRead?: (n: number) => void; onPack?: () => void } = {}): Promise<Result & { blob: Blob | null }> {
  const { default: Zip } = await import('jszip'), zip = new Zip(), failed: Result['failed'] = []
  let next = 0, done = 0
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, files.length) }, async () => {
    while (next < files.length) {
      signal?.throwIfAborted()
      const f = files[next++]
      try {
        const content = await f.read()
        zip.file(f.path, content instanceof Blob ? await content.arrayBuffer() : content, { compression: PACKED.test(f.path) ? 'STORE' : 'DEFLATE' })
      } catch (e) { failed.push({ path: f.path, reason: (e as Error)?.message || String(e) }) }
      onRead?.(++done)
    }
  }))
  signal?.throwIfAborted()
  const saved = files.length - failed.length
  if (!saved) return { saved, failed, blob: null }
  if (failed.length) zip.file('Not downloaded.txt', `These files couldn’t be read, so they aren’t in this download:\r\n\r\n${failed.map(f => `${f.path}: ${f.reason}`).join('\r\n')}\r\n`)
  onPack?.()
  const blob = await zip.generateAsync({ type: 'blob', mimeType: 'application/zip' })
  signal?.throwIfAborted()
  return { saved, failed, blob }
}

/**
 * Saves what `make` finds. `name` is what a .zip is called, without its ending. `zip`: also when it is only one file, for
 * what is a folder by itself.
 */
export async function downloadFiles(name: string, make: (signal: AbortSignal) => OutFile[] | Promise<OutFile[]>, { zip = false }: { zip?: boolean } = {}): Promise<boolean> {
  const id = ++lastId, abort = new AbortController(), toast = useUi.getState().toast, file = `${safeName(name, 'Download')}.zip`
  let row: Download = { id, name, done: 0, total: null, packing: false, abort }, listed = false
  const patch = (p: Partial<Download>) => { row = { ...row, ...p }; if (listed) useDownloads.setState(s => ({ list: s.list.map(d => (d.id === id ? row : d)) })) }
  const timer = setTimeout(() => { listed = true; useDownloads.setState(s => ({ list: [...s.list, row] })) }, SHOW_AFTER)
  const again = { label: 'Try again', run: () => void downloadFiles(name, make, { zip }) }
  try {
    const files = await make(abort.signal)
    abort.signal.throwIfAborted()
    if (!files.length) { toast({ text: `There is nothing to download in ${name}.` }); return false }
    const size = files.reduce((n, f) => n + (f.size ?? 0), 0)
    if (size > MAX_ZIP) { toast({ text: `${name} is ${fileSize(size)}. One download can be up to ${fileSize(MAX_ZIP)}: choose fewer files.`, tone: 'error' }); return false }
    patch({ total: files.length })
    if (files.length === 1 && !zip) {
      const [f] = files
      patch({ name: baseOf(f.path) })
      const content: Content = await f.read()
      abort.signal.throwIfAborted()
      download(baseOf(f.path), content as BlobPart, f.type ?? 'application/octet-stream')
      toast({ text: `Downloaded ${baseOf(f.path)}` })
      return true
    }
    const r = await pack(files, { signal: abort.signal, onRead: done => patch({ done }), onPack: () => patch({ packing: true }) })
    if (!r.blob) { toast({ text: `${name} couldn’t be downloaded: ${r.failed[0].reason}`, tone: 'error', action: again }); return false }
    download(file, r.blob, 'application/zip')
    if (r.failed.length) toast({ text: `${file} has ${r.saved} of ${plural(files.length, 'file')}. ${r.failed.length === 1 ? `${baseOf(r.failed[0].path)} couldn’t be read: ${r.failed[0].reason}` : `${r.failed.length} couldn’t be read; a list inside says why.`}`, tone: 'error', action: again })
    else toast({ text: `Downloaded ${file} with ${plural(files.length, 'file')}` })
    return true
  } catch (e) {
    if (abort.signal.aborted) toast({ text: `Stopped downloading ${name}` })
    else toast({ text: `${name} couldn’t be downloaded: ${(e as Error)?.message ?? e}`, tone: 'error', action: again })
    return false
  } finally {
    clearTimeout(timer)
    if (listed) useDownloads.setState(s => ({ list: s.list.filter(d => d.id !== id) }))
  }
}

/**
 * A PDF is made in the browser's print window, which knows every script and keeps the text as text: “Save as PDF” there.
 * `make` gives the texts, and how many files can't be in it.
 */
export async function downloadPdf(name: string, make: (signal: AbortSignal) => Promise<{ texts: Written[]; left?: number }>): Promise<boolean> {
  const id = ++lastId, abort = new AbortController(), toast = useUi.getState().toast
  let listed = false
  const timer = setTimeout(() => { listed = true; useDownloads.setState(s => ({ list: [...s.list, { id, name, done: 0, total: null, packing: false, abort }] })) }, SHOW_AFTER)
  try {
    const { texts, left = 0 } = await make(abort.signal)
    abort.signal.throwIfAborted()
    if (!texts.length) { toast({ text: 'A PDF can’t be made of these files. Download them as they are.' }); return false }
    // The page's own script (tabs, copy buttons) can't run here, and paper has no use for it.
    const html = (await toHtml(texts, safeName(name))).replace(/<script>[\s\S]*?<\/script>/g, '')
    abort.signal.throwIfAborted()
    toast({ text: `Choose “Save as PDF” in the print window.${left ? ` ${plural(left, 'attached file')} ${left === 1 ? 'isn’t' : 'aren’t'} in it.` : ''}` })
    printPage(html)
    return true
  } catch (e) {
    if (abort.signal.aborted) toast({ text: `Stopped making the PDF of ${name}` })
    else toast({ text: `The PDF of ${name} couldn’t be made: ${(e as Error)?.message ?? e}`, tone: 'error', action: { label: 'Try again', run: () => void downloadPdf(name, make) } })
    return false
  } finally {
    clearTimeout(timer)
    if (listed) useDownloads.setState(s => ({ list: s.list.filter(d => d.id !== id) }))
  }
}
/** Prints a page nobody sees. */
export function printPage(html: string) {
  const frame = document.createElement('iframe')
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0'
  frame.src = URL.createObjectURL(new Blob([html], { type: 'text/html' }))
  frame.dataset.print = ''
  frame.onload = () => { frame.contentWindow!.addEventListener('afterprint', () => { URL.revokeObjectURL(frame.src); frame.remove() }); frame.contentWindow!.print() }
  document.body.append(frame)
}

/* ── DevFlow's own things ── */

const NOUN = { note: 'Notes', doc: 'Docs', task: 'Tasks', snippet: 'Snippets' } as const
const PICTURE = ['png', 'jpg', 'webp']
/** One or several notes, docs, tasks or snippets. `format`: a value of recordFormats; without one each in its usual way. */
export function downloadRecords(kept: Kept, format = '', name = kept.items.length === 1 ? nameOf(kept) : `${NOUN[kept.type]} ${todayIso()}`): Promise<boolean> {
  if (kept.type === 'doc' && kept.items.every(d => d.format === 'file')) return downloadFiles(name, () => filesAs(kept.items, format))
  if (format === 'pdf') return downloadPdf(name, async () => { const { texts, files } = await writtenOf(kept); return { texts, left: files.length } })
  return downloadFiles(name, () => recordFiles(kept, (format || undefined) as RecordFormat, name))
}
const nameOf = ({ type, items: [r] }: Kept) => ('title' in r && r.title) || (type === 'note' ? 'Note' : NOUN[type])
/** Attached files: a Google file as what was asked for, a picture in another format, the rest as they are. */
async function filesAs(docs: Doc[], format: string): Promise<OutFile[]> {
  const files = await recordFiles({ type: 'doc', items: docs }, (format || undefined) as RecordFormat)
  if (!PICTURE.includes(format)) return files
  const out = new Bundle()
  for (const f of files) {
    const type = f.type ?? '', as = `image/${format === 'jpg' ? 'jpeg' : format}`
    if (!type.startsWith('image/') || type === as || /\.pdf$/.test(f.path)) out.add('', f.path, f.read, f.type, f.size)
    else out.add('', `${f.path.replace(/\.[^.]+$/, '')}.${format}`, async () => {
      const { convertPicture } = await import('../core/export/pictures')
      return convertPicture(await f.read() as Uint8Array, type, format as 'png')
    }, as, f.size)
  }
  return out.files
}
export const downloadFolder = (f: Folder, as?: string) => downloadFiles(f.name, () => folderFiles(f, (as || undefined) as TextFormat), { zip: true })
export const downloadProjects = (name: string, ids: string[], kinds: readonly Kind[], as?: string, table?: TableFormat) => downloadFiles(name, () => projectFiles(ids, kinds, (as || undefined) as TextFormat, table), { zip: true })
/** Notes or docs of a project as they lie in its folders, or all in one file. `top`: only this folder and what is inside it. */
export const downloadPlaced = (name: string, kept: Placed, folders: Folder[], top: Folder | null, format = '') => /^(|md|docx|html|txt)$/.test(format)
  ? downloadFiles(name, () => placedFiles(kept, folders, top, (format || undefined) as TextFormat), { zip: true }) : downloadRecords(itemsIn(kept, folders, top), format, name)
/** Days of the journal: `format` as for notes. */
export function downloadJournal(list: Journal[], format = '') {
  const texts = journalWritten(list), name = texts.length === 1 ? `Journal ${texts[0].name}` : `Journal ${todayIso()}`
  if (format === 'pdf') return downloadPdf(name, async () => ({ texts }))
  return downloadFiles(name, async () => {
    const out = new Records((format.replace('+', '') || 'md') as TextFormat)
    if (format.endsWith('+')) await out.texts('', name, texts); else for (const t of texts) await out.text('', { ...t, name: texts.length === 1 ? name : t.name })
    return out.files
  })
}

/* ── What Google keeps ── */

/** Collects into a bundle; the rest is as everywhere. */
const collected = (name: string, find: (out: Bundle, signal: AbortSignal) => Promise<unknown>, zip = false) => downloadFiles(name, async signal => { const out = new Bundle(); await find(out, signal); return out.files }, { zip })

export const downloadDrive = (service: GoogleService, files: DriveFile[], format?: string) =>
  collected(files.length === 1 ? files[0].name : `Google Drive ${todayIso()}`, (out, signal) => addDrive(out, '', service, files, signal, format || undefined), files.some(f => f.mimeType === DRIVE_TYPE.folder))
/** All of a list, also what isn't loaded yet. */
export const downloadDriveList = (name: string, service: GoogleService, load: (page?: string) => Promise<{ items: DriveFile[]; next?: string }>, format?: string) =>
  collected(name, async (out, signal) => addDrive(out, '', service, await everyPage(load, signal), signal, format || undefined), true)

const cutMail = () => useUi.getState().toast({ text: `There is more mail than one download can take: you get the newest ${MOST_MAIL} conversations. For older ones, search with before: and download what it finds.` })
export const downloadMail = (name: string, ids: string[], format = '') => format !== 'pdf' ? collected(name, (out, signal) => addMail(out, '', ids, signal, (format || 'eml') as MailFormat, name))
  : downloadPdf(name, async signal => {
    const got = await mailWritten(ids, signal), bad = got.find(c => 'failed' in c)
    if (bad && 'failed' in bad) throw bad.failed
    return { texts: got.flatMap(c => ('texts' in c ? c.texts : [])) }
  })
export const downloadMailbox = (name: string, opts: { label?: string; text?: string }, format = '') => collected(name, async (out, signal) => {
  const { ids, cut } = await findMail(opts, signal)
  if (cut) cutMail()
  await addMail(out, '', ids, signal, (format || 'eml') as MailFormat, name)
}, format !== 'mbox')
export const downloadCalendars = (name: string, list: Cal[], span?: { from: string; to: string }, format = '') => collected(name, (out, signal) => addCalendars(out, '', list, signal, span, (format || 'ics') as EventFormat))
export const downloadEvents = (list: CalEvent[], format = '') => { const name = list.length === 1 ? list[0].summary || 'Event' : `Events ${todayIso()}`; return downloadFiles(name, () => [eventsFile(list, name, (format || 'ics') as EventFormat)]) }
export const downloadContacts = (format = '') => collected(`Google Contacts ${todayIso()}`, (out, signal) => addContacts(out, '', signal, (format || undefined) as PeopleFormat))
export const downloadPhotos = (docs: Doc[], format = '') => downloadRecords({ type: 'doc', items: docs }, format, docs.length === 1 ? docs[0].title : `Photos ${todayIso()}`)
export const downloadGoogle = (services: GoogleService[], as?: GoogleFormats) => downloadFiles(`Google ${todayIso()}`, signal => googleFiles(services, signal, cutMail, as), { zip: true })
