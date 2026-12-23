import React, { useEffect, useMemo, useState } from 'react'
import { Copy, Download } from 'lucide-react'
import type { ApiAnswer } from '../../core/api/client'
import { highlightCode } from '../../core/docs/highlight'
import { download, fileSize, plural } from '../../app/format'
import { useUi } from '../../app/state'
import { Card, EmptyState, IconButton, Pill, Segmented } from '../../ui'
import type { Result } from './state'

const header = (a: ApiAnswer, name: string) => a.headers.find(([k]) => k.toLowerCase() === name)?.[1] ?? ''
const CUT = { size: 'Only the first 5 MB is shown.', time: 'It was still sending after 30 seconds. This is what came until then.', broken: 'The connection broke before the end. This is what came until then.' }
/** Colouring more than this makes the page stop. */
const MAX_COLOUR = 200_000, MAX_SHOWN = 500_000
const toneOf = (s: number) => (s < 300 ? 'green' : s < 400 ? 'blue' : s < 500 ? 'amber' : 'red') as 'green' | 'blue' | 'amber' | 'red'
const ofBase64 = (data: string) => Uint8Array.from(atob(data), c => c.charCodeAt(0))

/** What came back. A page is shown as its code, never drawn: it is somebody else's. */
export function Answer({ result, busy }: { result: Result | undefined; busy: boolean }) {
  const [view, setView] = useState<'body' | 'headers'>('body')
  if (!result) return <div className="api-answer">{busy ? <p className="muted" role="status">Waiting for the answer…</p> : <EmptyState compact art="clear" title="No answer yet">Press Send, or Ctrl Enter from any field.</EmptyState>}</div>
  if ('error' in result) return <div className="api-answer" data-old={busy || undefined}><p className="notice red" role="alert"><span>{result.error}</span></p></div>
  const a = result.answer, type = header(a, 'content-type').split(';')[0].trim().toLowerCase()
  return (
    <section className="api-answer" aria-label="Answer" data-old={busy || undefined}>
      <div className="api-facts">
        <Pill tone={toneOf(a.status)}>{a.status} {a.statusText}</Pill>
        <span title={`The first of it came after ${a.first} ms`}>{a.ms < 1000 ? `${a.ms} ms` : `${(a.ms / 1000).toFixed(1)} s`}</span><span>{fileSize(a.size)}</span>
        {a.redirects.length > 0 && <span title={a.redirects.map(r => `${r.status} ${r.url}`).join('\n')}>{plural(a.redirects.length, 'redirect')}</span>}
        <Segmented size="s" label="Part of the answer" value={view} onChange={setView} options={[{ value: 'body', label: 'Body' }, { value: 'headers', label: <>Headers <span className="count">{a.headers.length}</span></> }]} />
      </div>
      {a.cut && <p className="notice amber"><span>{CUT[a.cut]}</span></p>}
      {view === 'headers' ? <Card className="api-headers"><dl>{a.headers.map(([k, v], i) => <React.Fragment key={i}><dt>{k}</dt><dd className="mono">{v}</dd></React.Fragment>)}</dl></Card>
        : <Body key={`${a.url}${a.size}${a.ms}`} answer={a} type={type} />}
    </section>
  )
}

function Body({ answer: a, type }: { answer: ApiAnswer; type: string }) {
  const { text, language } = useMemo(() => {
    const raw = a.text ?? ''
    if (/json/.test(type) || /^\s*[[{]/.test(raw)) try { return { text: JSON.stringify(JSON.parse(raw), null, 2), language: 'json' } } catch { /* as it is */ }
    return { text: raw, language: /html|xml|svg/.test(type) ? 'xml' : /css/.test(type) ? 'css' : /javascript/.test(type) ? 'javascript' : null }
  }, [a])
  const [html, setHtml] = useState<string | null>(null)
  useEffect(() => { let live = true; if (text.length < MAX_COLOUR) highlightCode(text, language).then(h => { if (live) setHtml(h) }, () => {}); return () => { live = false } }, [text, language])
  const save = () => {
    const last = new URL(a.url).pathname.split('/').pop() || 'answer', ext = { 'application/json': '.json', 'text/html': '.html', 'text/csv': '.csv', 'application/pdf': '.pdf', 'image/png': '.png', 'image/jpeg': '.jpg' }[type] ?? ''
    download(last.includes('.') ? last : last + ext, a.base64 !== undefined ? ofBase64(a.base64) : a.text ?? '', 'application/octet-stream')
  }
  if (!a.size) return <p className="muted">It has no body.</p>
  const picture = a.base64 && /^image\/(png|jpeg|gif|webp|avif|x-icon|vnd\.microsoft\.icon)$/.test(type)
  return (
    <div className="api-body">
      <div className="api-body-tools">
        {a.text !== undefined && <IconButton small label="Copy the answer" onClick={() => void navigator.clipboard.writeText(text).then(() => useUi.getState().toast({ text: 'Copied the answer' }))}><Copy size={14} /></IconButton>}
        <IconButton small label="Download the answer" onClick={save}><Download size={14} /></IconButton>
      </div>
      {picture ? <img src={`data:${type};base64,${a.base64}`} alt="The answer" />
        : a.text === undefined ? <p className="muted">This isn’t text ({type || 'of an unknown kind'}). Download it to open it.</p>
        : <pre className="api-code mono" tabIndex={0} aria-label="Answer body">{html && text.length < MAX_COLOUR ? <code className="hl" dangerouslySetInnerHTML={{ __html: html }} /> : <code>{text.slice(0, MAX_SHOWN)}</code>}</pre>}
      {text.length > MAX_SHOWN && <p className="section-hint">The first part is shown. Download it to see all of it.</p>}
    </div>
  )
}
