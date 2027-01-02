import React, { useEffect, useMemo, useState } from 'react'
import { Copy, Download, FileOutput } from 'lucide-react'
import { local, type EnvWritten } from '@devflow/core/local/client'
import { writeDotenv } from '@devflow/core/secrets/dotenv'
import { isProduction, type Env } from '@devflow/core/model/environments'
import { useFolder } from '@devflow/kit/computer/folder'
import { download, plural } from '@devflow/kit/data/format'
import { useUi } from '@devflow/kit/data/state'
import { Button, Dropdown, Field, WindowForm } from '@devflow/ui'
import { copySecret } from '../copy'
import { usePasswords, type PasswordData } from '../data'
import { said } from '../Locked'
import { askMaster } from '../MasterForms'
import { openPrivate } from '../Private'
import { ofProject } from './data'

/** Out of here it is plain text, so the master password is asked first. */
export const openEnvOut = (projectId: string, env: string) => askMaster('Export .env', () =>
  openPrivate(close => <EnvOut projectId={projectId} start={env} close={close} />, { id: `password-env-out:${projectId}`, icon: <FileOutput size={16} /> }))

function EnvOut({ projectId, start, close }: { projectId: string; start: string; close: () => void }) {
  const data = usePasswords(), folder = useFolder(projectId)
  return data && folder !== undefined ? <Form data={data} folder={folder} projectId={projectId} start={start} close={close} /> : null
}

const filesFor = (env: Env) => [...new Set(['.env', '.env.local', `.env.${env.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'other'}`])]
function Form({ data, folder, projectId, start, close }: { data: PasswordData; folder: string | null; projectId: string; start: string; close: () => void }) {
  const all = useMemo(() => ofProject(data, projectId), [data, projectId]), [picked, setEnv] = useState(start), env = all.envs.find(e => e.id === picked) ?? all.envs[0]
  const { set, text, left } = useMemo(() => writeDotenv(all.keys.map(k => ({ name: k.entry.title, value: k.entry.envs[env.id]?.value ?? '' })).filter(l => l.value)), [all, env.id])
  const [dir, setDir] = useState(''), [file, setFile] = useState('.env'), at = filesFor(env).includes(file) ? file : '.env', [dirs, setDirs] = useState<string[]>([''])
  const [will, setWill] = useState<EnvWritten | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false), some = Object.keys(set).length > 0
  useEffect(() => {
    if (folder) void local.env(folder).then(r => setDirs([...new Set(['', ...r.places.map(p => p.dir)])]), () => { /* its own folder can still be written to, and says why if not */ })
  }, [folder])
  // What it would do is looked up before anything is written.
  useEffect(() => {
    setWill(null); setError('')
    if (!folder || !some) return
    let here = true
    local.envWrite(folder, { dir, file: at, set, look: true }).then(w => { if (here) setWill(w) }, e => { if (here) setError(said(e)) })
    return () => { here = false }
  }, [folder, dir, at, set, some])
  const nothing = !!will && !will.added.length && !will.changed.length
  const write = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!folder || !will || nothing) return
    setBusy(true)
    try {
      await local.envWrite(folder, { dir, file: at, set })
      close()
      useUi.getState().toast({ text: `${env.name} is in ${dir ? `${dir}/` : ''}${at}` })
    } catch (e) { setError(said(e)); setBusy(false) }
  }
  return (
    <WindowForm title="Export .env" onSubmit={e => void write(e)} footer={<>
      <Button variant="ghost" icon={<Copy size={14} />} disabled={!some} onClick={() => void copySecret(`${env.name} .env`, text)}>Copy</Button>
      <Button variant="ghost" icon={<Download size={14} />} disabled={!some} onClick={() => download(`${env.name.toLowerCase()}.env`, text, 'text/plain')}>Download</Button>
      {folder && <Button type="submit" variant={isProduction(env) ? 'danger' : 'primary'} solid={isProduction(env)} loading={busy} disabled={!will || nothing}>Write to the folder</Button>}</>}>
      <Field label="Environment"><Dropdown label="Environment" value={env.id} onChange={v => v && setEnv(v)} options={all.envs.map(e => ({ value: e.id, label: e.name }))} /></Field>
      {folder && <div className="pw-two">
        {dirs.length > 1 && <Field label="Folder"><Dropdown label="Folder" value={dir || '.'} onChange={v => setDir(!v || v === '.' ? '' : v)}
          options={dirs.map(d => ({ value: d || '.', label: d || 'The project’s own' }))} /></Field>}
        <Field label="File"><Dropdown label="File" value={at} onChange={v => v && setFile(v)} options={filesFor(env).map(f => ({ value: f, label: f }))} /></Field></div>}
      {!some && <p className="faint">No key has a value in {env.name}.</p>}
      {error && <div className="notice red" role="alert"><div>{error}</div></div>}
      {will && <dl className="pw-will">
        <Names label="Adds" names={will.added} /><Names label="Replaces" names={will.changed} />
        {nothing && <div><dt>Nothing to change</dt></div>}
        {will.kept > 0 && <div><dt>Keeps</dt><dd>{plural(will.kept, 'other')}</dd></div>}</dl>}
      {left.length > 0 && <div className="notice amber"><div>Can’t be in a .env: {left.join(', ')}</div></div>}
    </WindowForm>
  )
}
const Names = ({ label, names }: { label: string; names: string[] }) => (names.length > 0 ? <div><dt>{label}</dt><dd className="pw-mono">{names.join(', ')}</dd></div> : null)
