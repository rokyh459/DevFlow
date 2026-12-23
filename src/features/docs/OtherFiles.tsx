import React, { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Download } from 'lucide-react'
import { downloadFiles } from '../../app/downloads'
import { fileSize, plural } from '../../app/format'
import { gunzip, hexOf, looksEncrypted, readSlides, zipFiles, type ZipFile } from '../../core/docs/fileKinds'
import { Button, DataTable, Ghost, type TableColumn } from '../../ui'

/** The kinds of files without a viewer of their own: slides, archives, fonts, and anything else as its bytes. */

/** Why there is nothing to see. `what`: what its name or type says it is, with its article. */
export function NotAsNamed({ what, bytes }: { what: string; bytes: Uint8Array }) {
  return <p className="notice amber file-note"><span>{looksEncrypted(bytes)
    ? `This file says it is ${what}, but its contents are scrambled: the app that saved it has most likely encrypted it. Only that app can open it. Downloading it gives the same scrambled file.`
    : `This file says it is ${what}, but what is in it isn’t one. It may be damaged, or have the wrong name or type.`}</span></p>
}
export const Empty = () => <p className="notice amber file-note"><span>This file is empty (0 bytes), so there is nothing to show. It was probably saved before its contents arrived.</span></p>

function useRead<T>(read: () => Promise<T>, of: unknown) {
  const [got, setGot] = useState<{ of: unknown; data?: T; failed?: boolean }>({ of: null })
  useEffect(() => { let live = true; read().then(data => { if (live) setGot({ of, data }) }, () => { if (live) setGot({ of, failed: true }) }); return () => { live = false } }, [of]) // eslint-disable-line react-hooks/exhaustive-deps
  return got.of === of ? got : { of }
}

export function SlidesView({ bytes }: { bytes: Uint8Array }) {
  const { data, failed } = useRead(() => readSlides(bytes), bytes)
  if (failed) return <NotAsNamed what="a presentation" bytes={bytes} />
  return <Ghost on={!data}><div className="file-slides">
    <p className="muted">The words on each slide. Download the file to see how it looks.</p>
    <ol>{(data ?? [['A title', 'Some words on it'], ['A title', 'Some words on it']]).map((lines, i) => <li key={i} className="card"><span className="faint num">{i + 1}</span><div>{lines.length ? lines.map((l, j) => (j ? <p key={j}>{l}</p> : <h3 key={j}>{l}</h3>)) : <p className="faint">No words on this slide</p>}</div></li>)}</ol>
  </div></Ghost>
}

const ZIP_COLUMNS: TableColumn<ZipFile>[] = [
  { id: 'path', header: 'Name', hideable: false, card: 'title', sortValue: f => f.path, searchValue: f => f.path, cell: f => f.path },
  { id: 'size', header: 'Size', width: '7rem', align: 'end', card: 'meta', sortValue: f => f.size, cell: f => (f.size === null ? '' : fileSize(f.size)) },
]
const saveInside = (bytes: Uint8Array, name: string, some: ZipFile[]) => downloadFiles(some.length === 1 ? some[0].path.split('/').at(-1)! : name.replace(/\.[^.]+$/, ''), async () => {
  const { default: Zip } = await import('jszip'), zip = await Zip.loadAsync(bytes)
  return some.map(f => ({ path: some.length === 1 ? f.path.split('/').at(-1)! : f.path, size: f.size ?? 0, read: () => zip.file(f.path)!.async('uint8array') }))
})
export function ZipView({ bytes, label, children }: { bytes: Uint8Array; label: string; children?: ReactNode }) {
  const { data, failed } = useRead(() => zipFiles(bytes), bytes)
  if (failed) return <NotAsNamed what="an archive" bytes={bytes} />
  return <div className="stack">{children}<DataTable label={`Files in ${label}`} noun={['file', 'files']} data={data ?? []} loading={!data} columns={ZIP_COLUMNS} getRowId={f => f.path} bulkActions={() => [{ id: 'download', label: 'Download', icon: <Download size={15} />, run: async (some, clear) => { if (await saveInside(bytes, label, some)) clear() } }]} cards={false} defaultState={{ pageSize: 50 }} /></div>
}

let fonts = 0
export function FontView({ bytes }: { bytes: Uint8Array }) {
  const [family] = useState(() => `devflow-shown-${++fonts}`)
  const { data, failed } = useRead(async () => { const f = new FontFace(family, bytes.slice().buffer as ArrayBuffer); await f.load(); document.fonts.add(f); return f }, bytes)
  useEffect(() => () => { if (data) document.fonts.delete(data) }, [data])
  if (failed) return <NotAsNamed what="a font" bytes={bytes} />
  return <Ghost on={!data}><div className="card file-font" style={{ fontFamily: `${family}, sans-serif` }}>
    {[48, 28, 18, 14].map(size => <p key={size} style={{ fontSize: size }}>The quick brown fox jumps over the lazy dog</p>)}
    <p style={{ fontSize: 22 }}>ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789 .,:;!?&@#%()</p>
  </div></Ghost>
}

export function GzipView({ bytes, children }: { bytes: Uint8Array; children: (inside: Uint8Array) => ReactNode }) {
  const { data, failed } = useRead(() => gunzip(bytes), bytes)
  if (failed) return <NotAsNamed what="an archive" bytes={bytes} />
  return data ? children(data) : <Ghost><div className="file-bone" /></Ghost>
}

export function BytesView({ bytes, size, name, onDownload }: { bytes: Uint8Array; size?: number; name: string; onDownload: () => void }) {
  const hex = useMemo(() => hexOf(bytes), [bytes]), all = size ?? bytes.length
  return <div className="stack">
    <div className="file-bytes-head"><p className="muted">{looksEncrypted(bytes) ? 'The contents are scrambled, most likely encrypted by the app that saved it. ' : 'DevFlow has no viewer for this kind of file. '}{all > 4096 ? `These are its first ${plural(4096, 'byte')}.` : 'These are its bytes.'}</p><Button size="s" onClick={onDownload} aria-label={`Download ${name}`}>Download</Button></div>
    <pre className="card file-text file-bytes" tabIndex={0}>{hex}</pre>
  </div>
}
