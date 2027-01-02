import React, { useMemo, useRef, useState } from 'react'
import { BookmarkPlus, CircleCheck, CircleSlash, CircleX, Copy, Download } from 'lucide-react'
import type { ApiAnswer, Timing } from '@devflow/core/api/client'
import type { Outcome } from '@devflow/core/api/run'
import { FindBox, useColours, useMarks } from '@devflow/kit/code/CodeText'
import { download, fileSize, plural } from '@devflow/kit/data/format'
import { useUi } from '@devflow/kit/data/state'
import { EmptyState, IconButton, Pill, Popover, Segmented } from '@devflow/ui'
import { ToolSlot, Tools } from './fields'

const header = (a: ApiAnswer, name: string) => a.headers.find(([k]) => k.toLowerCase() === name)?.[1] ?? ''
export const typeOf = (a: ApiAnswer) => header(a, 'content-type').split(';')[0].trim().toLowerCase()
const CUT = { size: 'First 5 MB shown.', time: 'Timed out. Partial answer.', broken: 'Connection lost. Partial answer.' }
const MAX_SHOWN = 500_000
export const toneOf = (s: number) => (s < 300 ? 'green' : s < 400 ? 'blue' : s < 500 ? 'amber' : 'red') as 'green' | 'blue' | 'amber' | 'red'
const ofBase64 = (data: string) => Uint8Array.from(atob(data), c => c.charCodeAt(0))
const span = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`)
type View = 'body' | 'cookies' | 'headers' | 'tests' | 'console'

export function Answer({ result, busy, first, onExample }: { /** Nothing was made here yet. */ first?: boolean; result: Outcome | undefined; busy: boolean; onExample?: (a: ApiAnswer) => void }) {
  const [asked, setView] = useState<View>('body'), [slot, setSlot] = useState<HTMLElement | null>(null)
  if (!result) return <div className="api-answer api-answer-none">{busy ? <p className="muted" role="status">Waiting for the answer…</p>
    : <EmptyState art="link" title="No answer yet">{first ? 'Send a request, or paste a cURL command.' : 'Send the request to see it here.'}</EmptyState>}</div>
  const a = result.answer, failed = result.tests.filter(t => !t.ok).length, cookies = a?.headers.filter(([k]) => k.toLowerCase() === 'set-cookie') ?? []
  const count = (n: number) => (n ? <span className="count">{n}</span> : null)
  const views: { value: View; label: React.ReactNode }[] = [
    ...(a ? [{ value: 'body' as const, label: 'Body' }, ...(cookies.length ? [{ value: 'cookies' as const, label: <>Cookies {count(cookies.length)}</> }] : []), { value: 'headers' as const, label: <>Headers {count(a.headers.length)}</> }] : []),
    ...(result.tests.length ? [{ value: 'tests' as const, label: <>Tests <span className="count" data-tone={failed ? 'red' : 'green'}>{result.tests.length - failed}/{result.tests.length}</span></> }] : []),
    ...(result.wire || result.logs.length ? [{ value: 'console' as const, label: <>Console {count(result.logs.length)}</> }] : []),
  ]
  const view = views.some(v => v.value === asked) ? asked : views[0]?.value
  return (
    <section className="api-answer" aria-label="Answer" data-old={busy || undefined}>
      {result.skipped && <p className="notice"><span>Its script said not to send it.</span></p>}
      {result.error && <p className="notice red" role="alert"><span>{result.error}</span></p>}
      {(a || views.length > 0) && <div className="api-facts">
        {views.length > 0 && <Segmented<View> size="s" label="Part of the answer" value={view!} onChange={setView} options={views} />}
        <span ref={setSlot} className="api-facts-tools" />
        {a && <span className="api-numbers">
          <Pill tone={toneOf(a.status)}>{a.status} {a.statusText}</Pill>
          {a.timing ? <Popover label="Where the time went" trigger={p => <button type="button" className="api-fact" {...p}>{span(a.ms)}</button>}><Times t={a.timing} secure={a.url.startsWith('https:')} /></Popover> : <span>{span(a.ms)}</span>}
          <span>{fileSize(a.size)}</span>
          {a.redirects.length > 0 && <Popover label="Redirects" trigger={p => <button type="button" className="api-fact" {...p}>{plural(a.redirects.length, 'redirect')}</button>}><ol className="api-hops">{a.redirects.map((r, i) => <li key={i}><Pill tone="blue">{r.status}</Pill><span className="mono">{r.url}</span></li>)}<li><Pill tone={toneOf(a.status)}>{a.status}</Pill><span className="mono">{a.url}</span></li></ol></Popover>}
        </span>}
      </div>}
      {a?.cut && <p className="notice amber"><span>{CUT[a.cut]}</span></p>}
      <ToolSlot value={slot}>
      {a && view === 'headers' && <><Tools><CopyIt what="headers" text={a.headers.map(([k, v]) => `${k}: ${v}`).join('\n')} /></Tools><dl className="api-headers">{a.headers.map(([k, v], i) => <div key={i}><dt className="mono">{k}</dt><dd className="mono">{v}</dd></div>)}</dl></>}
      {a && view === 'cookies' && <><Tools><CopyIt what="cookies" text={cookies.map(([, v]) => v).join('\n')} /></Tools><dl className="api-headers">{cookies.map(([, v], i) => { const [first, ...rest] = v.split(';'), at = first.indexOf('='); return <div key={i}><dt className="mono">{first.slice(0, at)}</dt><dd className="mono">{first.slice(at + 1)}{rest.length > 0 && <span className="faint"> {rest.join(' · ')}</span>}</dd></div> })}</dl></>}
      {view === 'tests' && <><Tools><CopyIt what="test results" text={result.tests.map(t => `${t.skipped ? 'Skipped' : t.ok ? 'Passed' : 'Failed'}: ${t.name}${t.error ? ` (${t.error})` : ''}`).join('\n')} /></Tools><ul className="api-tests">{result.tests.map((t, i) => <li key={i} data-ok={t.skipped ? undefined : t.ok}>{t.skipped ? <CircleSlash size={15} aria-label="Skipped" /> : t.ok ? <CircleCheck size={15} aria-label="Passed" /> : <CircleX size={15} aria-label="Failed" />}<span>{t.name}{t.error && <span className="muted">{t.error}</span>}</span></li>)}</ul></>}
      {view === 'console' && <Console result={result} />}
      {a && view === 'body' && <Body key={`${a.url}${a.size}${a.ms}`} answer={a} type={typeOf(a)} onExample={onExample} />}
      </ToolSlot>
    </section>
  )
}

function Times({ t, secure }: { t: Timing; secure: boolean }) {
  const ready = t.tls ?? t.connect ?? t.dns ?? 0
  const rows = [['Looking up the name', 0, t.dns ?? 0], ['Connecting', t.dns ?? 0, t.connect ?? t.dns ?? 0], ...(secure ? [['Setting up encryption', t.connect ?? 0, t.tls ?? t.connect ?? 0]] : []), ['Waiting for the server', ready, t.first], ['Receiving', t.first, t.end]] as [string, number, number][]
  return <div className="api-times">{rows.map(([label, from, to]) => <React.Fragment key={label}><span>{label}</span><span className="api-times-bar" aria-hidden="true"><i style={{ marginLeft: `${(from / t.end) * 100}%`, width: `${Math.max(1, ((to - from) / t.end) * 100)}%` }} /></span><span className="mono">{(to - from).toFixed(1)} ms</span></React.Fragment>)}</div>
}

const CopyIt = ({ what, text }: { what: string; text: string }) => <IconButton small label={`Copy the ${what}`} onClick={() => void navigator.clipboard.writeText(text).then(() => useUi.getState().toast({ text: `Copied the ${what}` }))}><Copy size={14} /></IconButton>

/** What was really sent, and what the scripts wrote. */
function Console({ result: { wire: w, logs } }: { result: Outcome }) {
  const sent = w && `${w.method} ${w.url}\n${w.headers.map(([k, v]) => `${k}: ${/^(proxy-)?authorization$/i.test(k) ? v.replace(/(\S+\s+)?(.{4}).*/, '$1$2…') : v}`).join('\n')}${w.body !== undefined ? `\n\n${w.body.slice(0, 20_000)}` : w.parts ? `\n\n${w.parts.map(p => `${p.name}: ${p.file ? `(${p.file.name})` : p.value}`).join('\n')}` : w.file ? `\n\n(${w.file.name})` : ''}`
  return <div className="api-console">
    <Tools><CopyIt what="console" text={[...logs.map(l => l.text), ...(sent ? [sent] : [])].join('\n')} /></Tools>
    {logs.length > 0 && <div className="code-text mono">{logs.map((l, i) => <pre key={i} data-level={l.level}>{l.text}</pre>)}</div>}
    {w && <pre className="code-text mono" tabIndex={0} aria-label="The request as it was sent">{sent}</pre>}
  </div>
}

type Look = 'pretty' | 'raw' | 'preview'
function Body({ answer: a, type, onExample }: { answer: ApiAnswer; type: string; onExample?: (a: ApiAnswer) => void }) {
  const page = /html|svg/.test(type), [look, setLook] = useState<Look>('pretty'), [find, setFind] = useState(''), pre = useRef<HTMLPreElement>(null)
  const { text, language } = useMemo(() => {
    const raw = a.text ?? ''
    if (look === 'raw') return { text: raw, language: null }
    if (/json/.test(type) || /^\s*[[{]/.test(raw)) try { return { text: JSON.stringify(JSON.parse(raw), null, 2), language: 'json' } } catch { /* as it is */ }
    return { text: raw, language: /html|xml|svg/.test(type) ? 'xml' : /css/.test(type) ? 'css' : /javascript/.test(type) ? 'javascript' : null }
  }, [a, look])
  const html = useColours(text, language)
  const marks = useMarks(pre, look === 'preview' ? '' : find.trim(), `${look}${html?.length}`)
  const save = () => {
    const last = new URL(a.url).pathname.split('/').pop() || 'answer', ext = { 'application/json': '.json', 'text/html': '.html', 'text/csv': '.csv', 'application/pdf': '.pdf', 'image/png': '.png', 'image/jpeg': '.jpg' }[type] ?? ''
    download(last.includes('.') ? last : last + ext, a.base64 !== undefined ? ofBase64(a.base64) : a.text ?? '', 'application/octet-stream')
  }
  if (!a.size) return <p className="muted">It has no body.</p>
  const picture = a.base64 && /^image\/(png|jpeg|gif|webp|avif|x-icon|vnd\.microsoft\.icon)$/.test(type)
  return (
    <div className="api-body">
      <Tools>
        {a.text !== undefined && <>
          <Segmented<Look> size="s" label="How to show it" value={look} onChange={setLook} options={[{ value: 'pretty', label: 'Pretty' }, { value: 'raw', label: 'Raw' }, ...(page ? [{ value: 'preview' as const, label: 'Preview' }] : [])]} />
          {look !== 'preview' && <FindBox value={find} onChange={setFind} marks={marks} label="Find in the answer" />}
          <CopyIt what="answer" text={text} />
        </>}
        <IconButton small label="Download the answer" onClick={save}><Download size={14} /></IconButton>
        {onExample && a.text !== undefined && <IconButton small label="Save as an example" onClick={() => onExample(a)}><BookmarkPlus size={14} /></IconButton>}
      </Tools>
      {picture ? <img src={`data:${type};base64,${a.base64}`} alt="The answer" />
        : a.text === undefined ? <p className="muted">This isn’t text ({type || 'of an unknown kind'}). Download it to open it.</p>
        // Somebody else's page: drawn with no scripts, and on an origin of its own.
        : look === 'preview' ? <iframe className="api-preview" title="The answer as a page" sandbox="" srcDoc={`<base href="${a.url.replace(/["&<]/g, c => `&#${c.charCodeAt(0)};`)}">${a.text}`} />
        : <pre ref={pre} className="code-text mono" tabIndex={0} aria-label="Answer body">{html ? <code className="hl" dangerouslySetInnerHTML={{ __html: html }} /> : <code>{text.slice(0, MAX_SHOWN)}</code>}</pre>}
      {text.length > MAX_SHOWN && <p className="section-hint">Showing the first part.</p>}
    </div>
  )
}
