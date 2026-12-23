import React, { useRef, useState } from 'react'
import { FileInput, History, Plus, SlidersHorizontal, Trash2, Webhook, X } from 'lucide-react'
import { changeApi, clearHistory, newEnvironment, type Environment } from '../../core/api/client'
import { fromCurl, fromOpenApi } from '../../core/api/import'
import type { RequestDraft } from '../../core/api/request'
import { NAME, type Variable } from '../../core/api/variables'
import { ago, plural } from '../../app/format'
import { actMany, useProjects } from '../../app/hooks'
import { projectOptions } from '../../app/options'
import { useUi } from '../../app/state'
import { Button, Checkbox, EmptyState, Field, Ghost, IconButton, Input, Pill, Select, TextArea, WindowForm, WindowPanel, openWindow } from '../../ui'
import { Method } from './ApiClient'
import { useApiSettings, useHistory } from './state'

/* ── Name, project and group ── */

export const openSaveRequest = (draft: RequestDraft, title: string, onSave: (d: RequestDraft) => Promise<boolean>) =>
  openWindow(close => <SaveRequest draft={draft} title={title} onSave={onSave} close={close} />, { icon: <Webhook size={16} /> })
function SaveRequest({ draft, title, onSave, close }: { draft: RequestDraft; title: string; onSave: (d: RequestDraft) => Promise<boolean>; close: () => void }) {
  const projects = useProjects() ?? [], [v, setV] = useState({ title: draft.title, projectId: draft.projectId, group: draft.group }), [busy, setBusy] = useState(false)
  const submit = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); try { if (await onSave({ ...draft, ...v })) close() } finally { setBusy(false) } }
  return (
    <WindowForm title={title} onSubmit={submit} onClose={close} footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button type="submit" variant="primary" loading={busy} disabled={!v.title.trim()}>Save</Button></>}>
      <div className="form-grid">
        <Field label="Name" required><Input autoFocus value={v.title} onChange={e => setV({ ...v, title: e.target.value })} /></Field>
        <Field label="Project" className="half"><Select label="Project" value={v.projectId} allowEmpty="None" options={projectOptions(projects)} onChange={projectId => setV({ ...v, projectId })} /></Field>
        <Field label="Group" className="half" hint="Requests with the same group are listed together."><Input value={v.group} onChange={e => setV({ ...v, group: e.target.value })} /></Field>
      </div>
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
  const [at, setAt] = useState(active ?? SHARED), [busy, setBusy] = useState(false)
  const [v, setV] = useState(() => {
    const add = (vars: Variable[]) => [...vars, ...missing.filter(m => !vars.some(x => x.name === m)).map(name => ({ name, value: '', secret: /token|secret|password|key/i.test(name) }))]
    return { shared: active ? start.shared : add(start.shared), environments: start.environments.map(e => (e.id === active ? { ...e, vars: add(e.vars) } : e)) }
  })
  const env = v.environments.find(e => e.id === at), vars = env ? env.vars : v.shared
  const setVars = (next: Variable[]) => setV(s => (env ? { ...s, environments: s.environments.map(e => (e.id === env.id ? { ...e, vars: next } : e)) } : { ...s, shared: next }))
  const edit = (i: number, p: Partial<Variable>) => setVars(vars.map((x, n) => (n === i ? { ...x, ...p } : x)))
  const add = () => { const e = newEnvironment(`Environment ${v.environments.length + 1}`); setV(s => ({ ...s, environments: [...s.environments, e] })); setAt(e.id) }
  const used = (list: Variable[]) => list.filter(x => x.name.trim() || x.value)
  const bad = [v.shared, ...v.environments.map(e => e.vars)].flatMap(list => used(list).filter((x, i, all) => !NAME.test(x.name.trim()) || all.findIndex(y => y.name.trim() === x.name.trim()) !== i))[0]
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true)
    const clean = (list: Variable[]) => used(list).map(x => ({ ...x, name: x.name.trim() }))
    try {
      await changeApi(s => ({ ...s, shared: clean(v.shared), environments: v.environments.map(x => ({ ...x, name: x.name.trim() || 'Environment', vars: clean(x.vars) })), active: v.environments.some(x => x.id === s.active) ? s.active : !start.environments.length ? v.environments[0]?.id ?? null : null }))
      close()
    } catch (err) { useUi.getState().toast({ text: (err as Error).message }) } finally { setBusy(false) }
  }
  return (
    <WindowForm size="l" title="Variables" description={<>Write <code>{'{{name}}'}</code> in a request to use one. They are encrypted on this computer and aren’t in your backup.</>} onSubmit={submit} onClose={close}
      footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button type="submit" variant="primary" loading={busy} disabled={!!bad}>Save</Button></>}>
      <div className="form-grid">
        <div className="api-envs">
          <Field label="Variables of"><Select label="Variables of" value={at} options={[{ value: SHARED, label: 'Every environment' }, ...v.environments.map(e => ({ value: e.id, label: e.name || 'Environment' }))]} onChange={x => x && setAt(x)} /></Field>
          <Button icon={<Plus size={14} />} onClick={add}>New environment</Button>
        </div>
        {env && <div className="api-envs">
          <Field label="Name"><Input value={env.name} onChange={e => setV(s => ({ ...s, environments: s.environments.map(x => (x.id === env.id ? { ...x, name: e.target.value } : x)) }))} /></Field>
          <Button icon={<Trash2 size={14} />} onClick={() => { setV(s => ({ ...s, environments: s.environments.filter(x => x.id !== env.id) })); setAt(SHARED) }}>Remove</Button>
        </div>}
        <div className="api-pairs">
          {vars.map((x, i) => <div key={i} className="api-pair api-variable">
            <Input className="mono" value={x.name} aria-label={`Name of variable ${i + 1}`} placeholder="Name" spellCheck={false} autoComplete="off" onChange={e => edit(i, { name: e.target.value })} />
            <Input className="mono" type={x.secret ? 'password' : 'text'} value={x.value} aria-label={`Value of ${x.name || `variable ${i + 1}`}`} placeholder="Value" spellCheck={false} autoComplete="off" onChange={e => edit(i, { value: e.target.value })} />
            <Checkbox checked={!!x.secret} label="Hide" onChange={secret => edit(i, { secret })} />
            <IconButton small label={`Remove ${x.name || `variable ${i + 1}`}`} onClick={() => setVars(vars.filter((_, n) => n !== i))}><X size={14} /></IconButton>
          </div>)}
          <div><Button size="s" icon={<Plus size={14} />} onClick={() => setVars([...vars, { name: '', value: '' }])}>Add variable</Button></div>
        </div>
        {bad && <p className="notice red" role="alert"><span>{!bad.name.trim() ? 'Give every variable a name.' : NAME.test(bad.name.trim()) ? `There are two variables called ${bad.name.trim()}.` : `“${bad.name}” can’t be a name. Use letters, numbers, dots, - and _.`}</span></p>}
      </div>
    </WindowForm>
  )
}

/* ── History ── */

export const openHistory = (open: (d: RequestDraft) => void) => openWindow(close => <Past open={d => { open(d); close() }} />, { id: 'api-history', icon: <History size={16} /> })
function Past({ open }: { open: (d: RequestDraft) => void }) {
  const { data, error } = useHistory(true)
  return (
    <WindowPanel label="History" header={<><span className="detail-crumb">History</span>{!!data?.length && <Button size="s" variant="ghost" onClick={() => void clearHistory()}>Clear</Button>}</>}>
      {error ? <EmptyState compact art="missing" title="The history can’t be opened" actions={<Button size="s" onClick={() => void clearHistory()}>Clear it</Button>}>{error.message}</EmptyState>
        : data && !data.length ? <EmptyState compact art="clear" title="Nothing sent yet">The last 100 requests are kept here, on this computer only.</EmptyState>
        : <Ghost on={!data}><ul className="api-past">{(data ?? []).map(s => <li key={s.id}><button type="button" onClick={() => open(s.request)}>
          <Method method={s.request.method} /><span className="mono">{s.request.url}</span>
          <Pill tone={s.status === null ? 'red' : s.status < 400 ? 'green' : 'amber'}>{s.status ?? 'Failed'}</Pill><span className="faint">{ago(s.at)}</span>
        </button></li>)}</ul></Ghost>}
    </WindowPanel>
  )
}

/* ── Import ── */

export const openImport = (projectId: string | null, open: (d: RequestDraft) => void) => openWindow(close => <Import projectId={projectId} open={open} close={close} />, { id: 'api-import', icon: <FileInput size={16} /> })
function Import({ projectId: first, open, close }: { projectId: string | null; open: (d: RequestDraft) => void; close: () => void }) {
  const projects = useProjects() ?? [], [text, setText] = useState(''), [projectId, setProjectId] = useState(first), [error, setError] = useState(''), [busy, setBusy] = useState(false), file = useRef<HTMLInputElement>(null)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const curl = fromCurl(text)
    if (curl) { open({ ...curl, projectId }); return close() }
    if (/^\s*curl\b/.test(text)) return setError('This cURL command has no address in it.')
    setBusy(true)
    try {
      const api = fromOpenApi(text)
      if (api.baseUrl) await changeApi(s => {
        const env = newEnvironment(api.name, [{ name: 'base_url', value: api.baseUrl }])
        return { ...s, environments: [...s.environments.filter(x => x.name !== api.name || x.vars.some(y => y.name !== 'base_url')), env], active: env.id }
      })
      const n = await actMany('request.create', api.requests.map((r, order) => ({ ...r, group: api.name, projectId, order })), done => `Imported ${plural(done, 'request')} from ${api.name}${api.more ? `. ${plural(api.more, 'more request')} left out` : ''}`)
      if (n) close()
    } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }
  return (
    <WindowForm size="l" title="Import" description="Paste a cURL command, or an OpenAPI file in JSON or YAML." onSubmit={submit} onClose={close}
      footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button type="submit" variant="primary" loading={busy} disabled={!text.trim()}>Import</Button></>}>
      <div className="form-grid">
        <Field label="cURL or OpenAPI" error={error || undefined}><TextArea className="code-edit" autoFocus rows={10} spellCheck={false} value={text} onChange={e => { setText(e.target.value); setError('') }} /></Field>
        <Field label="Project" className="half"><Select label="Project" value={projectId} allowEmpty="None" options={projectOptions(projects)} onChange={setProjectId} /></Field>
        <div className="half api-file"><Button icon={<FileInput size={14} />} onClick={() => file.current?.click()}>Choose a file</Button>
          <input ref={file} type="file" hidden accept=".json,.yaml,.yml,.txt" onChange={e => { const f = e.target.files?.[0]; if (f) void f.text().then(t => { setText(t); setError('') }); e.target.value = '' }} /></div>
      </div>
    </WindowForm>
  )
}
