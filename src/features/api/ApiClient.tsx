import React, { useMemo, useRef, useState } from 'react'
import { ArrowLeft, Copy, FileInput, History, MoreHorizontal, Pencil, Plus, Save, Send, SlidersHorizontal, SquareTerminal, Trash2, TriangleAlert, Webhook, X } from 'lucide-react'
import { addSent, changeApi, forgetApi, sendRequest, variablesOf, type ApiSettings } from '../../core/api/client'
import { fromCurl } from '../../core/api/import'
import { blankRequest, hideSecrets, toCurl, toWire, type RequestDraft } from '../../core/api/request'
import { REQUEST_METHOD, type ApiRequest } from '../../core/model/schemas'

import { act, useProjects, useRecords } from '../../app/hooks'
import { setParam, useRoute } from '../../app/router'
import { Page } from '../../app/Shell'
import { useUi } from '../../app/state'
import { Button, Checkbox, EmptyState, Field, Ghost, IconButton, Input, Menu, SearchField, Segmented, Select, TextArea } from '../../ui'
import { HelperSetup } from '../databases/Databases'
import { useHelper } from '../databases/shared'
import { Answer } from './Answer'
import { openEnvironments, openHistory, openImport, openSaveRequest } from './windows'
import { setBusy, setDraft, setResult, useApiSettings, useWork } from './state'
import './api.css'

const NEW = 'new'
export const draftOf = (r: ApiRequest): RequestDraft => ({ title: r.title, method: r.method, url: r.url, headers: r.headers, auth: r.auth, bodyKind: r.bodyKind, body: r.body, form: r.form, group: r.group, projectId: r.projectId })
/** Opens something typed or pasted as a new request. */
export function startRequest(draft: RequestDraft) { setDraft(NEW, draft); setResult(NEW, undefined); setParam('request', NEW) }

/** Data › API: every saved request. */
export function ApiPage() {
  const { helper, check } = useHelper(), ready = helper.state === 'ready'
  return (
    <Page title="API" icon={Webhook} actions={ready && <Tools projectId={null} />}>
      {!ready && helper.state !== 'checking' ? <HelperSetup helper={helper} check={check} /> : <div className="stack">{ready && <Values />}<Client ready={ready} projectId={null} /></div>}
    </Page>
  )
}
/** The same in a project: its own requests. */
export function ProjectApi({ projectId, ready }: { projectId: string; ready: boolean }) {
  return <div className="stack">{ready && <div className="api-tools"><Values /><Tools projectId={projectId} /></div>}<Client ready={ready} projectId={projectId} /></div>
}

const NONE = '-'
/** Whose values the variables have. */
function Values() {
  const { data } = useApiSettings(true)
  return <div className="api-values">
    {!!data?.environments.length && <Select size="s" className="toolbar-pick" label="Environment" value={data.active ?? NONE} options={[{ value: NONE, label: 'No environment' }, ...data.environments.map(e => ({ value: e.id, label: e.name }))]}
      onChange={v => void changeApi(s => ({ ...s, active: v === NONE ? null : v }))} />}
    <Button size="s" icon={<SlidersHorizontal size={14} />} onClick={() => openEnvironments()}>Variables</Button>
  </div>
}
function Tools({ projectId }: { projectId: string | null }) {
  return <>
    <IconButton label="History" onClick={() => openHistory(startRequest)}><History size={16} /></IconButton>
    <IconButton label="Import cURL or OpenAPI" onClick={() => openImport(projectId, startRequest)}><FileInput size={16} /></IconButton>
    <Button variant="primary" icon={<Plus size={14} />} onClick={() => startRequest(blankRequest(projectId))}>New request</Button>
  </>
}

const SAMPLES = ['Create an order', 'List orders', 'Sign in', 'Health'].map((title, i) => ({ id: `${i}`, title, method: i % 2 ? 'GET' : 'POST', group: '', projectId: null }) as ApiRequest)

function Client({ projectId, ready }: { projectId: string | null; ready: boolean }) {
  const all = useRecords('request'), settings = useApiSettings(ready), projects = useProjects() ?? [], asked = useRoute().params.get('request'), drafts = useWork(s => s.drafts)
  const [text, setText] = useState('')
  const list = useMemo(() => all?.filter(r => !projectId || r.projectId === projectId).sort((a, b) => a.order - b.order || a.title.localeCompare(b.title)), [all, projectId])
  if (settings.error) return <EmptyState art="missing" title="The variables can’t be opened" actions={<><Button variant="primary" onClick={settings.reload}>Try again</Button><Button onClick={() => void forgetApi().then(settings.reload)}>Start with none</Button></>}>
    {settings.error.message || 'The key they were saved with isn’t on this computer any more.'} Your saved requests are all still there.
  </EmptyState>
  if (!list || !settings.data) return <Ghost><div className="api-split"><List list={SAMPLES} open={null} names={() => ''} drafts={{}} /></div></Ghost>
  const saved = list.find(r => r.id === asked), draft = asked ? drafts[asked] ?? (saved && draftOf(saved)) ?? (asked === NEW ? blankRequest(projectId) : undefined) : undefined
  if (!list.length && !draft) return <EmptyState art="link" title="Call an API from here" actions={<><Button variant="primary" icon={<Plus size={14} />} onClick={() => startRequest(blankRequest(projectId))}>New request</Button><Button icon={<FileInput size={14} />} onClick={() => openImport(projectId, startRequest)}>Import</Button></>}>
    Send requests to your own server or any other and see what comes back. Paste a cURL command, or import an OpenAPI file to get all of its requests.
  </EmptyState>
  const words = text.trim().toLowerCase(), shown = list.filter(r => !words || `${r.title} ${r.method} ${r.url} ${r.group}`.toLowerCase().includes(words))
  const names = (r: ApiRequest) => [projectId ? '' : projects.find(p => p.id === r.projectId)?.name, r.group].filter(Boolean).join(' · ')
  return (
    <div className="api-split" data-open={draft ? true : undefined}>
      {list.length > 0 && <aside className="api-side" aria-label="Saved requests">
        {list.length > 6 && <SearchField size="s" value={text} onChange={setText} placeholder="Find a request" aria-label="Find a request" />}
        {shown.length ? <List list={shown} open={asked} names={names} drafts={drafts} /> : <EmptyState compact art="search" title="No request matches" actions={<Button size="s" onClick={() => setText('')}>Clear the search</Button>} />}
      </aside>}
      {draft ? <Editor key={asked} id={asked!} saved={saved} draft={draft} settings={settings.data} alone={!list.length} />
        : <div className="api-none">{asked ? <EmptyState art="missing" title="This request isn’t here">It was deleted, or it belongs to another project.</EmptyState> : <EmptyState art="link" title="Choose a request">Or start a new one.</EmptyState>}</div>}
    </div>
  )
}

export const Method = ({ method }: { method: string }) => <span className="api-method" data-method={method}>{method === 'DELETE' ? 'DEL' : method === 'OPTIONS' ? 'OPT' : method}</span>

function List({ list, open, names, drafts }: { list: ApiRequest[]; open: string | null; names: (r: ApiRequest) => string; drafts: Record<string, RequestDraft> }) {
  const groups = new Map<string, ApiRequest[]>()
  for (const r of list) groups.set(names(r), [...(groups.get(names(r)) ?? []), r])
  return <div className="api-list">{[...groups].sort(([a], [b]) => a.localeCompare(b)).map(([name, items]) => (
    <section key={name}>{name && <h3>{name}</h3>}
      <ul>{items.map(r => <li key={r.id}><button type="button" aria-current={r.id === open || undefined} onClick={() => setParam('request', r.id)}><Method method={drafts[r.id]?.method ?? r.method} /><span>{r.title}</span>{drafts[r.id] && <span className="api-dot" role="img" aria-label="Not saved" />}</button></li>)}</ul>
    </section>
  ))}</div>
}

type Part = 'body' | 'headers' | 'auth'
let turn = 0

function Editor({ id, saved, draft: d, settings, alone }: { id: string; saved?: ApiRequest; draft: RequestDraft; settings: ApiSettings; alone: boolean }) {
  const [part, setPart] = useState<Part>(d.bodyKind !== 'none' ? 'body' : d.auth.kind !== 'none' ? 'auth' : 'headers')
  const result = useWork(s => s.results[id]), busy = useWork(s => s.busy[id]) !== undefined, changed = useWork(s => !!s.drafts[id]), form = useRef<HTMLFormElement>(null)
  const set = (p: Partial<RequestDraft>) => setDraft(id, { ...d, ...p })
  const vars = variablesOf(settings), { wire, missing } = toWire(d, vars), sends = d.method !== 'GET' && d.method !== 'HEAD'
  const toast = (text: string) => useUi.getState().toast({ text })

  const go = async () => {
    if (!wire.url || missing.length) return
    const mine = ++turn
    setBusy(id, mine)
    const now = () => useWork.getState().busy[id] === mine
    let status: number | null = null, ms: number | null = null, error: string | null = null
    try {
      const answer = await sendRequest(wire)
      ;({ status, ms } = answer)
      if (now()) setResult(id, { answer })
    } catch (e) { error = (e as Error).message; if (now()) setResult(id, { error }) }
    if (now()) setBusy(id, undefined)
    void addSent({ request: d, requestId: saved?.id ?? null, status, ms, error }).catch(() => {})
  }
  /** Passwords and keys become variables on this computer first: what is saved goes to the backup. */
  const store = async (r: RequestDraft) => {
    const { request, secrets } = hideSecrets(r, vars)
    if (secrets.length) await changeApi(s => ({ ...s, shared: [...s.shared, ...secrets] }))
    const fields = { ...request, title: request.title.trim() || `${request.method} ${request.url}`.slice(0, 200) }
    const done = await act<ApiRequest>(saved ? 'request.update' : 'request.create', saved ? { id: saved.id, ...fields } : fields, { quiet: true })
    if (!done) return false
    if (!saved) { const last = useWork.getState().results[id]; setResult(done.id, last); setResult(id, undefined) }
    setDraft(id, null)
    if (!saved) setParam('request', done.id)
    toast(secrets.length ? `Saved. ${secrets.length === 1 ? `The secret in it is now {{${secrets[0].name}}}, on this computer only` : `The ${secrets.length} secrets in it are now variables, on this computer only`}` : 'Saved')
    return true
  }
  const save = () => (saved ? void store(d) : openSaveRequest(d, 'Save request', store))
  const pick = (v: string) => {
    if (v === 'curl') void navigator.clipboard.writeText(toCurl(d)).then(() => toast('Copied as cURL'))
    else if (v === 'edit') openSaveRequest(d, 'Edit request', store)
    else if (v === 'copy') startRequest({ ...d, title: d.title ? `${d.title} copy` : '' })
    else if (v === 'revert') setDraft(id, null)
    else if (v === 'trash') void act('request.delete', { id: saved!.id }).then(ok => { if (ok) { setDraft(id, null); setParam('request', null) } })
  }
  const paste = (e: React.ClipboardEvent) => {
    const curl = fromCurl(e.clipboardData.getData('text'))
    if (!curl) return
    e.preventDefault()
    setDraft(id, { ...curl, title: d.title || curl.title, projectId: d.projectId, group: d.group })
    if (curl.bodyKind !== 'none') setPart('body')
    toast('Filled in from the cURL command')
  }
  const count = (n: number) => (n ? <span className="count">{n}</span> : null)
  return (
    <div className="api-main">
      <form ref={form} className="api-form" onSubmit={e => { e.preventDefault(); void go() }}
        onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); void go() } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 's') { e.preventDefault(); save() } }}>
        <div className="api-title">
          {!alone && <span className="api-back"><IconButton small label="All requests" onClick={() => setParam('request', null)}><ArrowLeft size={16} /></IconButton></span>}
          <h2>{saved ? d.title : d.title || 'New request'}</h2>
          {changed && saved && <span className="faint">Not saved</span>}
          <Button size="s" icon={<Save size={14} />} disabled={!!saved && !changed || !d.url.trim()} onClick={save}>Save</Button>
          <Menu label="Request actions" placement="bottom-end" onPick={pick} items={[
            ...(saved ? [{ value: 'edit', label: 'Rename or move…', icon: <Pencil size={14} /> }, { value: 'copy', label: 'Duplicate', icon: <Copy size={14} /> }] : []),
            { value: 'curl', label: 'Copy as cURL', icon: <SquareTerminal size={14} />, disabled: !d.url.trim() },
            ...(saved && changed ? [{ value: 'revert', label: 'Undo the changes', icon: <X size={14} /> }] : []),
            ...(saved ? ['divider' as const, { value: 'trash', label: 'Move to Trash', icon: <Trash2 size={14} />, danger: true }] : [])]}
            trigger={p => <IconButton small label="Request actions" {...p}><MoreHorizontal size={16} /></IconButton>} />
        </div>
        <div className="api-line">
          <Select className="api-verb" label="Method" searchable={false} value={d.method} options={[...REQUEST_METHOD]} onChange={m => m && set({ method: m })} />
          <Input className="mono" value={d.url} aria-label="Address" placeholder="localhost:3000/api/orders" spellCheck={false} autoComplete="off" autoFocus={!d.url} onPaste={paste} onChange={e => set({ url: e.target.value })} />
          {busy ? <Button onClick={() => setBusy(id, undefined)}>Cancel</Button> : <Button type="submit" variant="primary" icon={<Send size={14} />} disabled={!d.url.trim() || missing.length > 0}>Send</Button>}
        </div>
        {missing.length > 0 && <p className="notice amber"><TriangleAlert size={15} /><span>{missing.map(m => <code key={m}>{m}</code>).reduce<React.ReactNode[]>((a, c, i) => (i ? [...a, ', ', c] : [c]), [])} {missing.length === 1 ? 'has' : 'have'} no value yet.</span><Button size="s" onClick={() => openEnvironments(missing)}>Set {missing.length === 1 ? 'it' : 'them'}</Button></p>}
        <Segmented<Part> size="s" label="Part of the request" value={part} onChange={setPart} options={[{ value: 'headers', label: <>Headers {count(d.headers.filter(h => h.on).length)}</> }, { value: 'auth', label: <>Sign-in {d.auth.kind !== 'none' && <span className="api-dot" role="img" aria-label="Set" />}</> }, { value: 'body', label: <>Body {sends && d.bodyKind !== 'none' && <span className="api-dot" role="img" aria-label="Set" />}</> }]} />
        {part === 'headers' ? <Pairs noun="header" list={d.headers} onChange={headers => set({ headers })} />
          : part === 'auth' ? <div className="form-grid">
            <Field label="Kind"><Select label="Kind" searchable={false} value={d.auth.kind} options={[{ value: 'none', label: 'None' }, { value: 'bearer', label: 'Bearer token' }, { value: 'basic', label: 'Name and password' }]} onChange={kind => kind && set({ auth: { ...d.auth, kind } })} /></Field>
            {d.auth.kind === 'basic' && <Field label="Name" className="half"><Input value={d.auth.user} autoComplete="off" spellCheck={false} onChange={e => set({ auth: { ...d.auth, user: e.target.value } })} /></Field>}
            {d.auth.kind !== 'none' && <Field label={d.auth.kind === 'basic' ? 'Password' : 'Token'} className={d.auth.kind === 'basic' ? 'half' : undefined} hint="Saving keeps it on this computer as a variable. The backup never gets it.">
              <Input className="mono" type={d.auth.secret && !d.auth.secret.includes('{{') ? 'password' : 'text'} value={d.auth.secret} autoComplete="off" spellCheck={false} onChange={e => set({ auth: { ...d.auth, secret: e.target.value } })} /></Field>}
          </div>
          : !sends ? <p className="muted">A {d.method} request has no body.</p>
          : <div className="form-grid">
            <Field label="Kind"><Select label="Kind" searchable={false} value={d.bodyKind} options={[{ value: 'none', label: 'None' }, { value: 'json', label: 'JSON' }, { value: 'form', label: 'Form fields' }, { value: 'text', label: 'Text' }]} onChange={bodyKind => bodyKind && set({ bodyKind })} /></Field>
            {d.bodyKind === 'form' ? <Pairs noun="field" list={d.form} onChange={form => set({ form })} />
              : d.bodyKind !== 'none' && <Field label="Body" error={d.bodyKind === 'json' ? wrongJson(wire.body) : undefined} hint="It is saved with the request, and so in your backup. Put a password in a variable."><TextArea className="code-edit" rows={8} spellCheck={false} value={d.body} onChange={e => set({ body: e.target.value })} /></Field>}
          </div>}
      </form>
      <Answer result={result} busy={busy} />
    </div>
  )
}

/** With its variables filled in: `{"id": {{id}}}` is right once it is sent. */
function wrongJson(body?: string) {
  if (!body?.trim()) return undefined
  try { JSON.parse(body) } catch { return 'This isn’t valid JSON. It is sent as it is.' }
}

function Pairs({ noun, list, onChange }: { noun: string; list: RequestDraft['headers']; onChange: (list: RequestDraft['headers']) => void }) {
  const at = (i: number, p: Partial<RequestDraft['headers'][number]>) => onChange(list.map((x, n) => (n === i ? { ...x, ...p } : x)))
  return (
    <div className="api-pairs">
      {list.map((p, i) => <div key={i} className="api-pair" data-off={!p.on || undefined}>
        <Checkbox checked={p.on} aria-label={`Send ${p.name || `${noun} ${i + 1}`}`} onChange={on => at(i, { on })} />
        <Input className="mono" value={p.name} aria-label={`Name of ${noun} ${i + 1}`} placeholder="Name" spellCheck={false} autoComplete="off" autoFocus={!p.name && i === list.length - 1} onChange={e => at(i, { name: e.target.value })} />
        <Input className="mono" value={p.value} aria-label={`Value of ${noun} ${i + 1}`} placeholder="Value" spellCheck={false} autoComplete="off" onChange={e => at(i, { value: e.target.value })} />
        <IconButton small label={`Remove ${p.name || `${noun} ${i + 1}`}`} onClick={() => onChange(list.filter((_, n) => n !== i))}><X size={14} /></IconButton>
      </div>)}
      <div><Button size="s" icon={<Plus size={14} />} onClick={() => onChange([...list, { name: '', value: '', on: true }])}>Add {noun}</Button></div>
    </div>
  )
}
