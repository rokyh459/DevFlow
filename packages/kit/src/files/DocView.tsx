import { isDrawing } from '@devflow/core/drawing/scene'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { bytesToBase64 } from '@devflow/core/b64'
import { base64ToBytes } from '@devflow/core/github/bytes'
import { isTextName, looksEncrypted, looksLikeText, sniffType, typeOfFile } from '@devflow/core/docs/fileKinds'
import { liveData } from '@devflow/core/docs/load'
import { readerHtml, renderDocMarkdown, type ReaderParts } from '@devflow/core/docs/markdown'
import { readerCss } from '@devflow/core/docs/readerAssets'
import { enhanceReader } from '@devflow/core/docs/readerScript'
import { highlightIn } from '@devflow/core/docs/highlight'
import type { Doc } from '@devflow/core/model/schemas'
import { columnName, MAX_COLUMNS, MAX_ROWS, readXlsx, type XlsxSheet } from '@devflow/core/docs/xlsx'
import { Button, DataTable, Dropdown, type TableColumn, Ghost, useGhosted } from '@devflow/ui'
import { useUi } from '../data/state'
import DOMPurify from 'dompurify'
import { PageFrame } from './PageFrame'
import { PdfView } from './PdfView'
import { BytesView, Empty, FontView, GzipView, NotAsNamed, SlidesView, ZipView } from './OtherFiles'
import { connectServices, useGoogle } from '../google/google'
import { addsPhotos, serviceOn } from '@devflow/core/google/auth'
import { loadFromGoogle } from '@devflow/core/google/files'
import { FILE } from '../code/samples'
import { CELLS, DOC_TEXT } from '../data/samples'
import { AudioPlayer, ImageViewer, VideoPlayer } from './MediaPlayer'
import { db } from '@devflow/core/database/db'
import { isOn } from '@devflow/core/modules/flags'
import { Slot } from '../registry/slots'

const CODE = FILE('').text
const COPY_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></svg>'

/** The app's skeleton (ui.css) can't reach into the reader, so it brings the same paint. */
const GHOST_CSS = `.reader-wrap *, .reader-wrap { color: transparent !important; transition: none !important; text-decoration: line-through 0.7em var(--bone) !important; text-decoration-skip-ink: none !important; }
.reader-wrap :is(svg, img, button, hr) { visibility: hidden; }
.reader-wrap a { background: none !important; }
.reader-wrap ::marker, .reader-wrap li::before { color: transparent !important; background: none !important; }`

type Shown = Pick<Doc, 'projectId' | 'title' | 'format' | 'body'> & { description?: string }

/**
 * A doc in the reader (title, description, the article, "On this page", previous and next), drawn in a shadow
 * root so the app's styles and the doc's can't touch each other. Markdown is rendered with DevFlow's blocks;
 * the 'raw' format is HTML that is already safe (a Word file).
 */
export function DocView({ doc, pager, nav, meta, copyable = false }: { doc: Shown; pager?: ReaderParts['pager']; nav?: ReaderParts['nav']; meta?: string; copyable?: boolean }) {
  const host = useRef<HTMLDivElement>(null)
  const live = useLiveQuery(() => liveData(doc.projectId), [doc.projectId]), ghosted = useGhosted()
  const html = useMemo(() => {
    const raw = (doc.format as string) === 'raw'
    const { html: body, toc } = raw ? { html: doc.body, toc: [] } : renderDocMarkdown(doc.body, live ?? null)
    const actions = copyable ? `<button type="button" class="reader-btn" data-act="copy">${COPY_ICON}Copy Markdown</button>` : ''
    return readerHtml({ title: doc.title, description: doc.description, body, toc, actions, pager, nav, meta })
  }, [doc.format, doc.title, doc.description, doc.body, live, pager?.prev?.href, pager?.next?.href, copyable, meta, JSON.stringify(nav)])
  useEffect(() => {
    const el = host.current!
    const root = el.shadowRoot ?? el.attachShadow({ mode: 'open' })
    // In the app the page already has its padding: the reader fills the content width like every other page.
    root.innerHTML = `<style>${readerCss}\n.reader { padding: var(--reader-top, 0.5rem) 0 3rem; } .reader-aside { top: var(--reader-stick, 2rem); max-height: var(--reader-view, calc(100dvh - 4rem)); }${ghosted ? GHOST_CSS : ''}</style>${html}`
    const undo = enhanceReader(root)
    void highlightIn(root)
    const onClick = (e: Event) => {
      if (!(e.target as HTMLElement).closest?.('[data-act="copy"]')) return
      navigator.clipboard.writeText(doc.body).then(() => useUi.getState().toast({ text: 'Markdown copied' }), () => useUi.getState().toast({ text: 'Can’t copy here' }))
    }
    root.addEventListener('click', onClick)
    return () => { undo(); root.removeEventListener('click', onClick) }
  }, [html])
  useEffect(() => {
    const apply = () => { host.current!.dataset.theme = document.documentElement.dataset.theme }
    apply()
    const mo = new MutationObserver(apply)
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => mo.disconnect()
  }, [])
  return <div ref={host} className="doc-host" data-testid="doc" />
}

/** An attached file: shown when the browser can do that safely, otherwise offered as a download. */
export function FileView({ doc, onDownload }: { doc: Doc; onDownload: () => void }) {
  const row = useLiveQuery(async () => (doc.file?.linked ? null : (await db.files.get(doc.id)) ?? null), [doc.id, doc.file?.linked])
  if (doc.file?.linked) return isOn('google') ? <Slot name="linkedFile" doc={doc} /> : <KeptOff place="Google Drive" />
  if (row === undefined) return <Ghost><FileShape name={doc.file?.name ?? doc.title} mime={doc.file?.mime ?? ''} /></Ghost>
  if (!row && (doc.file?.store === 'drive' || doc.file?.store === 'photos')) return <FromGoogle doc={doc} />
  if (!row) return <p className="notice amber">Not on this device yet. It comes with the next backup.</p>
  if (doc.file?.written === 'md') return <DocView doc={{ ...doc, format: 'md', body: new TextDecoder().decode(base64ToBytes(row.data)) }} copyable />
  return <FileContents data={row.data} name={doc.file?.name ?? doc.title} mime={doc.file?.mime ?? ''} title={doc.title} projectId={doc.projectId} onDownload={onDownload} />
}

/**
 * What is in a file, wherever it came from: every kind is shown as well as it can be, and a file that is empty, damaged
 * or encrypted says so. `data` is base64. `size` when `data` is only the beginning of a bigger file.
 */
export function FileContents({ data, name, mime: said, title, projectId = null, size, onDownload }: { data: string; name: string; mime: string; title: string; projectId?: string | null; size?: number; onDownload: () => void }) {
  const bytes = useMemo(() => base64ToBytes(data), [data]), mime = useMemo(() => typeOfFile(name, said, bytes), [name, said, bytes])
  const cut = size !== undefined && size > bytes.length, is = sniffType(bytes)
  const text = useMemo(() => (looksLikeText(bytes) ? new TextDecoder().decode(bytes.subarray(0, cut ? 500_000 : bytes.length)) : null), [bytes])
  if (!bytes.length) return <Empty />
  if (!cut) {
    // Office files are zips; before 2007, or with a password, something of their own.
    const office = /\.docx$/i.test(name) || mime.endsWith('.wordprocessingml.document') ? 'word' : /\.xls[xm]$/i.test(name) || mime.endsWith('.spreadsheetml.sheet') ? 'excel' : /\.pptx$/i.test(name) || mime.endsWith('.presentationml.presentation') ? 'slides' : null
    if (mime === 'application/pdf' || (/\.pdf$/i.test(name) && !/^(image|audio|video)\//.test(mime))) return is === 'application/pdf' ? <PdfView data={data} title={title} onDownload={onDownload} /> : <NotAsNamed what="a PDF" bytes={bytes} />
    if (/^(image|audio|video)\//.test(mime)) return <MediaFile {...{ data, bytes, name, mime, title, onDownload }} />
    if (is === 'application/x-ole-storage' && (office || /\.(doc|xls|ppt)$/i.test(name))) return <div className="card file-other"><p>{office ? 'Password protected.' : 'Office files from before 2007 can’t be shown.'} Download it to open it.</p><Button onClick={onDownload}>Download {name}</Button></div>
    if (office && is !== 'application/zip') return <NotAsNamed what={{ word: 'a Word file', excel: 'an Excel file', slides: 'a presentation' }[office]} bytes={bytes} />
    if (office === 'excel') return <ExcelView data={data} title={title} />
    if (office === 'word') return <WordView data={data} title={title} />
    if (office === 'slides') return <SlidesView bytes={bytes} />
    if (is === 'application/zip') return <ZipView bytes={bytes} label={name} />
    if (is === 'application/gzip' && !/\.(tgz|tar\.gz)$/i.test(name)) return <GzipView bytes={bytes}>{inside => <FileContents data={bytesToBase64(inside)} name={name.replace(/\.gz$/i, '')} mime="" title={title} projectId={projectId} onDownload={onDownload} />}</GzipView>
    if (/font/.test(mime) || /\.(woff2?|ttf|otf)$/i.test(name)) return <FontView bytes={bytes} />
  }
  // Text that isn't UTF-8 (an old Windows file) still reads better as letters than as bytes.
  const shown = text ?? (isTextName(name) && !bytes.subarray(0, 8192).includes(0) && !looksEncrypted(bytes) ? new TextDecoder('windows-1252').decode(bytes) : null)
  if (shown === null) return <BytesView {...{ bytes, size, name, onDownload }} />
  const note = cut && <p className="muted">Showing the beginning. Download it for the rest.</p>
  if (!cut && (/\.html?$/i.test(name) || mime === 'text/html')) return <PageFrame className="page-doc" html={shown} title={title} />
  if (/\.(md|markdown)$/i.test(name) || mime === 'text/markdown') return <>{note}<DocView doc={{ projectId, title, format: 'md', body: shown }} /></>
  if (/\.(csv|tsv)$/i.test(name) || mime === 'text/csv') return <>{note}<Csv text={shown} separator={/\.tsv$/i.test(name) ? '\t' : ','} label={title} /></>
  let pretty = shown
  if (!cut && (/json/.test(mime) || /\.json$/i.test(name))) try { pretty = JSON.stringify(JSON.parse(shown), null, 2) } catch { /* shown as it is */ }
  return <>{note}<pre className="card file-text" tabIndex={0}>{pretty.slice(0, 500_000)}</pre></>
}

/** A picture, a video or a sound, or why this browser can't show it. `src` for one that is read as it plays. */
export function MediaFile({ data = '', bytes, src, name, mime, title, onDownload }: { data?: string; bytes?: Uint8Array; src?: string; name: string; mime: string; title: string; onDownload: () => void }) {
  const [made, setUrl] = useState<string | null>(null), [failed, setFailed] = useState(false), url = src ?? made
  useEffect(() => {
    setFailed(false)
    if (!bytes) return
    const u = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }))
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [bytes, mime])
  const kind = mime.startsWith('audio/') ? 'audio' : mime.startsWith('video/') ? 'video' : 'image'
  if (failed) {
    const real = !bytes || sniffType(bytes)?.startsWith(`${kind}/`) || !looksEncrypted(bytes) && /heic|heif|tiff|photoshop|matroska|msvideo|quicktime/.test(mime)
    return real ? <div className="card file-other"><p>This browser can’t {kind === 'image' ? 'draw this kind of picture' : `play this kind of ${kind === 'audio' ? 'sound' : 'video'}`}.</p><Button onClick={onDownload}>Download {name}</Button></div>
      : <NotAsNamed what={{ image: 'a picture', video: 'a video', audio: 'a sound' }[kind]} bytes={bytes!} />
  }
  if (!url) return null
  return <div className="file-media" onErrorCapture={() => setFailed(true)}>{kind === 'image' ? <ImageViewer src={url} title={title} drawing={isDrawing({ name, mime })} onDownload={onDownload} />
    : kind === 'audio' ? <AudioPlayer src={url} data={data} title={name} onDownload={onDownload} /> : <VideoPlayer src={url} title={title} onDownload={onDownload} />}</div>
}

/** Roughly what a file will look like, by its name and type: for its skeleton, before any of it is here. */
export function FileShape({ name, mime }: { name: string; mime: string }) {
  if (/^(image|video)\//.test(mime)) return <div className="file-bone" />
  if (mime === 'application/pdf' || mime.endsWith('.presentation') || /\.pdf$/i.test(name)) return <div className="file-bone page" />
  if (/\.(md|markdown|docx)$/i.test(name) || !mime || /document|markdown/.test(mime)) return <DocView doc={{ projectId: null, title: name, format: 'md', body: DOC_TEXT }} />
  return <pre className="card file-text">{CODE}</pre>
}

/** A file kept in a part of Google that is turned off. */
const KeptOff = ({ place }: { place: string }) => <p className="notice amber">Kept in {place}, which is turned off. Turn it on in <a href="#/settings/modules">Settings → Modules</a> to open it here.</p>

/** A file kept in Google Drive or Google Photos that isn't on this computer yet: fetched once, then shown like any other. */
function FromGoogle({ doc }: { doc: Doc }) {
  const google = useGoogle()
  const [error, setError] = useState<string | null>(null)
  const photos = doc.file?.store === 'photos', place = photos ? 'Google Photos' : 'Google Drive'
  const off = !serviceOn(photos ? 'photos' : 'drive'), connected = photos ? addsPhotos(google) : !!google?.services.includes('drive')
  useEffect(() => {
    if (!connected) return
    let live = true
    loadFromGoogle(doc).catch(e => { if (live) setError((e as Error).message) })
    return () => { live = false }
  }, [connected, doc.id])
  if (google === undefined) return <Ghost><FileShape name={doc.file?.name ?? doc.title} mime={doc.file?.mime ?? ''} /></Ghost>
  if (off) return <KeptOff place={place} />
  if (!connected && photos) return <div className="card file-other"><p>Allow Google Photos access to open it here.</p><Button onClick={() => void connectServices(['photos'], { addPhotos: true })}>Connect Google Photos</Button></div>
  if (!connected) return <p className="notice amber">Kept in Google Drive. Connect it in <a href="#/settings/connections">Settings → Connections</a> to open it here.</p>
  if (error) return <p className="notice amber">This file couldn’t be fetched from {place}: {error}</p>
  return <Ghost><FileShape name={doc.file?.name ?? doc.title} mime={doc.file?.mime ?? ''} /></Ghost>
}

/** A Word document (.docx), turned into HTML on this device; its pictures come along. Layout is simplified. */
function WordView({ data, title }: { data: string; title: string }) {
  const [html, setHtml] = useState<string | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    let live = true
    import('mammoth/mammoth.browser.js').then(m => m.convertToHtml({ arrayBuffer: base64ToBytes(data).buffer as ArrayBuffer }))
      .then(r => { if (live) setHtml(DOMPurify.sanitize(r.value, { FORBID_TAGS: ['style', 'form'], FORBID_ATTR: ['style'] })) }, () => { if (live) setError(true) })
    return () => { live = false }
  }, [data])
  if (error) return <p className="notice amber">Can’t be read. Download it to open it.</p>
  return <Ghost on={html === null}><DocView doc={html === null ? { projectId: null, title, format: 'md', body: DOC_TEXT } : { projectId: null, title, format: 'raw' as 'md', body: html }} /></Ghost>
}

/** An Excel file (.xlsx), read on this device: the cells of each sheet, under Excel's own letters and numbers. */
function ExcelView({ data, title }: { data: string; title: string }) {
  const [sheets, setSheets] = useState<XlsxSheet[] | null>(null)
  const [error, setError] = useState(false)
  const [at, setAt] = useState(0)
  useEffect(() => {
    let live = true
    setSheets(null); setError(false); setAt(0)
    readXlsx(base64ToBytes(data)).then(s => { if (live) setSheets(s) }, () => { if (live) setError(true) })
    return () => { live = false }
  }, [data])
  if (error) return <p className="notice amber">Can’t be read. Download it to open it.</p>
  if (!sheets) return <Ghost><div className="stack excel"><Cells rows={CELLS.shown} label={title} /></div></Ghost>
  const sheet = sheets[at]
  if (!sheet) return <p className="muted">There are no cells in this file.</p>
  return (
    <Ghost on={false}><div className="stack excel">
      {sheets.length > 1 && <Dropdown size="s" label="Sheet" value={String(at)} onChange={v => v && setAt(Number(v))} options={sheets.map((s, i) => ({ value: String(i), label: s.name }))} />}
      {sheet.cut && <p className="notice amber">This sheet is very big: the first {MAX_ROWS.toLocaleString()} rows and {MAX_COLUMNS} columns are shown. Download it for the rest.</p>}
      <Cells key={at} rows={sheet.rows} label={`${title}, ${sheet.name}`} />
    </div></Ghost>
  )
}
type CellRow = { n: number; cells: string[] }
function Cells({ rows, label }: { rows: string[][]; label: string }) {
  const data = useMemo(() => rows.map((cells, i): CellRow => ({ n: i + 1, cells })).filter(r => r.cells.some(Boolean)), [rows])
  const columns = useMemo<TableColumn<CellRow>[]>(() => [
    { id: 'n', header: '#', width: '3.5rem', hideable: false, exportValue: r => r.n, cell: r => <span className="faint num">{r.n}</span> },
    ...(rows[0] ?? []).map((_, i) => ({ id: String(i), header: columnName(i), card: i ? undefined : 'title' as const, // the table gives A its readable width, not the row numbers
      cell: (r: CellRow) => r.cells[i], searchValue: (r: CellRow) => r.cells[i] })),
  ], [rows])
  return <DataTable data={data} columns={columns} getRowId={r => String(r.n)} label={label} cards={false} defaultState={{ pageSize: 50 }} pageSizes={[50, 100, 250]} empty={{ title: 'This sheet is empty' }} />
}

/** Comma-separated values, with quoted fields. */
export function parseCsv(text: string, separator = ','): string[][] {
  const rows: string[][] = [[]]
  let field = '', quoted = false
  const push = () => { rows[rows.length - 1].push(field); field = '' }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) { if (c !== '"') field += c; else if (text[i + 1] === '"') { field += '"'; i++ } else quoted = false }
    else if (c === '"' && !field) quoted = true
    else if (c === separator) push()
    else if (c === '\n') { push(); rows.push([]) }
    else if (c !== '\r') field += c
  }
  push()
  return rows.filter(r => r.length > 1 || r[0])
}

function Csv({ text, separator, label }: { text: string; separator: string; label: string }) {
  const [head = [], ...rows] = useMemo(() => parseCsv(text, separator), [text, separator])
  const columns = useMemo(() => head.map((h, i) => ({
    id: String(i), header: h || `Column ${i + 1}`, cell: (r: string[]) => r[i] ?? '',
    sortValue: (r: string[]) => { const v = r[i] ?? ''; return v !== '' && !Number.isNaN(Number(v)) ? Number(v) : v }, searchValue: (r: string[]) => r[i] ?? '',
  })), [head.join('\0')])
  const ids = useMemo(() => new Map(rows.map((r, i) => [r, String(i)])), [rows])
  return <DataTable data={rows} columns={columns} getRowId={r => ids.get(r)!} label={label} cards={false} defaultState={{ pageSize: 50 }} pageSizes={[50, 100, 250]} />
}
