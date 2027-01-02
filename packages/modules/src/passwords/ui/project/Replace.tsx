import React, { useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { plusDays } from '@devflow/core/routine/day'
import { todayUtc } from '@devflow/core/secrets/dates'
import { isProduction, type Env } from '@devflow/core/model/environments'
import { Button, Dropdown, Field, WindowForm } from '@devflow/ui'
import { saveEntry } from '../../store/entries'
import { saving, usePasswords } from '../data'
import { openPrivate } from '../Private'
import { SecretInput } from '../SecretField'
import { ofProject } from './data'

export const openReplace = (id: string, env?: string) => openPrivate(close => <Replace id={id} start={env} close={close} />, { id: `password-replace:${id}`, icon: <RefreshCw size={16} /> })

const KEEP = [{ value: '0', label: 'It stopped already' }, { value: '1', label: '1 day' }, { value: '7', label: '7 days' }, { value: '30', label: '30 days' }]
function Replace({ id, start, close }: { id: string; start?: string; close: () => void }) {
  const data = usePasswords(), item = data?.byId.get(id), envs: readonly Env[] = data && item?.projectId ? ofProject(data, item.projectId).envs : []
  const [picked, setPicked] = useState(start), [value, setValue] = useState(''), [keep, setKeep] = useState('0'), [busy, setBusy] = useState(false)
  const env = envs.find(e => e.id === picked) ?? envs[0], old = env && item?.entry.envs[env.id]?.value
  if (!item || !env) return null
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    const today = todayUtc(), days = Number(keep)
    const saved = await saving(() => saveEntry(id, item.projectId, now => {
      const was = now!.envs[env.id]?.value ?? ''
      return { ...now!, fields: was ? { ...now!.fields, rotated: today } : now!.fields,
        envs: { ...now!.envs, [env.id]: { value, before: days && was !== value ? was : '', until: days && was && was !== value ? plusDays(today, days) : null } } }
    }))
    setBusy(false)
    if (saved) close()
  }
  return (
    <WindowForm title={`${old ? 'Replace' : 'Set'} ${item.entry.title}`} onSubmit={e => void save(e)} footer={<><Button variant="ghost" onClick={close}>Cancel</Button>
      <Button type="submit" variant={isProduction(env) ? 'danger' : 'primary'} solid={isProduction(env)} loading={busy} disabled={!value || value === old}>{old ? 'Replace' : 'Save'}</Button></>}>
      {old && item.entry.fields.rotateHow && <p className="pw-notes">{item.entry.fields.rotateHow}</p>}
      <Field label="Environment"><Dropdown label="Environment" value={env.id} onChange={v => v && setPicked(v)} options={envs.map(e => ({ value: e.id, label: e.name }))} /></Field>
      <Field label={old ? 'New value' : 'Value'}><SecretInput autoFocus value={value} onChange={e => setValue(e.target.value)} /></Field>
      {old && <Field label="The old one still works for"><Dropdown label="The old one still works for" value={keep} onChange={v => v && setKeep(v)} options={KEEP} /></Field>}
    </WindowForm>
  )
}
