import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, BookOpen, BookmarkPlus, ChevronRight, Code, Cookie, Copy, FileInput, History, MoreHorizontal, Pencil, Plus, RotateCcw, Save, Send, SlidersHorizontal, SquareTerminal, Trash2, TriangleAlert, Unplug, WandSparkles, Webhook, X } from 'lucide-react'
import { addSent, changeApi, cookiesFor, forgetApi, variablesOf, type ApiAnswer, type ApiSettings } from '../../core/api/client'
import { fromCurl } from '../../core/api/import'
import { paramsOf, pathsOf, withParams } from '../../core/api/params'
import { blankRequest, draftOf, foldersOf, hideSecrets, PLAIN_SETTINGS, toCurl, toWire, type RequestDraft } from '../../core/api/request'
import { runRequest } from '../../core/api/run'
import { fill } from '../../core/api/variables'
import { REQUEST_METHOD, type ApiRequest, type Collection } from '../../core/model/schemas'
import { act, useMedia, useProjects, useRecords } from '../../app/hooks'
import { setParam, setParams, useRoute } from '../../app/router'
import { Page } from '../../app/Shell'
import { KeyHint, keysNow, useCommands } from '../../app/shortcuts'
import { useUi } from '../../app/state'
import { Button, Checkbox, EmptyState, Field, Fold, Ghost, IconButton, Input, Menu, NumberField, Pill, Segmented, Select, TextArea } from '../../ui'
import { Markdown } from '../../ui/Markdown'
import { reducedMotion } from '../../ui/core'
import { HelperSetup } from '../databases/Databases'
import { useHelper } from '../databases/shared'
import { Answer, CodeText, languageFor, toneOf, typeOf } from './Answer'
import { AuthForm } from './Auth'
import { AddedHeaders, CodeField, FilePick, HEADERS, headerValues, Pairs, Tools, ToolSlot, VarInput, VarsProvider } from './fields'
import { Method, Sidebar } from './Sidebar'
import { SocketPanel, useSocket } from './Socket'
import { becomes, closeTab, isNew, openTab, restoreOpen, setBusy, setDraft, setResult, useApiSettings, useWork } from './state'
import { adoptGroups } from './tree'
import { openCode, openCookies, openEnvironments, openHistory, openImport, openSaveRequest } from './windows'
import './api.css'

/** Opens something typed or pasted as a new request, beside those that are open. */
export function startRequest(draft: RequestDraft, replace = false) {
  const { tabs, drafts } = useWork.getState()
  let id = 'new'
  // A new one nobody wrote in yet is used.
  for (let n = 2; tabs.includes(id) && drafts[id]?.url; n++) id = `new-${n}`
  setDraft(id, draft); setResult(id, undefined); openTab(id); setParams({ request: id }, replace)
}

/** Data › API: every saved request. */
export function ApiPage() {
  const { helper, check } = useHelper(), ready = helper.state === 'ready'
  return (
    <Page title="API" icon={Webhook} actions={ready && <ApiTools projectId={null} />}>
      {!ready && helper.state !== 'checking' ? <HelperSetup helper={helper} check={check} /> : <Client ready={ready} projectId={null} />}
    </Page>
  )
}
/** The same in a project: its own requests. */
export function ProjectApi({ projectId, ready }: { projectId: string; ready: boolean }) {
  return <Client ready={ready} projectId={projectId} />
}

const NONE = '-'
/** Whose values the variables have, what was sent before, and what comes from elsewhere. */
export function ApiTools({ projectId }: { projectId: string | null }) {
  const { data } = useApiSettings(true), importing = () => openImport(projectId, startRequest)
  useCommands({ 'api.variables': () => openEnvironments(), 'api.history': () => openHistory(startRequest), 'api.import': importing })
  return <>
    {!!data?.environments.length && <Select size="s" className="toolbar-pick" label="Environment" value={data.active ?? NONE} options={[{ value: NONE, label: 'No environment' }, ...data.environments.map(e => ({ value: e.id, label: e.name }))]}
      onChange={v => void changeApi(s => ({ ...s, active: v === NONE ? null : v }))} />}
    <KeyHint id="api.variables"><Button size="s" icon={<SlidersHorizontal size={14} />} onClick={() => openEnvironments()}>Variables</Button></KeyHint>
    <KeyHint id="api.history"><Button size="s" icon={<History size={14} />} onClick={() => openHistory(startRequest)}>History</Button></KeyHint>
    <KeyHint id="api.import"><Button size="s" icon={<FileInput size={14} />} onClick={importing}>Import</Button></KeyHint>
  </>
}

/** A password or key written out in a body, and not as a variable. */
const SECRET = /(password|passwd|secret|token|api_?key)[\w-]*"?\s*[:=]\s*"?(?!\{\{|null|true|false)[^\s",&}]{3,}/i
const SAMPLES = ['Create an order', 'List orders', 'Sign in', 'Health'].map((title, i) => ({ ...blankRequest(), id: `${i}`, title, method: i % 2 ? 'GET' : 'POST', order: i }) as unknown as ApiRequest)
const nothing = () => ''

function Client({ projectId, ready }: { projectId: string | null; ready: boolean }) {
  const all = useRecords('request'), folders = useRecords('collection'), settings = useApiSettings(ready), projects = useProjects() ?? [], asked = useRoute().params.get('request'), { drafts, tabs, loaded } = useWork()
  const list = useMemo(() => all?.filter(r => !projectId || r.projectId === projectId), [all, projectId]), mine = useMemo(() => folders?.filter(f => !projectId || f.projectId === projectId), [folders, projectId])
  useEffect(() => { if (ready) void restoreOpen() }, [ready])
  useEffect(() => { if (all && folders) void adoptGroups(all, folders) }, [all, folders])
  const saved = list?.find(r => r.id === asked), draft = asked ? drafts[asked] ?? (saved && draftOf(saved)) ?? (isNew(asked) ? blankRequest(projectId) : undefined) : undefined
  const there = !!draft
  // Those of another project stay open there.
  const shown = tabs.filter(t => (isNew(t) ? !!drafts[t] && (!projectId || drafts[t].projectId === projectId) : !!list?.some(r => r.id === t)))
  // There is always one to write in, except where the list takes the whole width.
  const empty = !list?.length && !mine?.length, wide = useMedia('(min-width: 64rem)'), idle = !asked && (wide || empty), last = shown.at(-1), able = loaded && !!list && !!mine && !!settings.data
  useEffect(() => { if (!idle || !able) return; if (last) setParams({ request: last }, true); else startRequest(blankRequest(projectId), true) }, [idle, able, last, projectId])
  useEffect(() => { if (loaded && asked && there) openTab(asked) }, [loaded, asked, there])
  if (settings.error) return <EmptyState art="missing" title="The variables can’t be opened" actions={<><Button variant="primary" onClick={settings.reload}>Try again</Button><Button onClick={() => void forgetApi().then(settings.reload)}>Start with none</Button></>}>
    {settings.error.message || 'The key they were saved with isn’t on this computer any more.'} Your saved requests are all still there.
  </EmptyState>
  if (!list || !mine || !settings.data || !loaded) return <Ghost><div className="api-split"><Sidebar folders={[]} requests={SAMPLES} open={null} drafts={{}} projectId={null} onNew={nothing} nameOf={nothing} /></div></Ghost>
  const fresh = () => startRequest(blankRequest(projectId))
  return (
    <div className="api-split" data-open={draft ? true : undefined}>
      {!empty && <Sidebar folders={mine} requests={list} open={asked} drafts={drafts} projectId={projectId} onNew={fresh} nameOf={id => projects.find(p => p.id === id)?.name ?? ''} />}
      <div className="api-work">
        {shown.length > 0 && <Tabs tabs={shown} open={asked} list={list} drafts={drafts} alone={empty} onNew={fresh} />}
        {draft ? <Editor key={asked} id={asked!} saved={saved} draft={draft} settings={settings.data} folders={folders!} alone={empty} />
          : asked && !isNew(asked) && <EmptyState art="missing" title="This request isn’t here" actions={<Button onClick={fresh}>New request</Button>}>It was deleted, or it belongs to another project.</EmptyState>}
      </div>
    </div>
  )
}

/** The open requests, side by side. */
function Tabs({ tabs, open, list, drafts, alone, onNew }: { alone: boolean; tabs: string[]; open: string | null; list: ApiRequest[]; drafts: Record<string, RequestDraft>; onNew: () => void }) {
  const row = useRef<HTMLDivElement>(null)
  useEffect(() => { row.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [open, tabs.length])
  const close = (id: string) => {
    const at = tabs.indexOf(id), beside = tabs[at + 1] ?? tabs[at - 1] ?? null, { draft, back } = closeTab(id)
    if (id === open) setParam('request', beside)
    // Nothing typed is lost with it.
    if (draft?.url) useUi.getState().toast({ text: `Closed ${draft.title || 'the new request'}, which wasn’t saved`, action: { label: 'Undo', run: () => { back(); setParam('request', id) } } })
  }
  const blank = tabs.length === 1 && isNew(tabs[0]) && !drafts[tabs[0]]?.url
  const step = (by: number) => tabs.length > 1 && (() => setParam('request', tabs[(Math.max(0, tabs.indexOf(open ?? '')) + by + tabs.length) % tabs.length]))
  useCommands({ 'api.next': step(1), 'api.prev': step(-1), 'api.close': !blank && !!open && tabs.includes(open) && (() => close(open)) })
  return <div className="api-tabs">
    {!alone && <span className="api-back"><IconButton small label="All requests" onClick={() => setParam('request', null)}><ArrowLeft size={16} /></IconButton></span>}
    <div ref={row} className="api-tabs-row" role="group" aria-label="Open requests" data-glass-scroll="hidden">{tabs.map(id => {
      const r = list.find(x => x.id === id), d = drafts[id], name = d?.title || r?.title || d?.url.replace(/^[a-z]+:\/\//i, '') || 'New request'
      return <span key={id} className="api-tab" data-open={id === open || undefined} onAuxClick={e => { if (e.button === 1) { e.preventDefault(); close(id) } }}>
        <button type="button" aria-current={id === open || undefined} onClick={() => setParam('request', id)}><Method method={(d ?? r)!.method} url={(d ?? r)!.url} /><span className="api-tab-name">{name}</span>{d && (r || d.url) && <span className="api-dot" role="img" aria-label="Not saved" />}</button>
        {!blank && <IconButton small label={`Close ${name}`} onClick={() => close(id)}><X size={13} /></IconButton>}
      </span>
    })}</div>
    <IconButton small label="New request" onClick={onNew}><Plus size={15} /></IconButton>
  </div>
}

type Part = 'params' | 'auth' | 'headers' | 'body' | 'scripts' | 'settings' | 'about'
let turn = 0
const BODIES: { value: RequestDraft['bodyKind']; label: string }[] = [
  { value: 'none', label: 'None' }, { value: 'json', label: 'JSON' }, { value: 'multipart', label: 'Form data, with files' }, { value: 'form', label: 'Form, URL-encoded' }, { value: 'graphql', label: 'GraphQL' }, { value: 'text', label: 'Text' }, { value: 'xml', label: 'XML' }, { value: 'html', label: 'HTML' }, { value: 'file', label: 'A file' },
]
const bodiless = (method: string) => method === 'GET' || method === 'HEAD'
const first = (d: RequestDraft): Part => (d.bodyKind !== 'none' && !bodiless(d.method) ? 'body' : paramsOf(d.url, d.params).length || pathsOf(d.url, d.paths).length ? 'params' : d.headers.length ? 'headers' : 'params')

function Editor({ id, saved, draft: d, settings, folders: every, alone }: { id: string; saved?: ApiRequest; draft: RequestDraft; settings: ApiSettings; folders: Collection[]; alone: boolean }) {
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
    const done = await act<ApiRequest>(saved ? 'request.update' : 'request.create', saved ? { id: saved.id, ...fields } : fields, { quiet: true })
    if (!done) return false
    if (!saved) { const last = useWork.getState().results[id]; setResult(done.id, last); setResult(id, undefined); becomes(id, done.id) }
    setDraft(id, null)
    if (!saved) setParam('request', done.id)
    toast(secrets.length ? `Saved. ${secrets.length === 1 ? `The secret in it is now {{${secrets[0].name}}}, on this computer only` : `The ${secrets.length} secrets in it are now variables, on this computer only`}` : 'Saved')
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
  const example = (a: ApiAnswer) => { set({ examples: [...(useWork.getState().drafts[id] ?? d).examples, { name: `${a.status} ${a.statusText}`.trim(), status: a.status, type: typeOf(a), body: (a.text ?? '').slice(0, 100_000) }] }); setPart('about'); toast('Saved as an example. Save the request to keep it.') }
  const count = (n: number) => (n ? <span className="count">{n}</span> : null), dot = (on: boolean) => on && <span className="api-dot" role="img" aria-label="Set" />
  const kind = d.bodyKind, code = { json: 'json', xml: 'markup', html: 'markup', text: 'text' }[kind as 'json'] as 'json' | 'markup' | 'text' | undefined
  const tidy = () => { try { set({ body: tidyJson(d.body) }) } catch { toast('This isn’t valid JSON, so it stays as it is') } }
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
            : busy ? <Button key="cancel" onClick={() => setBusy(id, undefined)}>Cancel</Button> : <KeyHint key="send" id="api.send"><Button type="submit" variant="primary" icon={<Send size={14} />} disabled={!d.url.trim() || missing.length > 0}>Send</Button></KeyHint>}
          <KeyHint id="api.save"><Button icon={<Save size={14} />} disabled={!!saved && !changed || !d.url.trim()} onClick={save}>Save</Button></KeyHint>
          <Menu label="Request actions" placement="bottom-end" onPick={pick} items={[
            ...(saved ? [{ value: 'edit', label: 'Rename or move…', icon: <Pencil size={14} /> }, { value: 'copy', label: 'Duplicate', hint: keysNow('api.copy'), icon: <Copy size={14} /> }] : []),
            { value: 'code', label: 'Show as code…', hint: keysNow('api.code'), icon: <Code size={14} />, disabled: !d.url.trim() || ws }, { value: 'curl', label: 'Copy as cURL', hint: keysNow('api.curl'), icon: <SquareTerminal size={14} />, disabled: !d.url.trim() || ws },
            ...(saved && changed ? [{ value: 'revert', label: 'Undo the changes', icon: <X size={14} /> }] : []),
            ...(saved ? ['divider' as const, { value: 'trash', label: 'Move to Trash', icon: <Trash2 size={14} />, danger: true }] : [])]}
            trigger={p => <IconButton label="Request actions" {...p}><MoreHorizontal size={16} /></IconButton>} />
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
                <Checkbox label="Follow redirects" description="Go on to where the server sends it" checked={d.settings.follow} onChange={follow => set({ settings: { ...d.settings, follow } })} />
                <Checkbox label="Check the server’s certificate" description="Turn off for one you made yourself" checked={d.settings.verify} onChange={verify => set({ settings: { ...d.settings, verify } })} />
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
                : code ? <Field label="Body" hideLabel error={kind === 'json' ? wrongJson(wire.body) : undefined} hint={SECRET.test(d.body) ? 'There may be a password in it, and saving puts it in your backup. A {{variable}} stays on this computer.' : undefined}><CodeField kind={code} label="Body" value={d.body} hint={kind === 'json' ? '{ "name": "{{name}}" }' : ''} onChange={body => set({ body })} /></Field>
                : <p className="muted">It is sent without a body.</p>}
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

const SNIPPETS: { when: 'pre' | 'post'; label: string; code: string }[] = [
  { when: 'post', label: 'The status is 200', code: "pm.test('Status is 200', () => {\n  pm.response.to.have.status(200)\n})" }, { when: 'post', label: 'The body has a value', code: "pm.test('Has the right value', () => {\n  pm.expect(pm.response.json().id).to.eql(1)\n})" },
  { when: 'post', label: 'It answers within 500 ms', code: "pm.test('Is quick', () => {\n  pm.expect(pm.response.responseTime).to.be.below(500)\n})" }, { when: 'post', label: 'It has a header', code: "pm.test('Has Content-Type', () => {\n  pm.response.to.have.header('Content-Type')\n})" },
  { when: 'post', label: 'Keep a value in a variable', code: "pm.environment.set('token', pm.response.json().token)" }, { when: 'post', label: 'Go on with another request', code: "pm.execution.setNextRequest('Name of the request')" },
  { when: 'pre', label: 'Set a variable', code: "pm.environment.set('started', new Date().toISOString())" }, { when: 'pre', label: 'Add a header', code: "pm.request.headers.upsert({ key: 'X-Request-Id', value: pm.variables.replaceIn('{{$guid}}') })" },
  { when: 'pre', label: 'Send another request first', code: "const answer = await pm.sendRequest('https://example.com/token')\npm.variables.set('token', answer.json().token)" },
]
/** What runs before and after, in Postman's words. The same for a request and a folder. `above`: the folders it is in, the outermost first. */
export function Scripts({ pre, post, onChange, above = [] }: { pre: string; post: string; onChange: (p: { pre?: string; post?: string }) => void; above?: Collection[] }) {
  const [when, setWhen] = useState<'pre' | 'post'>(pre.trim() && !post.trim() ? 'pre' : 'post'), text = when === 'pre' ? pre : post, first = above.filter(f => f[when].trim()).map(f => f.title)
  const dot = (code: string) => !!code.trim() && <span className="api-dot" role="img" aria-label="Set" />
  return <>
    <Tools>
      <Menu label="Snippets" placement="bottom-end" onPick={(code: string) => onChange({ [when]: text.trim() ? `${text.trimEnd()}\n\n${code}\n` : `${code}\n` })} items={SNIPPETS.filter(s => s.when === when).map(s => ({ value: s.code, label: s.label }))} trigger={p => <Button size="s" variant="ghost" icon={<Plus size={14} />} {...p}>Snippet</Button>} />
      <Segmented size="s" label="When it runs" value={when} onChange={setWhen} options={[{ value: 'pre', label: <>Before {dot(pre)}</> }, { value: 'post', label: <>After, tests {dot(post)}</> }]} />
    </Tools>
    {first.length > 0 && <p className="field-hint">{first.length === 1 ? `The script of ${first[0]} runs first.` : `The scripts of ${first.join(', then ')} run first.`}</p>}
    <CodeField key={when} kind="javascript" label={when === 'pre' ? 'Script before the request' : 'Script after the request'} value={text} hint={when === 'pre' ? 'JavaScript with Postman’s pm, before it is sent' : "pm.test('Status is 200', () => pm.response.to.have.status(200))"} onChange={v => onChange({ [when]: v })} />
  </>
}

/** Where the browser's own words say it goes wrong. */
function lineOf(message: string, body: string) {
  const line = /line (\d+)/.exec(message)?.[1] ?? (/end of JSON/.test(message) ? body.trimEnd().split('\n').length : null), at = /position (\d+)/.exec(message)?.[1]
  return line ? `: look at line ${line}` : at ? `: look at line ${body.slice(0, Number(at)).split('\n').length}` : ''
}
/** With its variables filled in: `{"id": {{id}}}` is right once it is sent. */
function wrongJson(body?: string) {
  if (!body?.trim()) return undefined
  try { JSON.parse(body) } catch (e) { return `This isn’t valid JSON${lineOf((e as Error).message, body)}. It is sent as it is.` }
}
/** Also with a variable in the place of a value: it stands in as a text for a moment. */
export function tidyJson(body: string) {
  const mark = 'devflow-variable-', held: string[] = []
  let inside = false
  const safe = body.replace(/\\.|"|\{\{\s*\$?[\w.-]+\s*\}\}/g, m => { if (m === '"') { inside = !inside; return m } if (!m.startsWith('{{') || inside) return m; held.push(m); return `"${mark}${held.length - 1}"` })
  return JSON.stringify(JSON.parse(safe), null, 2).replace(new RegExp(`"${mark}(\\d+)"`, 'g'), (_, i: string) => held[Number(i)])
}
