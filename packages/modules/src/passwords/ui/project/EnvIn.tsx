import React, { useMemo, useState } from 'react'
import { FileInput } from 'lucide-react'
import { readDotenv, type EnvLine } from '@devflow/core/secrets/dotenv'
import { plural } from '@devflow/kit/data/format'
import { useUi } from '@devflow/kit/data/state'
import { Button, Checkbox, Dropdown, Field, FileField, WindowForm } from '@devflow/ui'
import { compare, newServices, takeLines } from '../../store/dotenv'
import { saving, usePasswords, type PasswordData } from '../data'
import { openPrivate } from '../Private'
import { SecretArea } from '../SecretField'
import { ofProject } from './data'

export const openEnvIn = (projectId: string, env: string) =>
  openPrivate(close => <EnvIn projectId={projectId} start={env} close={close} />, { id: `password-env-in:${projectId}`, icon: <FileInput size={16} /> })

const MOST_BYTES = 256 * 1024
function EnvIn({ projectId, start, close }: { projectId: string; start: string; close: () => void }) {
  const data = usePasswords(), [files, setFiles] = useState<File[]>([]), [text, setText] = useState(''), [error, setError] = useState(''), [lines, setLines] = useState<EnvLine[] | null>(null)
  const read = async (e: React.FormEvent) => {
    e.preventDefault()
    if (files[0] && files[0].size > MOST_BYTES) return setError('This file is too large to be a .env.')
    const { lines: found, broken } = readDotenv(files[0] ? await files[0].text() : text), some = found.filter(l => l.value)
    if (broken) setError(`The quote that opens ${broken} is never closed.`)
    else if (!some.length) setError('No line like NAME=value was found.')
    else setLines(some)
  }
  if (lines && data) return <Choose data={data} projectId={projectId} start={start} lines={lines} close={close} />
  return (
    <WindowForm title="Import .env" onSubmit={e => void read(e)} footer={<><Button variant="ghost" onClick={close}>Cancel</Button>
      <Button type="submit" variant="primary" disabled={!files.length && !text.trim()}>Next</Button></>}>
      {!files.length && <Field label="Paste it" error={error || undefined}><SecretArea autoFocus value={text} onChange={e => { setText(e.target.value); setError('') }} /></Field>}
      {!text.trim() && <Field label="Or a file" error={files.length && error ? error : undefined}><FileField files={files} onChange={f => { setFiles(f); setError('') }} /></Field>}
    </WindowForm>
  )
}

const SAYS = { new: '', changed: 'Replaces the value', same: 'Already here' }
function Choose({ data, projectId, start, lines, close }: { data: PasswordData; projectId: string; start: string; lines: EnvLine[]; close: () => void }) {
  const all = useMemo(() => ofProject(data, projectId), [data, projectId]), [env, setEnv] = useState(start)
  const [off, setOff] = useState<ReadonlySet<string>>(new Set()), [withServices, setWith] = useState(true), [busy, setBusy] = useState(false)
  const found = useMemo(() => compare(lines, all.keys, env), [lines, all, env]), on = found.filter(f => f.state !== 'same' && !off.has(f.name)), add = newServices(on, all.services)
  const flip = (name: string, take: boolean) => setOff(was => { const next = new Set(was); if (take) next.delete(name); else next.add(name); return next })
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    if (!await saving(async () => { await takeLines(projectId, env, on, all.services, withServices ? add : []); return true })) return setBusy(false)
    close()
    useUi.getState().toast({ text: `Imported ${plural(on.length, 'key')} into ${all.envs.find(e => e.id === env)?.name}` })
  }
  return (
    <WindowForm title="Import .env" onSubmit={e => void save(e)} footer={<><Button variant="ghost" onClick={close}>Cancel</Button>
      <Button type="submit" variant="primary" loading={busy} disabled={!on.length}>Import {on.length}</Button></>}>
      <Field label="Environment"><Dropdown label="Environment" value={env} onChange={v => v && setEnv(v)} options={all.envs.map(e => ({ value: e.id, label: e.name }))} /></Field>
      <ul className="pw-import">{found.map(f => (
        <li key={f.name}><Checkbox checked={f.state !== 'same' && !off.has(f.name)} disabled={f.state === 'same'} onChange={take => flip(f.name, take)} label={f.name} />
          <span className="faint">{SAYS[f.state]}</span></li>
      ))}</ul>
      {add.length > 0 && <Checkbox checked={withServices} onChange={setWith} label={`Add ${add.length > 1 ? 'services' : 'the service'}: ${add.map(s => s.name).join(', ')}`} />}
    </WindowForm>
  )
}
