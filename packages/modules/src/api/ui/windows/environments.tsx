import React, { useEffect, useRef, useState } from 'react'
import { Copy, Download, MoreHorizontal, Plus, SlidersHorizontal, Trash2 } from 'lucide-react'
import { changeApi, newEnvironment, type Environment } from '@devflow/core/api/client'
import { toPostmanEnvironment } from '@devflow/core/api/postman'
import { NAME, type Variable } from '@devflow/core/api/variables'
import { download } from '@devflow/kit/data/format'
import { useUi } from '@devflow/kit/data/state'
import { Button, Checkbox, Ghost, IconButton, Input, Menu, SearchField, Segmented, WindowForm, WindowPanel, openWindow } from '@devflow/ui'
import { VarRows } from '../fields'
import { useApiSettings } from '../state'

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
          : <p className="field-hint">Write <code>{'{{name}}'}</code> in a request to use one. {env ? 'Override every environment.' : v.environments.length ? 'An environment’s own win over these.' : 'For example Local or Staging.'}</p>}
      </div>
    </WindowForm>
  )
}
