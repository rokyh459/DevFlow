import React, { useEffect, useMemo, useRef, useState } from 'react'
import { BookmarkPlus, ChevronDown, ChevronUp, CircleCheck, CircleSlash, CircleX, Copy, Download } from 'lucide-react'
import type { ApiAnswer, Timing } from '../../core/api/client'
import type { Outcome } from '../../core/api/run'
import { highlightCode } from '../../core/docs/highlight'
import { download, fileSize, plural } from '../../app/format'
import { useUi } from '../../app/state'
import { IconButton, Pill, Popover, SearchField, Segmented } from '../../ui'
import { ToolSlot, Tools } from './fields'

const header = (a: ApiAnswer, name: string) => a.headers.find(([k]) => k.toLowerCase() === name)?.[1] ?? ''
export const typeOf = (a: ApiAnswer) => header(a, 'content-type').split(';')[0].trim().toLowerCase()
const CUT = { size: 'Only the first 5 MB is shown.', time: 'It was still sending when its time ran out. This is what came until then.', broken: 'The connection broke before the end. This is what came until then.' }
/** Colouring more than this makes the page stop. */
const MAX_COLOUR = 200_000, MAX_SHOWN = 500_000
export const toneOf = (s: number) => (s < 300 ? 'green' : s < 400 ? 'blue' : s < 500 ? 'amber' : 'red') as 'green' | 'blue' | 'amber' | 'red'
const ofBase64 = (data: string) => Uint8Array.from(atob(data), c => c.charCodeAt(0))
const span = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`)
type View = 'body' | 'cookies' | 'headers' | 'tests' | 'console'

export function Answer({ result, busy, first, onExample }: { /** Nothing was made here yet. */ first?: boolean; result: Outcome | undefined; busy: boolean; onExample?: (a: ApiAnswer) => void }) {
  const [asked, setView] = useState<View>('body'), [slot, setSlot] = useState<HTMLElement | null>(null)
  if (!result) return <div className="api-answer">{busy ? <p className="muted" role="status">Waiting for the answer…</p> : <p className="muted">{first ? 'Type an address and press Send. A cURL command can be pasted there too, and Import takes Postman and OpenAPI files.' : 'The answer comes here.'}</p>}</div>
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
    {logs.length > 0 && <div className="api-code mono">{logs.map((l, i) => <pre key={i} data-level={l.level}>{l.text}</pre>)}</div>}
    {w && <pre className="api-code mono" tabIndex={0} aria-label="The request as it was sent">{sent}</pre>}
  </div>
}

/** Where the words are in the text on the page, marked without changing it. */
function useMarks(box: React.RefObject<HTMLElement | null>, words: string, again: unknown) {
  const [state, setState] = useState({ n: 0, at: 0 }), ranges = useRef<Range[]>([])
  useEffect(() => {
    const css = CSS as typeof CSS & { highlights?: Map<string, unknown> }, el = box.current, find = words.toLowerCase()
    ranges.current = []
    if (el && find) {
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), nodes: [Text, number][] = []
      let all = ''
      while (walk.nextNode()) { const n = walk.currentNode as Text; nodes.push([n, all.length]); all += n.data }
      const low = all.toLowerCase(), place = (at: number, i: number): [Text, number, number] => { while (i + 1 < nodes.length && nodes[i + 1][1] <= at) i++; return [nodes[i][0], at - nodes[i][1], i] }
      for (let at = low.indexOf(find), i = 0; at >= 0 && ranges.current.length < 2000; at = low.indexOf(find, at + find.length)) { const r = new Range(), [a, x, j] = place(at, i), [b, y] = place(at + find.length - 1, j); r.setStart(a, x); r.setEnd(b, y + 1); i = j; ranges.current.push(r) }
    }
    setState({ n: ranges.current.length, at: 0 })
    if (css.highlights && typeof Highlight !== 'undefined') css.highlights.set('api-found', new Highlight(...ranges.current))
    return () => { css.highlights?.delete('api-found'); css.highlights?.delete('api-here') }
  }, [words, again]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const r = ranges.current[state.at], css = CSS as typeof CSS & { highlights?: Map<string, unknown> }, el = box.current
    if (!r || !el) return
    if (css.highlights && typeof Highlight !== 'undefined') css.highlights.set('api-here', new Highlight(r))
    const a = r.getBoundingClientRect(), b = el.getBoundingClientRect()
    if (a.top < b.top + 40 || a.bottom > b.bottom - 20) el.scrollTop += a.top - b.top - b.height / 2
  }, [state]) // eslint-disable-line react-hooks/exhaustive-deps
  return { ...state, go: (d: number) => setState(s => ({ ...s, at: s.n ? (s.at + d + s.n) % s.n : 0 })) }
}

/** How a body of this type is coloured. */
export const languageFor = (type: string, text: string) => (/json/.test(type) || /^\s*[[{]/.test(text) ? 'json' : /html|xml|svg/.test(type) ? 'xml' : /css/.test(type) ? 'css' : /javascript/.test(type) ? 'javascript' : null)
export function CodeText({ text, language, label }: { text: string; language: string | null; label: string }) {
  const [html, setHtml] = useState<string | null>(null)
  useEffect(() => { let live = true; setHtml(null); if (text.length < MAX_COLOUR) highlightCode(text, language).then(h => { if (live) setHtml(h) }, () => {}); return () => { live = false } }, [text, language])
  return <pre className="api-code mono" tabIndex={0} aria-label={label}>{html ? <code className="hl" dangerouslySetInnerHTML={{ __html: html }} /> : <code>{text}</code>}</pre>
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
  const [html, setHtml] = useState<string | null>(null)
  useEffect(() => { let live = true; setHtml(null); if (text.length < MAX_COLOUR) highlightCode(text, language).then(h => { if (live) setHtml(h) }, () => {}); return () => { live = false } }, [text, language])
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
          {look !== 'preview' && <span className="api-find"><SearchField size="s" value={find} onChange={setFind} placeholder="Find" aria-label="Find in the answer" onKeyDown={e => { if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); marks.go(e.shiftKey ? -1 : 1) } }} />
            {find.trim() && <><span className="faint" role="status">{marks.n ? `${marks.at + 1} of ${marks.n}` : 'None'}</span><IconButton small label="The one before" disabled={!marks.n} onClick={() => marks.go(-1)}><ChevronUp size={14} /></IconButton><IconButton small label="The next one" disabled={!marks.n} onClick={() => marks.go(1)}><ChevronDown size={14} /></IconButton></>}</span>}
          <CopyIt what="answer" text={text} />
        </>}
        <IconButton small label="Download the answer" onClick={save}><Download size={14} /></IconButton>
        {onExample && a.text !== undefined && <IconButton small label="Save as an example" onClick={() => onExample(a)}><BookmarkPlus size={14} /></IconButton>}
      </Tools>
      {picture ? <img src={`data:${type};base64,${a.base64}`} alt="The answer" />
        : a.text === undefined ? <p className="muted">This isn’t text ({type || 'of an unknown kind'}). Download it to open it.</p>
        // Somebody else's page: drawn with no scripts, and on an origin of its own.
        : look === 'preview' ? <iframe className="api-preview" title="The answer as a page" sandbox="" srcDoc={`<base href="${a.url.replace(/["&<]/g, c => `&#${c.charCodeAt(0)};`)}">${a.text}`} />
        : <pre ref={pre} className="api-code mono" tabIndex={0} aria-label="Answer body">{html && text.length < MAX_COLOUR ? <code className="hl" dangerouslySetInnerHTML={{ __html: html }} /> : <code>{text.slice(0, MAX_SHOWN)}</code>}</pre>}
      {text.length > MAX_SHOWN && <p className="section-hint">The first part is shown. Download it to see all of it.</p>}
    </div>
  )
}
