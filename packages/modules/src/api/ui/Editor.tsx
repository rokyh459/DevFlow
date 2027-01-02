import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { BookOpen, BookmarkPlus, ChevronRight, Code, Cookie, Copy, MoreHorizontal, Pencil, RotateCcw, Save, Send, SquareTerminal, Trash2, TriangleAlert, Unplug, WandSparkles, X } from 'lucide-react'
import { addSent, changeApi, cookiesFor, variablesOf, type ApiAnswer, type ApiSettings } from '@devflow/core/api/client'
import { fromCurl } from '@devflow/core/api/import'
import { paramsOf, pathsOf, withParams } from '@devflow/core/api/params'
import { foldersOf, hideSecrets, PLAIN_SETTINGS, toCurl, toWire, type RequestDraft } from '@devflow/core/api/request'
import { runRequest } from '@devflow/core/api/run'
import { fill } from '@devflow/core/api/variables'
import { REQUEST_METHOD, type ApiRequest, type Collection } from '@devflow/core/model/schemas'
import { act } from '@devflow/kit/data/hooks'
import { plural } from '@devflow/kit/data/format'
import { setParam } from '@devflow/kit/routing/router'
import { KeyHint, keysNow, useCommands } from '@devflow/kit/shortcuts/shortcuts'
import { useUi } from '@devflow/kit/data/state'
import { Button, Checkbox, Field, Fold, IconButton, Input, Menu, NumberField, Pill, Segmented, Select, TextArea } from '@devflow/ui'
import { Markdown } from '@devflow/ui/Markdown'
import { reducedMotion } from '@devflow/ui/core'
import { CodeText, languageFor } from '@devflow/kit/code/CodeText'
import { Answer, toneOf, typeOf } from './Answer'
import { AuthForm } from './Auth'
import { AddedHeaders, CodeField, FilePick, HEADERS, headerValues, Pairs, Starts, Tools, ToolSlot, VarInput, VarsProvider } from './fields'
import { SocketPanel, useSocket } from './Socket'
import { becomes, closeTab, setBusy, setDraft, setResult, useWork } from './state'
import { openCode, openCookies, openEnvironments, openSaveRequest } from './windows'
import { startRequest, SECRET } from './start'
import { tidyJson, Scripts, wrongJson } from './Scripts'

type Part = 'params' | 'auth' | 'headers' | 'body' | 'scripts' | 'settings' | 'about'
let turn = 0
const BODIES: { value: RequestDraft['bodyKind']; label: string }[] = [
  { value: 'none', label: 'None' }, { value: 'json', label: 'JSON' }, { value: 'multipart', label: 'Form data, with files' }, { value: 'form', label: 'Form, URL-encoded' }, { value: 'graphql', label: 'GraphQL' }, { value: 'text', label: 'Text' }, { value: 'xml', label: 'XML' }, { value: 'html', label: 'HTML' }, { value: 'file', label: 'A file' },
]
const bodiless = (method: string) => method === 'GET' || method === 'HEAD'
const first = (d: RequestDraft): Part => (d.bodyKind !== 'none' && !bodiless(d.method) ? 'body' : paramsOf(d.url, d.params).length || pathsOf(d.url, d.paths).length ? 'params' : d.headers.length ? 'headers' : 'params')

export function Editor({ id, saved, draft: d, settings, folders: every, alone, beside }: { /** Where Save and the menu go when the address needs their room. */ beside: HTMLElement | null; id: string; saved?: ApiRequest; draft: RequestDraft; settings: ApiSettings; folders: Collection[]; alone: boolean }) {
  const [part, setPart] = useState<Part>(() => first(d)), [shown, setShown] = useState<number | null>(null), [slot, setSlot] = useState<HTMLElement | null>(null), [reads, setReads] = useState(!!d.about.trim())
  const result = useWork(s => s.results[id]), busy = useWork(s => s.busy[id]) !== undefined, changed = useWork(s => !!s.drafts[id])
  // From what is typed now: two changes can come before the page is drawn again.
  const set = (p: Partial<RequestDraft>) => setDraft(id, { ...(useWork.getState().drafts[id] ?? d), ...p })
  const folders = useMemo(() => foldersOf(d.collectionId, every), [d.collectionId, every]), vars = useMemo(() => variablesOf(settings, folders), [settings, folders])
  const from = folders.find(f => f.auth.kind !== 'inherit'), auth = d.auth.kind === 'inherit' ? from?.auth ?? { kind: 'none' as const, user: '', secret: '' } : d.auth
  const { wire, missing: gone } = toWire(d, vars, auth), scripted = [d.pre, ...folders.map(f => f.pre)].some(s => s.trim())
  // What a script before it gives a value isn't missing yet.
  const missing = scripted ? gone.filter(m => m.startsWith(':')) : gone, names = missing.filter(m => !m.startsWith(':')), paths = missing.filter(m => m.startsWith(':'))
  const unusual = !d.settings.follow || !d.settings.verify || !d.settings.cookies || d.settings.timeout !== PLAIN_SETTINGS.timeout
  const sends = !bodiless(d.method), params = paramsOf(d.url, d.params), parts = pathsOf(d.url, d.paths)
  const toast = (text: string) => useUi.getState().toast({ text })
  const ws = /^wss?:\/\//i.test(wire.url), socket = useSocket(wire.url)

  const answer = useRef<HTMLDivElement>(null), tabs = useRef<HTMLDivElement>(null)
  useEffect(() => { tabs.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [part])
  const go = async () => {
    if (ws) { if (socket.state === 'closed' && !missing.length) socket.open(); return }
    if (!wire.url || missing.length) return
    const now = useWork.getState().drafts[id] ?? d, my = ++turn
    setBusy(id, my)
    const mine = () => useWork.getState().busy[id] === my
    const outcome = await runRequest(now, { name: now.title, id: saved?.id ?? '', folders })
    if (mine()) {
      setResult(id, outcome); setBusy(id, undefined)
      // Under a long body the answer would come where nobody sees it.
      requestAnimationFrame(() => { const el = answer.current; if (el && el.getBoundingClientRect().top > innerHeight - 240) el.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' }) })
    }
    void addSent({ request: now, requestId: saved?.id ?? null, status: outcome.answer?.status ?? null, ms: outcome.answer?.ms ?? null, error: outcome.error ?? null }).catch(() => {})
  }
  /** Passwords and keys become variables on this computer first: what is saved goes to the backup. */
  const store = async (r: RequestDraft) => {
    const { request, secrets } = hideSecrets(r, variablesOf(settings, foldersOf(r.collectionId, every)))
    if (secrets.length) await changeApi(s => ({ ...s, shared: [...s.shared, ...secrets] }))
    const fields = { ...request, params: paramsOf(request.url, request.params).filter(p => p.name || p.value), paths: pathsOf(request.url, request.paths), title: request.title.trim() || `${request.method} ${request.url}`.slice(0, 200) }
    const done = await act(saved ? 'request.update' : 'request.create', saved ? { id: saved.id, ...fields } : fields, { quiet: true })
    if (!done) return false
    if (!saved) { const last = useWork.getState().results[id]; setResult(done.id, last); setResult(id, undefined); becomes(id, done.id) }
    setDraft(id, null)
    if (!saved) setParam('request', done.id)
    toast(secrets.length ? `Saved. ${plural(secrets.length, 'secret')} kept on this computer as ${secrets.length === 1 ? 'a variable' : 'variables'}` : 'Saved')
    return true
  }
  const save = () => (saved ? void store(d) : openSaveRequest(d, 'Save request', store))
  const pick = (v: string) => {
    if (v === 'curl') void navigator.clipboard.writeText(toCurl(d, [], auth)).then(() => toast('Copied as cURL'))
    else if (v === 'code') openCode(d, vars, auth)
    else if (v === 'edit') openSaveRequest(d, 'Edit request', store)
    else if (v === 'copy') startRequest({ ...d, title: d.title ? `${d.title} copy` : '' })
    else if (v === 'revert') setDraft(id, null)
    else if (v === 'trash') void act('request.delete', { id: saved!.id }).then(ok => { if (ok) { closeTab(id); setParam('request', null) } })
  }
  const able = !!d.url.trim(), form = useRef<HTMLFormElement>(null)
  useCommands({
    'api.send': () => (ws && socket.state !== 'closed' ? socket.close() : busy ? setBusy(id, undefined) : go()),
    // Always taken: else the browser would save the page.
    'api.save': () => { if (able && (!saved || changed)) save() },
    'api.url': () => { const field = form.current?.querySelector<HTMLElement>('[aria-label="Address"]'); field?.focus() },
    'api.copy': able && (() => pick('copy')), 'api.curl': able && !ws && (() => pick('curl')), 'api.code': able && !ws && (() => pick('code')),
    ...Object.fromEntries((['params', 'auth', 'headers', 'body', 'scripts', 'settings', 'about'] as const).map(p => [`api.${p}`, !ws && (() => setPart(p))])),
  })
  const paste = (e: React.ClipboardEvent) => {
    const curl = fromCurl(e.clipboardData.getData('text'))
    if (!curl) return
    e.preventDefault()
    setDraft(id, { ...curl, title: d.title || curl.title, projectId: d.projectId, collectionId: d.collectionId, pre: d.pre, post: d.post, about: d.about })
    setPart(first(curl))
    toast('Filled in from the cURL command')
  }
  /** What goes out besides what is typed: the sign-in, the kind of body, and what the helper adds. */
  const added = () => {
    const typed = new Set(d.headers.filter(h => h.on).map(h => h.name.trim().toLowerCase())), out: { name: string; value: string; from: string }[] = []
    const put = (name: string, value: string, from: string) => { if (!typed.has(name.toLowerCase())) out.push({ name, value, from }) }
    for (const [name, value] of wire.headers) if (!typed.has(name.toLowerCase())) put(name, name === 'Content-Type' ? value : value.replace(/^(\S+ )?(.{0,3}).*$/s, '$1$2…'), name === 'Content-Type' ? 'Body' : 'Auth')
    if (['oauth2', 'jwt', 'digest', 'aws'].includes(auth.kind)) put('Authorization', 'made when it is sent', 'Auth')
    if (wire.parts) put('Content-Type', 'multipart/form-data', 'Body')
    const jar = d.settings.cookies ? cookiesFor(wire.url, settings.cookies) : []
    if (jar.length) put('Cookie', jar.map(c => c.name).join(', '), 'Cookies')
    put('User-Agent', 'DevFlow', 'DevFlow'); put('Accept', '*/*', 'DevFlow'); put('Accept-Encoding', 'gzip, deflate, br', 'DevFlow')
    return out
  }
  const example = (a: ApiAnswer) => { set({ examples: [...(useWork.getState().drafts[id] ?? d).examples, { name: `${a.status} ${a.statusText}`.trim(), status: a.status, type: typeOf(a), body: (a.text ?? '').slice(0, 100_000) }] }); setPart('about'); toast('Example added. Save the request to keep it.') }
  const count = (n: number) => (n ? <span className="count">{n}</span> : null), dot = (on: boolean) => on && <span className="api-dot" role="img" aria-label="Set" />
  const kind = d.bodyKind, code = { json: 'json', xml: 'markup', html: 'markup', text: 'text' }[kind as 'json'] as 'json' | 'markup' | 'text' | undefined
  const tidy = () => { try { set({ body: tidyJson(d.body) }) } catch { toast('Not valid JSON') } }
  const keep = <>
    <KeyHint id="api.save"><Button icon={<Save size={14} />} disabled={!!saved && !changed || !d.url.trim()} onClick={save}><span className="api-word">Save</span></Button></KeyHint>
    <Menu label="Request actions" placement="bottom-end" onPick={pick} items={[
      ...(saved ? [{ value: 'edit', label: 'Rename or move…', icon: <Pencil size={14} /> }, { value: 'copy', label: 'Duplicate', hint: keysNow('api.copy'), icon: <Copy size={14} /> }] : []),
      { value: 'code', label: 'Show as code…', hint: keysNow('api.code'), icon: <Code size={14} />, disabled: !d.url.trim() || ws }, { value: 'curl', label: 'Copy as cURL', hint: keysNow('api.curl'), icon: <SquareTerminal size={14} />, disabled: !d.url.trim() || ws },
      ...(saved && changed ? [{ value: 'revert', label: 'Undo the changes', icon: <X size={14} /> }] : []),
      ...(saved ? ['divider' as const, { value: 'trash', label: 'Move to Trash', icon: <Trash2 size={14} />, danger: true }] : [])]}
      trigger={p => <IconButton label="Request actions" {...p}><MoreHorizontal size={16} /></IconButton>} />
  </>
  return (
    <VarsProvider value={vars}><div className="api-main">
      <form ref={form} className="api-form" onSubmit={e => { e.preventDefault(); void go() }}
        onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); void go() } }}>
        <h2 className="visually-hidden">{d.title || 'New request'}</h2>
        <div className="api-line" data-socket={ws || undefined}>
          {!ws && <Select className="api-verb" label="Method" searchable={false} value={d.method} options={[...REQUEST_METHOD]} onChange={m => { if (!m) return; const starts = bodiless(d.method) && /^P/.test(m); set({ method: m, ...(starts && kind === 'none' ? { bodyKind: 'json' as const } : {}) }); if (starts) setPart('body') }} />}
          <VarInput value={d.url} aria-label="Address" placeholder="localhost:3000/api/orders" autoFocus={!d.url} onPaste={paste} onValue={url => set({ url, params: paramsOf(url, d.params) })} />
          {/* A key each: as one button, the press that cancels would also send, since it is Send by the time it ends. */}
          {ws ? (socket.state === 'closed' ? <Button key="connect" type="submit" variant="primary" disabled={missing.length > 0}>Connect</Button> : <Button key="disconnect" icon={<Unplug size={14} />} onClick={socket.close}>Disconnect</Button>)
            : busy ? <Button key="cancel" onClick={() => setBusy(id, undefined)}>Cancel</Button> : <KeyHint key="send" id="api.send"><Button type="submit" variant="primary" icon={<Send size={14} />} disabled={!d.url.trim() || missing.length > 0}><span className="api-word">Send</span></Button></KeyHint>}
          {beside ? createPortal(keep, beside) : keep}
        </div>
        {names.length > 0 && <Missing names={names} label={names.length === 1 ? 'Set it' : 'Set them'} onSet={() => openEnvironments(names)} />}
        {paths.length > 0 && <Missing names={paths} label="Fill in" onSet={() => { setPart('params'); requestAnimationFrame(() => document.querySelector<HTMLElement>(`[aria-label="Value of ${paths[0].slice(1)}"]`)?.focus()) }} />}
        {ws ? <SocketPanel socket={socket} message={d.body} onMessage={body => set({ body })} fill={t => fill(t, vars)} /> : <>
          <div className="api-parts"><div ref={tabs} className="api-parts-tabs" data-glass-scroll="hidden"><Segmented<Part> size="s" label="Part of the request" value={part} onChange={setPart} options={[
            { value: 'params', label: <>Params {count(params.filter(p => p.on && p.name).length + parts.length)}</> }, { value: 'auth', label: <>Auth {dot(auth.kind !== 'none')}</> }, { value: 'headers', label: <>Headers {count(d.headers.filter(h => h.on && h.name).length)}</> },
            { value: 'body', label: <>Body {dot(sends && kind !== 'none')}</> }, { value: 'scripts', label: <>Scripts {dot(!!(d.pre.trim() || d.post.trim()))}</> }, { value: 'settings', label: <>Settings {dot(unusual)}</> }, { value: 'about', label: <>Docs {d.examples.length ? count(d.examples.length) : dot(!!d.about.trim())}</> }]} /></div>
            <div ref={setSlot} className="api-parts-tools" /></div>
          <ToolSlot value={slot}><div className="api-part">
          {part === 'params' ? <>
            {parts.length > 0 && <Pairs noun="part" fixed="In the path" list={parts} onChange={list => set({ paths: list })} />}
            <Pairs noun="parameter" list={params} onChange={list => set({ params: list, url: withParams(d.url, list) })} />
          </>
            : part === 'headers' ? <Pairs noun="header" list={d.headers} words={HEADERS} values={headerValues} onChange={headers => set({ headers })}><AddedHeaders list={added()} /></Pairs>
            : part === 'auth' ? <AuthForm auth={d.auth} onChange={a => set({ auth: a })} inherit={!!d.collectionId || d.auth.kind === 'inherit'} from={from} vars={vars} settings={settings} />
            : part === 'scripts' ? <Scripts pre={d.pre} post={d.post} onChange={set} above={[...folders].reverse()} />
            : part === 'settings' ? <>
              <Tools>{unusual && <Button size="s" variant="ghost" icon={<RotateCcw size={14} />} onClick={() => set({ settings: PLAIN_SETTINGS })}>Back to the usual</Button>}<Button size="s" variant="ghost" icon={<Cookie size={14} />} onClick={openCookies}>Cookies</Button></Tools>
              <div className="api-settings">
                <label className="api-setting"><span className="check-text"><span>Give up after</span><span className="check-desc">At most 600</span></span><NumberField size="s" unit="s" aria-label="Seconds until it gives up" value={d.settings.timeout} min={1} max={600} onChange={v => set({ settings: { ...d.settings, timeout: v ?? 30 } })} /></label>
                <Checkbox label="Follow redirects" checked={d.settings.follow} onChange={follow => set({ settings: { ...d.settings, follow } })} />
                <Checkbox label="Check the server’s certificate" description="Turn off for self-signed ones" checked={d.settings.verify} onChange={verify => set({ settings: { ...d.settings, verify } })} />
                <Checkbox label="Send and keep cookies" description="Those this server set before" checked={d.settings.cookies} onChange={cookies => set({ settings: { ...d.settings, cookies } })} />
              </div>
            </>
            : part === 'about' ? <>
              <Tools>{result?.answer?.text !== undefined && <Button size="s" variant="ghost" icon={<BookmarkPlus size={14} />} onClick={() => example(result.answer!)}>Save as an example</Button>}{!!d.about.trim() && <Button size="s" variant="ghost" icon={reads ? <Pencil size={14} /> : <BookOpen size={14} />} onClick={() => setReads(!reads)}>{reads ? 'Edit' : 'Read'}</Button>}</Tools>
              {reads && d.about.trim() ? <Markdown source={d.about} onDoubleClick={() => setReads(false)} /> : <TextArea autosize rows={2} className="api-about" value={d.about} aria-label="About this request" placeholder="What it does and what it needs, in Markdown" onChange={e => set({ about: e.target.value })} />}
              {d.examples.length > 0 && <div className="api-examples">{d.examples.map((x, i) => <div key={i} className="api-example"><div className="api-example-top">
                <IconButton small label={`${shown === i ? 'Hide' : 'Show'} ${x.name}`} aria-expanded={shown === i} onClick={() => setShown(shown === i ? null : i)}><ChevronRight size={14} className="api-chevron" /></IconButton><Pill tone={toneOf(x.status)}>{x.status}</Pill>
                <Input ghost size="s" value={x.name} aria-label={`Name of example ${i + 1}`} onChange={e => set({ examples: d.examples.map((y, n) => (n === i ? { ...y, name: e.target.value } : y)) })} />
                <span className="faint">{x.type.split(';')[0]}</span><IconButton small label={`Copy ${x.name}`} onClick={() => void navigator.clipboard.writeText(x.body).then(() => toast('Copied the example'))}><Copy size={14} /></IconButton><IconButton small label={`Remove ${x.name}`} onClick={() => { setShown(null); set({ examples: d.examples.filter((_, n) => n !== i) }) }}><X size={14} /></IconButton>
              </div><Fold open={shown === i}><CodeText text={x.body} language={languageFor(x.type, x.body)} label={x.name} /></Fold></div>)}</div>}
            </>
            : !sends ? <p className="api-say muted">A {d.method} request has no body.<Button size="s" onClick={() => set({ method: 'POST', ...(kind === 'none' ? { bodyKind: 'json' as const } : {}) })}>Make it a POST</Button></p>
            : <>
              <Tools>{kind === 'json' && d.body.trim() && <Button size="s" variant="ghost" icon={<WandSparkles size={14} />} onClick={tidy}>Tidy up</Button>}<Select size="s" className="api-kind" label="Kind of body" searchable={false} value={kind} options={BODIES} onChange={bodyKind => bodyKind && set({ bodyKind })} /></Tools>
              {kind === 'form' || kind === 'multipart' ? <Pairs noun="field" files={kind === 'multipart'} list={d.form} onChange={form => set({ form })} />
                : kind === 'file' ? <FilePick wide file={d.file} label="The file to send" onChange={file => set({ file: file ?? null })} />
                : kind === 'graphql' ? <div className="api-two"><Field label="Query"><CodeField kind="graphql" label="Query" value={d.body} hint="query { orders { id } }" onChange={body => set({ body })} /></Field><Field label="Variables" error={wrongJson(d.graphql && fill(d.graphql, vars))}><CodeField kind="json" label="Variables" value={d.graphql} hint={'{ "id": "{{id}}" }'} onChange={graphql => set({ graphql })} /></Field></div>
                : code ? <Field label="Body" hideLabel error={kind === 'json' ? wrongJson(wire.body) : undefined} hint={SECRET.test(d.body) ? 'May hold a password, which would go in your backup. Use a {{variable}} instead.' : undefined}><CodeField kind={code} label="Body" value={d.body} hint={kind === 'json' ? '{ "name": "{{name}}" }' : ''} onChange={body => set({ body })} /></Field>
                : <Starts label="Send a body as" options={BODIES.filter(b => b.value !== 'none')} onPick={bodyKind => set({ bodyKind })} />}
            </>}
          </div></ToolSlot>
        </>}
      </form>
      {!ws && <div ref={answer} className="api-answer-place"><Answer result={result} busy={busy} first={alone} onExample={example} /></div>}
    </div></VarsProvider>
  )
}

function Missing({ names, label, onSet }: { names: string[]; label: string; onSet: () => void }) {
  return <p className="notice amber"><TriangleAlert size={15} /><span>{names.map(m => <code key={m}>{m}</code>).reduce<React.ReactNode[]>((a, c, i) => (i ? [...a, ', ', c] : [c]), [])} {names.length === 1 ? 'has' : 'have'} no value yet.</span><Button size="s" onClick={onSet}>{label}</Button></p>
}
