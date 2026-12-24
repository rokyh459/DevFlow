import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { CircleCheck, Code as CodeIcon, Cookie as CookieIcon, Copy, Download, File as FileIcon, FileInput, Folder, History, MoreHorizontal, Play, Plus, SlidersHorizontal, Trash2, TriangleAlert, Webhook, X } from 'lucide-react'
import { changeApi, clearHistory, loadApi, newEnvironment, sendRequest, variablesOf, type Cookie, type Environment } from '../../core/api/client'
import { LANGUAGES, toCode, type Language } from '../../core/api/codegen'
import { readRows } from '../../core/api/data'
import { countFolders, detect, hasScripts, type Found } from '../../core/api/detect'
import { countRequests, toPostmanEnvironment, type FolderDraft } from '../../core/api/postman'
import { draftOf, foldersOf, hideFolderSecrets, hideSecrets, type Auth, type RequestDraft } from '../../core/api/request'
import { runRequest, type Outcome } from '../../core/api/run'
import { NAME, type Variable } from '../../core/api/variables'
import { highlightCode } from '../../core/docs/highlight'
import type { ApiRequest, Collection, Project } from '../../core/model/schemas'
import { ago, download, plural } from '../../app/format'
import { act, useProjects, useRecords } from '../../app/hooks'
import { projectOptions } from '../../app/options'
import { useUi } from '../../app/state'
import { Button, Checkbox, EmptyState, Field, Ghost, IconButton, Input, Menu, NumberField, Pill, SearchField, Segmented, Select, TextArea, WindowForm, WindowPanel, openWindow } from '../../ui'
import { Answer, toneOf } from './Answer'
import { Scripts } from './ApiClient'
import { AuthForm } from './Auth'
import { ToolSlot, VarRows, VarsProvider } from './fields'
import { Method, moveTo } from './Sidebar'
import { useApiSettings, useHistory } from './state'
import { allIn, createTree, inOrder, pathOf } from './tree'

/* ── Name and place ── */

const NEW = '+'
const placeOptions = (folders: Collection[], projects: Project[]) => inOrder(folders).map(f => ({ value: f.id, label: pathOf(f, folders), description: projects.find(p => p.id === f.projectId)?.name })).sort((a, b) => a.label.localeCompare(b.label))
export const openSaveRequest = (draft: RequestDraft, title: string, onSave: (d: RequestDraft) => Promise<boolean>) =>
  openWindow(close => <SaveRequest draft={draft} title={title} onSave={onSave} close={close} />, { icon: <Webhook size={16} /> })
/** What a request is called until somebody says otherwise: the end of its address. */
const nameFor = (d: RequestDraft) => d.title || d.url.split(/[?#]/)[0].replace(/^[a-z]+:\/\//i, '').replace(/^[^/]*\/(?=.)/, '').replace(/\/+$/, '').slice(0, 200)
function SaveRequest({ draft, title, onSave, close }: { draft: RequestDraft; title: string; onSave: (d: RequestDraft) => Promise<boolean>; close: () => void }) {
  const projects = useProjects() ?? [], folders = useRecords('collection') ?? [], [v, setV] = useState({ title: nameFor(draft), projectId: draft.projectId, collectionId: draft.collectionId }), [fresh, setFresh] = useState(''), [busy, setBusy] = useState(false)
  const inside = folders.find(f => f.id === v.collectionId), making = v.collectionId === NEW
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true)
    try {
      let { collectionId } = v
      if (making) { const made = await act<Collection>('collection.create', { title: fresh.trim(), projectId: v.projectId }, { quiet: true }); if (!made) return; collectionId = made.id }
      // In a folder that signs in for all, a new request does as they do.
      const auth = collectionId && !draft.collectionId && draft.auth.kind === 'none' ? { ...draft.auth, kind: 'inherit' as const } : draft.auth
      if (await onSave({ ...draft, auth, title: v.title, collectionId, projectId: inside ? inside.projectId : v.projectId, group: '' })) close()
    } finally { setBusy(false) }
  }
  return (
    <WindowForm title={title} onSubmit={submit} onClose={close} footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button type="submit" variant="primary" loading={busy} disabled={!v.title.trim() || (making && !fresh.trim())}>Save</Button></>}>
      <div className="form-grid">
        <Field label="Name" required><Input autoFocus value={v.title} onFocus={e => e.target.select()} onChange={e => setV({ ...v, title: e.target.value })} /></Field>
        <Field label="Collection"><Select label="Collection" value={v.collectionId} allowEmpty="None" options={[...placeOptions(folders, projects), { value: NEW, label: 'New collection…', divided: true }]} onChange={collectionId => setV({ ...v, collectionId })} /></Field>
        {making && <Field label="Name of the collection" required><Input autoFocus value={fresh} onChange={e => setFresh(e.target.value)} /></Field>}
        {!inside && (draft.title || !draft.projectId) && <Field label="Project"><Select label="Project" value={v.projectId} allowEmpty="None" options={projectOptions(projects)} onChange={projectId => setV({ ...v, projectId })} /></Field>}
      </div>
    </WindowForm>
  )
}

/* ── A collection or a folder in one ── */

export const openFolder = (folder: Collection | null, at: { projectId: string | null; parentId: string | null }) => openWindow(close => <FolderForm folder={folder} at={at} close={close} />, { ...(folder ? { id: `api-folder-${folder.id}` } : {}), icon: <Folder size={16} /> })
type FolderPart = 'about' | 'auth' | 'vars' | 'scripts'
function FolderForm({ folder, at, close }: { folder: Collection | null; at: { projectId: string | null; parentId: string | null }; close: () => void }) {
  const projects = useProjects() ?? [], folders = useRecords('collection') ?? [], requests = useRecords('request') ?? [], { data: settings } = useApiSettings(true), [part, setPart] = useState<FolderPart>('about'), [busy, setBusy] = useState(false), [slot, setSlot] = useState<HTMLElement | null>(null)
  const [v, setV] = useState(() => ({ title: folder?.title ?? '', about: folder?.about ?? '', auth: folder?.auth ?? { kind: 'inherit' as const, user: '', secret: '' }, vars: folder?.vars ?? [], pre: folder?.pre ?? '', post: folder?.post ?? '', projectId: at.projectId }))
  const above = foldersOf(at.parentId, folders), word = at.parentId ? 'folder' : 'collection', set = (p: Partial<typeof v>) => setV(s => ({ ...s, ...p }))
  const vars = settings ? variablesOf(settings, [{ id: folder?.id ?? '', vars: v.vars }, ...above]) : []
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true)
    try {
      const { folder: safe, secrets } = hideFolderSecrets({ ...v, vars: v.vars.map(x => ({ name: x.name.trim(), value: x.value })).filter(x => x.name) }, vars)
      if (secrets.length) await changeApi(s => ({ ...s, shared: [...s.shared, ...secrets] }))
      const done = await act<Collection>(folder ? 'collection.update' : 'collection.create', { ...(folder ? { id: folder.id } : { parentId: at.parentId }), ...safe }, { quiet: true })
      if (!done) return
      // A value a script gave it would hide the one that was just written.
      if (folder) await changeApi(s => ({ ...s, folders: { ...s.folders, [folder.id]: (s.folders?.[folder.id] ?? []).filter(x => safe.vars.find(y => y.name === x.name)?.value === folder.vars.find(y => y.name === x.name)?.value) } }))
      if (folder && v.projectId !== folder.projectId) await moveTo(folder.id, v.projectId, folders, requests)
      if (secrets.length) useUi.getState().toast({ text: `Saved. ${plural(secrets.length, 'secret')} in it ${secrets.length === 1 ? 'is now a variable' : 'are now variables'}, on this computer only` })
      close()
    } finally { setBusy(false) }
  }
  const dot = (on: boolean) => on && <span className="api-dot" role="img" aria-label="Set" />
  return (
    <WindowForm size="l" title={folder ? `Edit ${word}` : `New ${word}`} name={v.title || undefined} onSubmit={submit} footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button type="submit" variant="primary" loading={busy} disabled={!v.title.trim()}>Save</Button></>}>
      <VarsProvider value={vars}><div className="form-grid">
        <Field label="Name" required><Input autoFocus value={v.title} onChange={e => set({ title: e.target.value })} /></Field>
        <div className="api-parts"><Segmented<FolderPart> size="s" label={`Part of the ${word}`} value={part} onChange={setPart} options={[{ value: 'about', label: 'About' }, { value: 'auth', label: <>Auth {dot(!['inherit', 'none'].includes(v.auth.kind))}</> }, { value: 'vars', label: <>Variables {v.vars.length > 0 && <span className="count">{v.vars.length}</span>}</> }, { value: 'scripts', label: <>Scripts {dot(!!(v.pre.trim() || v.post.trim()))}</> }]} /><div ref={setSlot} className="api-parts-tools" /></div>
        <ToolSlot value={slot}>
        {part === 'about' ? <>
          <Field label="About"><TextArea autosize rows={3} value={v.about} onChange={e => set({ about: e.target.value })} /></Field>
          {!at.parentId && <Field label="Project"><Select label="Project" value={v.projectId} allowEmpty="None" options={projectOptions(projects)} onChange={projectId => set({ projectId })} /></Field>}
        </> : part === 'auth' ? <AuthForm auth={v.auth} onChange={auth => set({ auth })} inherit from={above.find(f => f.auth.kind !== 'inherit')} vars={vars} settings={settings} />
          : part === 'vars' ? <VarRows list={v.vars} onChange={vars => set({ vars: vars.map(x => ({ name: x.name, value: x.value })) })} />
          : <Scripts pre={v.pre} post={v.post} onChange={set} above={[...above].reverse()} />}
        </ToolSlot>
      </div></VarsProvider>
    </WindowForm>
  )
}

/* ── Variables ── */

export const openEnvironments = (missing: string[] = []) => openWindow(close => <Environments missing={missing} close={close} />, { id: 'api-variables', icon: <SlidersHorizontal size={16} /> })
const SHARED = '-'
function Environments({ missing, close }: { missing: string[]; close: () => void }) {
  const { data, error } = useApiSettings(true)
  if (error) return <WindowPanel label="Variables"><p className="notice red" role="alert"><span>{error.message}</span></p></WindowPanel>
  if (!data) return <WindowPanel label="Variables"><Ghost><p>Reading the variables of this computer</p></Ghost></WindowPanel>
  return <EnvironmentForm start={{ shared: data.shared, environments: data.environments }} active={data.active} missing={missing} close={close} />
}
function EnvironmentForm({ start, active, missing, close }: { start: { shared: Variable[]; environments: Environment[] }; active: string | null; missing: string[]; close: () => void }) {
  const [at, setAt] = useState(active ?? SHARED), [used, setUsed] = useState(active), [find, setFind] = useState(''), [busy, setBusy] = useState(false), tabs = useRef<HTMLDivElement>(null)
  useEffect(() => { tabs.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [at])
  const [v, setV] = useState(() => {
    const add = (vars: Variable[]) => [...vars, ...missing.filter(m => !vars.some(x => x.name === m)).map(name => ({ name, value: '', secret: /token|secret|password|key/i.test(name) }))]
    return { shared: active ? start.shared : add(start.shared), environments: start.environments.map(e => (e.id === active ? { ...e, vars: add(e.vars) } : e)) }
  })
  const env = v.environments.find(e => e.id === at), vars = env ? env.vars : v.shared
  const setVars = (next: Variable[]) => setV(s => (env ? { ...s, environments: s.environments.map(e => (e.id === env.id ? { ...e, vars: next } : e)) } : { ...s, shared: next }))
  const put = (e: Environment) => { setV(s => ({ ...s, environments: [...s.environments, e] })); setAt(e.id); setUsed(u => u ?? (v.environments.length ? null : e.id)) }
  const add = () => put(newEnvironment(`Environment ${v.environments.length + 1}`))
  const filled = (list: Variable[]) => list.filter(x => x.name.trim() || x.value)
  const wrong = [{ id: SHARED, name: 'Every environment', vars: v.shared }, ...v.environments].flatMap(e => filled(e.vars).filter((x, i, all) => !NAME.test(x.name.trim()) || all.findIndex(y => y.name.trim() === x.name.trim()) !== i).map(x => ({ x, in: e })))[0], bad = wrong?.x
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true)
    const clean = (list: Variable[]) => filled(list).map(x => ({ ...x, name: x.name.trim() }))
    try {
      await changeApi(s => ({ ...s, shared: clean(v.shared), environments: v.environments.map(x => ({ ...x, name: x.name.trim() || 'Environment', vars: clean(x.vars) })), active: v.environments.some(x => x.id === used) ? used : null }))
      close()
    } catch (err) { useUi.getState().toast({ text: (err as Error).message }) } finally { setBusy(false) }
  }
  return (
    <WindowForm size="l" title="Variables" onSubmit={submit}
      footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button type="submit" variant="primary" loading={busy} disabled={!!bad}>Save</Button></>}>
      <div className="api-vars">
        <div className="api-envs">
          <div ref={tabs} className="api-parts-tabs" data-glass-scroll="hidden"><Segmented size="s" label="Variables of" value={at} onChange={x => { setAt(x); setFind('') }} options={[{ id: SHARED, name: 'Every environment', vars: v.shared }, ...v.environments].map(e => ({ value: e.id, label: <>{e.name || 'Environment'} {filled(e.vars).length > 0 && <span className="count">{filled(e.vars).length}</span>}{e.id === used && <span className="api-dot" role="img" aria-label="In use" />}</> }))} /></div>
          <Button size="s" variant="ghost" icon={<Plus size={14} />} onClick={add}>New environment</Button>
        </div>
        {env && <div className="api-env">
          <Input size="s" value={env.name} aria-label="Name of the environment" placeholder="Name" onChange={e => setV(s => ({ ...s, environments: s.environments.map(x => (x.id === env.id ? { ...x, name: e.target.value } : x)) }))} />
          <Checkbox label="Use for requests" checked={env.id === used} onChange={on => setUsed(on ? env.id : null)} />
          <Menu label="Environment actions" placement="bottom-end" onPick={(x: string) => {
            if (x === 'copy') put(newEnvironment(`${env.name} copy`, env.vars))
            else if (x === 'remove') { setV(s => ({ ...s, environments: s.environments.filter(y => y.id !== env.id) })); setAt(SHARED); if (used === env.id) setUsed(null) }
            else { download(`${env.name.replace(/[^\w.-]+/g, '-')}.postman_environment.json`, JSON.stringify(toPostmanEnvironment(env), null, 2), 'application/json'); if (env.vars.some(y => y.secret)) useUi.getState().toast({ text: 'Exported, without the hidden values' }) }
          }} items={[{ value: 'copy', label: 'Duplicate', icon: <Copy size={14} /> }, { value: 'export', label: 'Export for Postman', icon: <Download size={14} /> }, 'divider', { value: 'remove', label: 'Remove', icon: <Trash2 size={14} />, danger: true }]}
            trigger={p => <IconButton small label="Environment actions" {...p}><MoreHorizontal size={16} /></IconButton>} />
        </div>}
        {(vars.length > 10 || find) && <SearchField size="s" value={find} onChange={setFind} placeholder="Find a variable" aria-label="Find a variable" />}
        <VarRows key={at} secrets focus={missing[0]} list={vars} onChange={setVars} find={find} bad={bad} />
        {bad ? <p className="field-error" role="alert"><span>{!bad.name.trim() ? 'Give every variable a name.' : NAME.test(bad.name.trim()) ? `There are two variables called ${bad.name.trim()}.` : `“${bad.name}” can’t be a name. Use letters, numbers, dots, - and _.`}</span>{wrong.in.id !== at && <button type="button" className="link-btn" onClick={() => setAt(wrong.in.id)}>Show it in {wrong.in.name || 'Environment'}</button>}</p>
          : <p className="field-hint">Write <code>{'{{name}}'}</code> in a request to use one. {env ? 'These win over those of every environment.' : v.environments.length ? 'An environment’s own win over these.' : 'An environment, like Local or Staging, has values of its own.'}</p>}
      </div>
    </WindowForm>
  )
}

/* ── History ── */

export const openHistory = (open: (d: RequestDraft) => void) => openWindow(close => <Past open={d => { open(d); close() }} />, { id: 'api-history', icon: <History size={16} /> })
function Past({ open }: { open: (d: RequestDraft) => void }) {
  const { data, error } = useHistory(true), [text, setText] = useState(''), words = text.trim().toLowerCase(), list = (data ?? []).filter(s => !words || `${s.request.method} ${s.request.url} ${s.request.title} ${s.status ?? 'failed'}`.toLowerCase().includes(words))
  return (
    <WindowPanel label="History" tools={!!data?.length && <Button size="s" variant="ghost" onClick={() => void clearHistory()}>Clear</Button>}>
      {error ? <EmptyState compact art="missing" title="The history can’t be opened" actions={<Button size="s" onClick={() => void clearHistory()}>Clear it</Button>}>{error.message}</EmptyState>
        : data && !data.length ? <EmptyState compact art="clear" title="Nothing sent yet">The last 100 requests are kept here, on this computer only.</EmptyState>
        : <Ghost on={!data}>{(data?.length ?? 0) > 6 && <SearchField size="s" value={text} onChange={setText} placeholder="Find a request" aria-label="Find in the history" />}{words && !list.length && <p className="muted">No request matches.</p>}<ul className="api-past">{list.map(s => <li key={s.id}><button type="button" onClick={() => open(draftOf(s.request))}>
          <Method method={s.request.method} url={s.request.url} /><span className="mono">{s.request.url}</span>
          <Pill tone={s.status === null ? 'red' : toneOf(s.status)}>{s.status ?? 'Failed'}</Pill><span className="faint">{ago(s.at)}</span>
        </button></li>)}</ul></Ghost>}
    </WindowPanel>
  )
}

/* ── Import ── */

export const openImport = (projectId: string | null, open: (d: RequestDraft) => void) => openWindow(close => <Import projectId={projectId} open={open} close={close} />, { id: 'api-import', icon: <FileInput size={16} /> })
interface Source { name: string; text: string; /** The address it came from. */ at?: string }
type Read = { found: Found; error?: undefined } | { found?: undefined; error: string }
const readSource = (s: Source): Read => { try { return { found: detect(s.text, s) } } catch (e) { return { error: (e as Error).message } } }
/** What was recognised, in a line. */
const sayFound = (f: Found): string => {
  if (f.kind === 'request') return `A cURL command: ${f.request.method} ${f.request.url}`
  if (f.kind === 'address') return 'An address. The file there is read first.'
  if (f.kind === 'environment') return `The environment ${f.environment.name}, with ${plural(f.environment.vars.length, 'variable')}`
  const folders = countFolders(f.folder)
  return `${f.from}: ${f.folder.title}, ${plural(countRequests(f.folder), 'request')}${folders ? ` in ${plural(folders, 'folder')}` : ''}${f.left.length ? `, without ${f.left.join(', ')}` : ''}`
}
function Import({ projectId: first, open, close }: { projectId: string | null; open: (d: RequestDraft) => void; close: () => void }) {
  const projects = useProjects() ?? [], collections = useRecords('collection') ?? [], [text, setText] = useState(''), [files, setFiles] = useState<Source[]>([]), [projectId, setProjectId] = useState(first), [error, setError] = useState(''), [busy, setBusy] = useState(false), [over, setOver] = useState(false), file = useRef<HTMLInputElement>(null)
  const late = useDeferredValue(text), typed = useMemo(() => (late.trim() ? readSource({ name: '', text: late }) : null), [late]), read = useMemo(() => files.map(readSource), [files])
  const found = (files.length ? read : typed ? [typed] : []).flatMap(r => (r.found ? [r.found] : [])), trees = found.flatMap(f => (f.kind === 'collection' ? [f.folder] : [])), requests = trees.reduce((n, f) => n + countRequests(f), 0)
  const again = trees.filter(t => collections.some(c => !c.parentId && c.title === t.title && c.projectId === projectId)).map(t => t.title)
  /** Its secrets become variables on this computer before any of it is saved. */
  const keep = async (folder: FolderDraft) => {
    const secrets: Variable[] = [], settings = await loadApi(), taken = variablesOf(settings)
    const clean = (f: FolderDraft): FolderDraft => {
      const { folder: safe, secrets: own } = hideFolderSecrets(f, [...taken, ...secrets]); secrets.push(...own)
      return { ...safe, folders: f.folders.map(clean), requests: f.requests.map(r => { const x = hideSecrets(r, [...taken, ...secrets]); secrets.push(...x.secrets); return x.request }) }
    }
    const safe = clean(folder)
    if (secrets.length) await changeApi(s => ({ ...s, shared: [...s.shared, ...secrets] }))
    if (!await createTree(safe, projectId)) throw new Error(`${folder.title} couldn’t be saved.`)
  }
  const add = (list: Source[]) => { setFiles(f => [...f, ...list]); setError('') }
  const addFiles = (list: FileList | null) => { const all = [...(list ?? [])]; if (all.length) void Promise.all(all.map(async f => ({ name: f.name, text: await f.text() }))).then(add, (e: Error) => setError(e.message)) }
  const get = async (url: string) => {
    const a = await sendRequest({ method: 'GET', url, headers: [] })
    if (a.status >= 400) throw new Error(`The server answered ${a.status} ${a.statusText}`.trim() + '. Look at the address.')
    if (a.text === undefined || a.cut) throw new Error('What is there isn’t a text that can be read whole.')
    add([{ name: url, text: a.text, at: url }]); setText('')
  }
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const now: { from: Source | null; read: Read }[] = files.length ? files.map((from, i) => ({ from, read: read[i] })) : [{ from: null, read: readSource({ name: '', text }) }], wrong = now.find(n => n.read.error)
    if (wrong) { if (!wrong.from) setError(wrong.read.error!); return }
    setBusy(true); setError('')
    const said: string[] = []
    try {
      for (const { from, read: { found: f } } of now) {
        if (f!.kind === 'address') { await get(f!.url); return }
        if (f!.kind === 'request') open({ ...f!.request, projectId })
        else if (f!.kind === 'environment') { const { environment: env } = f!; await changeApi(s => ({ ...s, environments: [...s.environments, env], active: s.active ?? env.id })); said.push(`the environment ${env.name}`) }
        else { await keep(f!.folder); said.push(`${plural(countRequests(f!.folder), 'request')} from ${f!.folder.title}`) }
        // What is in isn't brought in twice when a later one fails.
        if (from) setFiles(l => l.filter(x => x !== from))
      }
      close()
    } catch (err) { setError((err as Error).message) } finally {
      if (said.length) useUi.getState().toast({ text: `Imported ${said.join(', and ')}` })
      setBusy(false)
    }
  }
  const one = found.length === 1 ? found[0].kind : null
  const go = one === 'request' ? 'Open the request' : one === 'address' ? 'Read the file' : requests ? `Import ${plural(requests, 'request')}` : 'Import'
  const notes = [...(again.length ? [`${again.join(' and ')} ${again.length === 1 ? 'is' : 'are'} here already: this adds another.`] : []), ...(trees.some(hasScripts) ? ['It has scripts, which run when its requests are sent.'] : [])]
  return (
    <WindowForm size="l" title="Import" onSubmit={e => void submit(e)} onClose={close}
      footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button type="submit" variant="primary" loading={busy} disabled={files.length ? read.some(r => r.error) : !text.trim()}>{go}</Button></>}>
      <div className="api-import" data-over={over || undefined} onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true) } }} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false) }} onDrop={e => { if (!e.dataTransfer.files.length) return; e.preventDefault(); setOver(false); addFiles(e.dataTransfer.files) }}>
        {files.length ? <ul className="api-files" aria-label="To import">{files.map((f, i) => <li key={i} data-bad={!!read[i].error || undefined}>{read[i].error ? <TriangleAlert size={15} aria-hidden="true" /> : <FileIcon size={15} aria-hidden="true" />}<span><span className="mono">{f.name}</span><span className="muted">{read[i].found ? sayFound(read[i].found!) : read[i].error}</span></span><IconButton small label={`Take out ${f.name}`} onClick={() => setFiles(files.filter((_, n) => n !== i))}><X size={14} /></IconButton></li>)}</ul>
          : <TextArea className="code-edit" autoFocus autosize rows={5} maxRows={14} spellCheck={false} aria-label="What to import" invalid={!!error} placeholder={'Paste here, or drop files:\na Postman collection or environment, an OpenAPI file or its address,\na .env file, or a cURL command'} value={text} onChange={e => { setText(e.target.value); setError('') }} />}
        {error ? <p className="field-error" role="alert">{error}</p> : !files.length && typed?.found && <p className="api-found" role="status"><CircleCheck size={15} aria-hidden="true" /><span>{sayFound(typed.found)}</span></p>}
        {notes.map(n => <p key={n} className="field-hint">{n}</p>)}
        <div className="api-import-row">
          <Button size="s" icon={<FileInput size={14} />} onClick={() => file.current?.click()}>{files.length ? 'Add files' : 'Choose files'}</Button>
          {(!found.length || found.some(f => f.kind !== 'environment')) && <Select size="s" label="Project" value={projectId} allowEmpty="No project" options={projectOptions(projects)} onChange={setProjectId} />}
          <input ref={file} type="file" hidden multiple aria-label="Files to import" accept=".json,.yaml,.yml,.txt,.env,.local,.example" onChange={e => { addFiles(e.target.files); e.target.value = '' }} />
        </div>
      </div>
    </WindowForm>
  )
}

/* ── As code ── */

export const openCode = (draft: RequestDraft, vars: Variable[], auth: Auth) => openWindow(<Code draft={draft} vars={vars} auth={auth} />, { icon: <CodeIcon size={16} /> })
const LANG = 'devflow_api_language'
function Code({ draft, vars, auth }: { draft: RequestDraft; vars: Variable[]; auth: Auth }) {
  const [lang, setLang] = useState<Language>(() => { const v = localStorage.getItem(LANG); return LANGUAGES.find(l => l.value === v)?.value ?? 'curl' }), [filled, setFilled] = useState(false), [html, setHtml] = useState<string | null>(null)
  const text = useMemo(() => toCode(lang, draft, filled ? vars : [], auth), [lang, filled])
  useEffect(() => { let live = true; setHtml(null); highlightCode(text, LANGUAGES.find(l => l.value === lang)!.colour).then(h => { if (live) setHtml(h) }, () => {}); return () => { live = false } }, [text])
  return <WindowPanel label="The request as code" width={680}>
    <div className="form-grid">
      <div className="api-body-kind"><Select size="s" className="api-kind" label="Language" value={lang} options={LANGUAGES.map(l => ({ value: l.value, label: l.label }))} onChange={v => { if (v) { setLang(v); localStorage.setItem(LANG, v) } }} /><Button size="s" icon={<Copy size={14} />} onClick={() => void navigator.clipboard.writeText(text).then(() => useUi.getState().toast({ text: 'Copied the code' }))}>Copy</Button></div>
      <Checkbox label="Fill in the variables" description="Passwords and tokens too" checked={filled} onChange={setFilled} />
      <pre className="api-code mono" tabIndex={0} aria-label="Code">{html ? <code className="hl" dangerouslySetInnerHTML={{ __html: html }} /> : <code>{text}</code>}</pre>
    </div>
  </WindowPanel>
}

/* ── Cookies ── */

export const openCookies = () => openWindow(<Cookies />, { id: 'api-cookies', icon: <CookieIcon size={16} /> })
function Cookies() {
  const { data } = useApiSettings(true), [v, setV] = useState({ domain: '', name: '', value: '' }), jar = (data?.cookies ?? []).filter(c => c.expires === null || c.expires > Date.now()), sites = [...new Set(jar.map(c => c.domain))].sort()
  const change = (f: (c: Cookie[]) => Cookie[]) => void changeApi(s => ({ ...s, cookies: f(s.cookies ?? []) })), same = (a: Cookie, b: Cookie) => a.name === b.name && a.domain === b.domain && a.path === b.path
  const add = (e: React.FormEvent) => { e.preventDefault(); const c: Cookie = { domain: v.domain.trim().toLowerCase().replace(/^https?:\/\/|[/:].*$/g, ''), name: v.name.trim(), value: v.value, path: '/', expires: null, secure: false, httpOnly: false, hostOnly: true }; if (!c.domain || !c.name) return; change(l => [...l.filter(x => !same(x, c)), c]); setV({ ...v, name: '', value: '' }) }
  return <WindowPanel label="Cookies" tools={jar.length > 0 && <Button size="s" variant="ghost" onClick={() => change(() => [])}>Clear</Button>}>
    <div className="stack">
      {!jar.length ? <EmptyState compact art="clear" title="No cookies">What servers set is kept here, encrypted on this computer, and sent back to them.</EmptyState>
        : sites.map(d => <section key={d} className="api-jar"><h3>{d}</h3><ul>{jar.filter(c => c.domain === d).map(c => <li key={`${c.name}${c.path}`}><span className="mono">{c.name}</span><span className="mono" title={c.value}>{c.value}</span><span className="faint">{c.path === '/' ? '' : `${c.path} · `}{c.expires ? new Date(c.expires).toLocaleDateString() : 'Session'}</span><IconButton small label={`Remove ${c.name}`} onClick={() => change(l => l.filter(x => !same(x, c)))}><X size={14} /></IconButton></li>)}</ul></section>)}
      <form className="api-cookie-add" onSubmit={add}><Input size="s" value={v.domain} aria-label="Site" placeholder="localhost" onChange={e => setV({ ...v, domain: e.target.value })} /><Input size="s" value={v.name} aria-label="Name of the cookie" placeholder="Name" onChange={e => setV({ ...v, name: e.target.value })} /><Input size="s" value={v.value} aria-label="Value of the cookie" placeholder="Value" onChange={e => setV({ ...v, value: e.target.value })} /><Button size="s" type="submit" disabled={!v.domain.trim() || !v.name.trim()}>Add</Button></form>
    </div>
  </WindowPanel>
}

/* ── Running a collection ── */

export const openRunner = (folder: Collection) => openWindow(<Runner folder={folder} />, { id: `api-run-${folder.id}`, icon: <Play size={16} /> })
interface Ran { key: number; turn: number; request: ApiRequest; outcome: Outcome }
const MAX_STEPS = 5000
function Runner({ folder }: { folder: Collection }) {
  const folders = useRecords('collection') ?? [], every = useRecords('request') ?? [], list = allIn(folder.id, folders, every).filter(r => !/^wss?:/i.test(r.url))
  const [off, setOff] = useState<ReadonlySet<string>>(new Set()), [times, setTimes] = useState(1), [wait, setWait] = useState(0), [halt, setHalt] = useState(false), [data, setData] = useState<{ name: string; rows: Record<string, string>[] } | null>(null), [error, setError] = useState('')
  const [ran, setRan] = useState<Ran[]>([]), [busy, setBusy] = useState(false), [shown, setShown] = useState<number | null>(null), [onlyBad, setOnlyBad] = useState(false), stop = useRef(false), file = useRef<HTMLInputElement>(null)
  useEffect(() => () => { stop.current = true }, [])
  const chosen = list.filter(r => !off.has(r.id)), rounds = data ? data.rows.length : times, bad = (o: Outcome) => !!o.error || o.tests.some(t => !t.ok), tests = ran.flatMap(r => r.outcome.tests), failed = tests.filter(t => !t.ok).length + ran.filter(r => r.outcome.error).length
  const start = async () => {
    stop.current = false; setRan([]); setShown(null); setBusy(true)
    let steps = 0
    try {
      for (let turn = 0; turn < rounds; turn++) for (let i = 0; i < chosen.length;) {
        if (stop.current) return
        // A script can go back to a request before it, for ever.
        if (++steps > MAX_STEPS) { setError(`Stopped after ${MAX_STEPS} requests.`); return }
        const r = chosen[i], outcome = await runRequest(draftOf(r), { name: r.title, id: r.id, folders: foldersOf(r.collectionId, folders), data: data?.rows[turn], iteration: turn, iterations: rounds })
        if (stop.current && !outcome.answer) return
        // The body of thousands of answers is too much to keep.
        const key = steps, slim = outcome.answer && { ...outcome, answer: { ...outcome.answer, base64: undefined, text: outcome.answer.text?.slice(0, 20_000) } }
        setRan(l => [...l, { key, turn, request: r, outcome: slim ?? outcome }])
        if (halt && bad(outcome)) return
        if (outcome.next === null) break
        const to = outcome.next === undefined ? -1 : chosen.findIndex(x => x.title === outcome.next || x.id === outcome.next)
        i = to >= 0 ? to : i + 1
        if (wait) await new Promise(ok => setTimeout(ok, wait))
      }
    } finally { setBusy(false) }
  }
  const save = () => download(`${folder.title.replace(/[^\w.-]+/g, '-')}-run.json`, JSON.stringify({ collection: folder.title, at: new Date().toISOString(), requests: ran.length, tests: tests.length, failed, results: ran.map(r => ({ round: r.turn + 1, request: r.request.title, method: r.request.method, url: r.outcome.wire?.url.split('?')[0] ?? r.request.url, status: r.outcome.answer?.status ?? null, ms: r.outcome.answer?.ms ?? null, error: r.outcome.error ?? null, tests: r.outcome.tests })) }, null, 2), 'application/json')
  const rows = ran.filter(r => !onlyBad || bad(r.outcome)), total = ran.reduce((n, r) => n + (r.outcome.answer?.ms ?? 0), 0)
  return <WindowPanel label={`Run ${folder.title}`} width={720} footer={list.length > 0 && <>
    <div className="api-run-go">{(busy || ran.length > 0) && <span role="status" className="muted">{busy ? `${ran.length} of ${chosen.length * rounds}` : `${plural(ran.length, 'request')} in ${total < 1000 ? `${total} ms` : `${(total / 1000).toFixed(1)} s`}`}</span>}
        {ran.length > 0 && <><Pill tone={failed ? 'red' : 'green'}>{failed ? `${failed} failed` : tests.length ? `${plural(tests.length, 'test')} passed` : 'All answered'}</Pill>{!busy && <IconButton small label="Download the results" onClick={save}><Download size={14} /></IconButton>}</>}</div>
    {busy ? <Button onClick={() => { stop.current = true }}>Stop</Button> : <Button variant="primary" icon={<Play size={14} />} disabled={!chosen.length} onClick={() => { setError(''); void start() }}>{ran.length ? 'Run again' : `Run ${plural(chosen.length, 'request')}`}</Button>}
  </>}>
    <div className="form-grid">
      {!list.length ? <EmptyState compact art="link" title="Nothing to run">There are no saved requests in {folder.title}.</EmptyState> : <>
      <ul className="api-run-list">{list.map(r => <li key={r.id}><Checkbox checked={!off.has(r.id)} disabled={busy} aria-label={`Run ${r.title}`} onChange={on => setOff(s => { const n = new Set(s); if (on) n.delete(r.id); else n.add(r.id); return n })} /><Method method={r.method} /><span>{r.title}</span></li>)}</ul>
      <Field label="Rounds" className="half api-top" hint={data ? `One for each row of ${data.name}` : undefined}><NumberField value={rounds} min={1} max={1000} disabled={!!data || busy} onChange={v => setTimes(v ?? 1)} /></Field>
      <Field label="Wait between requests" className="half api-top"><NumberField unit="ms" value={wait} min={0} max={60000} step={100} disabled={busy} onChange={v => setWait(v ?? 0)} /></Field>
      <div className="api-pairs-end">{data ? <><span className="api-pick-name">{data.name}</span><Button size="s" variant="ghost" disabled={busy} onClick={() => setData(null)}>Remove</Button></> : <Button size="s" icon={<FileInput size={14} />} disabled={busy} onClick={() => file.current?.click()}>Data from a CSV or JSON file</Button>}
        <Checkbox label="Stop when something fails" checked={halt} disabled={busy} onChange={setHalt} />
        <input ref={file} type="file" hidden aria-label="Data for the run" accept=".csv,.json" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void f.text().then(t => { try { setData({ name: f.name, rows: readRows(t) }); setError('') } catch (x) { setError((x as Error).message) } }) }} /></div>
      {error && <p className="notice red" role="alert"><span>{error}</span></p>}
      {failed > 0 && <Checkbox label="Only what failed" checked={onlyBad} onChange={setOnlyBad} />}
      {rows.length > 0 && <ul className="api-ran" aria-label="Results">{rows.map((r, i) => { const o = r.outcome, wrong = o.tests.filter(t => !t.ok).length; return <li key={r.key}>
        {rounds > 1 && rows[i - 1]?.turn !== r.turn && <h3>Round {r.turn + 1}</h3>}
        <button type="button" aria-expanded={shown === r.key} onClick={() => setShown(shown === r.key ? null : r.key)}><Method method={r.request.method} /><span className="api-row-name">{r.request.title}</span>{o.tests.length > 0 && <span className={wrong ? 'api-bad' : 'faint'}>{o.tests.length - wrong}/{o.tests.length} tests</span>}{o.answer ? <><Pill tone={toneOf(o.answer.status)}>{o.answer.status}</Pill><span className="faint">{o.answer.ms} ms</span></> : <Pill tone={o.skipped ? undefined : 'red'}>{o.skipped ? 'Skipped' : 'Failed'}</Pill>}</button>
        {shown === r.key && <Answer result={o} busy={false} />}
      </li> })}</ul>}
      </>}
    </div>
  </WindowPanel>
}
