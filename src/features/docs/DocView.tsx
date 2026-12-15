import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { base64ToBytes } from '../../core/github/client'
import { diagramHtml, renderHtmlDoc } from '../../core/docs/render'
import { docCss, liveData } from '../../core/docs/load'
import { escapeHtml } from '../../core/docs/format'
import type { Doc } from '../../core/model/schemas'
import { renderMarkdown } from '../../ui/Markdown'
import { Button, DataTable } from '../../ui'
import { db } from '../../database/db'

/** A Markdown doc in the same look as an HTML one; ```mermaid blocks are drawn. */
export function markdownDocHtml(title: string, body: string) {
  const diagrams: string[] = []
  const source = body.replace(/^```mermaid[^\n]*\n([\s\S]*?)^```[ \t]*$/gm, (_, code) => `\n\nDFDIAGRAM${diagrams.push(diagramHtml(code)) - 1}X\n\n`)
  const html = renderMarkdown(source).replace(/<p>\s*DFDIAGRAM(\d+)X\s*<\/p>/g, (_, n) => diagrams[Number(n)] ?? '')
  return `<header class="hero"><h1>${escapeHtml(title)}</h1></header>${html}`
}

/** A doc drawn in a shadow root, so the app's styles and the doc's can't touch each other. */
export function DocView({ doc }: { doc: Pick<Doc, 'projectId' | 'title' | 'format' | 'body'> }) {
  const host = useRef<HTMLDivElement>(null)
  const live = useLiveQuery(() => liveData(doc.projectId), [doc.projectId])
  const html = useMemo(() => (doc.format === 'html' ? (live === undefined ? null : renderHtmlDoc(doc.body, live)) : markdownDocHtml(doc.title, doc.body)), [doc.format, doc.title, doc.body, live])
  useEffect(() => {
    const el = host.current!
    const root = el.shadowRoot ?? el.attachShadow({ mode: 'open' })
    if (html !== null) root.innerHTML = `<style>${docCss}</style><div class="doc">${html}</div>`
    // "#section" links move inside the doc instead of changing the app's page.
    const onClick = (e: Event) => {
      const link = (e.target as HTMLElement).closest?.('a[href^="#"]')
      if (!link) return
      e.preventDefault()
      root.getElementById(decodeURIComponent(link.getAttribute('href')!.slice(1)))?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
    root.addEventListener('click', onClick)
    return () => root.removeEventListener('click', onClick)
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
  const row = useLiveQuery(async () => (await db.files.get(doc.id)) ?? null, [doc.id])
  const mime = doc.file?.mime ?? ''
  const name = doc.file?.name ?? doc.title
  const isText = /^text\/|json|xml|yaml|javascript/.test(mime) || /\.(md|txt|csv|tsv|json|ya?ml|log|toml|ini)$/i.test(name)
  const isImage = /^image\//.test(mime)
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!row || !(isImage || mime === 'application/pdf')) return
    const u = URL.createObjectURL(new Blob([base64ToBytes(row.data)], { type: mime }))
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [row, mime])
  if (row === undefined) return null
  if (!row) return <p className="notice amber">This file hasn’t reached this device yet. It comes with the next backup.</p>
  if (isImage) return url ? <img className="file-image" src={url} alt={doc.title} /> : null
  if (mime === 'application/pdf') return url ? <iframe className="file-frame" src={url} title={doc.title} /> : null
  if (isText) {
    const text = new TextDecoder().decode(base64ToBytes(row.data))
    if (/\.(csv|tsv)$/i.test(name) || mime === 'text/csv') return <Csv text={text} separator={/\.tsv$/i.test(name) ? '\t' : ','} label={doc.title} />
    let shown = text
    if (/json/.test(mime) || /\.json$/i.test(name)) try { shown = JSON.stringify(JSON.parse(text), null, 2) } catch { /* shown as it is */ }
    return <pre className="card file-text" tabIndex={0}>{shown.slice(0, 500_000)}</pre>
  }
  return <div className="card file-other"><p>This kind of file can’t be shown here.</p><Button onClick={onDownload}>Download {name}</Button></div>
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
  return <DataTable data={rows} columns={columns} getRowId={r => ids.get(r)!} label={label} selectable={false} cards={false} defaultState={{ pageSize: 50 }} pageSizes={[50, 100, 250]} />
}
