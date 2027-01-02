import React, { useId, useState } from 'react'
import { CheckCircle2, Database, FolderOpen, PlugZap, TriangleAlert } from 'lucide-react'
import { ENGINES, db, enginesOf, fromFound, holdsDatabases, saveServer, unchosen, type DbEngine, type DbServer, type FoundServer, type ServiceKind } from '@devflow/core/databases/client'
import { db as records } from '@devflow/core/database/db'
import { parseUrl } from '@devflow/core/databases/url'
import { navigate } from '@devflow/kit/routing/router'
import { useUi } from '@devflow/kit/data/state'
import { Button, Checkbox, Field, Fold, FoldToggle, Input, PasswordField, Select, WindowForm, windowKind } from '@devflow/ui'
import { refreshDb, serverPath } from '@devflow/kit/computer/shared'
import { openPickServers } from './links'

type Draft = Omit<DbServer, 'id' | 'createdAt'> & { id?: string }

const blank = (engine: DbEngine = 'postgres'): Draft => ({ name: '', engine, host: engine === 'sqlite' ? '' : '127.0.0.1', port: ENGINES[engine].port, user: ENGINES[engine].user, password: '', database: engine === 's3' ? 'us-east-1' : '', source: 'manual', container: null })

type Start = { kind?: ServiceKind; engine?: DbEngine; server?: DbServer; found?: FoundServer; open?: boolean; /** A new one goes in this project. */ project?: string }
const serverWindow = windowKind('db-server', (start: Start) => ({
  content: close => <ServerForm start={start} onClose={close} />,
  icon: <Database size={16} />,
  ...(start.server ? { id: `db-server:${start.server.id}` } : {}),
}))
/** Add a server (blank, or one found on this computer) or change one, in a window. `open` goes to it once saved. */
export const openServerForm = (start: Start = {}) => serverWindow(start)

function ServerForm({ start, onClose }: { start: Start; onClose: () => void }) {
  const [v, setV] = useState<Draft>(() => start.server ?? (start.found ? fromFound(start.found) : blank(start.engine ?? enginesOf(start.kind ?? 'databases')[0])))
  const [pasted, setPasted] = useState('')
  /** The URL is only called wrong once the person has left the field. */
  const [left, setLeft] = useState(false)
  const [test, setTest] = useState<{ ok: boolean; text: string } | 'testing' | null>(null)
  const [busy, setBusy] = useState(false)
  const [choosing, setChoosing] = useState(false)
  /** The rest, folded away for a new one: its summary says what is set. */
  const [more, setMore] = useState(!!start.server), moreId = useId()
  const set = (p: Partial<Draft>) => { setV(x => ({ ...x, ...p })); setTest(null) }
  const pick = (engine: DbEngine) => {
    if (v.engine !== engine) set({ ...blank(engine), name: v.name })
  }
  const sqlite = v.engine === 'sqlite', storage = v.engine === 's3', cache = v.engine === 'redis'
  // Added from a project: it uses the one database named here. Without a name it is chosen next.
  const named = start.project && holdsDatabases(v.engine) && v.engine !== 'mongodb' ? v.database.trim() : '' // MongoDB's is where the user is kept
  const choices = enginesOf(ENGINES[v.engine].kind)
  const paste = (text: string) => {
    setPasted(text)
    setLeft(false)
    const read = parseUrl(text)
    if (read && choices.includes(read.engine)) { const { user, password, ...rest } = read; set({ ...rest, bucket: read.bucket ?? v.bucket, srv: !!read.srv, ...(user || password ? { user, password } : {}) }) }
  }
  const known = choices.includes(parseUrl(pasted)?.engine as DbEngine)
  const wrong = left && !!pasted.trim() && !known
  const valid = !choosing && (sqlite ? !!v.host.trim() : !!v.port)
  const filename = v.host.split(/[\\/]/).pop()
  const chooseFile = async () => {
    setChoosing(true)
    try {
      const path = await db.pickSqliteFile()
      if (path) set({ host: path, name: v.name === filename ? '' : v.name })
    } catch (e) {
      const message = (e as Error).message
      setTest({ ok: false, text: message.includes('Unknown database request') ? 'Update the DevFlow helper to pick a file.' : message })
    } finally { setChoosing(false) }
  }
  const name = v.name.trim() || (sqlite ? v.host.trim().split(/[\\/]/).pop() || 'SQLite' : `${ENGINES[v.engine].label} on ${v.host}:${v.port}`)

  const run = async () => {
    setTest('testing')
    try { setTest({ ok: true, text: `Connected to ${ENGINES[v.engine].label} ${(await db.test({ ...v, host: v.host.trim() || '127.0.0.1', user: v.user.trim(), database: v.database.trim() })).version}` }) } catch (e) {
      const text = (e as Error).message
      setTest({ ok: false, text })
      // The way out is in there.
      if (/ssl|tls|encrypt|insecure|secure connection/i.test(text)) setMore(true)
    }
  }
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!valid || busy) return
    setBusy(true)
    // Pointed somewhere else, it is no longer the container it was found as.
    const was = start.server ?? start.found, moved = was && (was.host !== v.host.trim() || was.port !== v.port)
    const place = start.project ? { projects: [start.project], ...(named ? { only: { [start.project]: [named] } } : {}) } : {}
    let saved: DbServer
    try { saved = await saveServer({ ...v, ...(moved ? { source: 'manual', container: null } : {}), auto: false, ...place, name, host: v.host.trim() || '127.0.0.1', user: v.user.trim(), database: v.database.trim() }) } catch (e) { setTest({ ok: false, text: (e as Error).message }); setBusy(false); return }
    setBusy(false)
    refreshDb()
    useUi.getState().toast({ text: start.server ? `Saved “${saved.name}”` : `Added “${saved.name}”` })
    onClose()
    const project = start.project && unchosen(saved, start.project) && await records.projects.get(start.project)
    if (project) openPickServers(project, saved.id)
    if (start.open) navigate(serverPath(saved))
  }

  return (
    <WindowForm name={name} title={start.server ? 'Edit connection' : sqlite ? 'Open SQLite file' : storage ? 'Add object storage' : cache ? 'Add a cache' : 'Add a database'} onSubmit={save}
      description={start.server ? undefined : 'Kept on this computer only, password encrypted.'}
      footer={<>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button icon={<PlugZap size={14} />} loading={test === 'testing'} onClick={run} disabled={!valid}>Test</Button>
        <Button type="submit" variant="primary" loading={busy} disabled={!valid}>{start.server ? 'Save' : sqlite ? 'Open file' : 'Connect'}</Button>
      </>}>
      <div className="db-form">
        {!sqlite && !start.server && !start.found && <>
          <Field label={storage ? 'Paste an endpoint' : 'Paste a connection URL'} error={wrong ? `That isn’t ${storage ? 'an endpoint URL' : cache ? 'a Redis URL' : 'a database URL'} DevFlow knows.` : undefined}>
            <Input autoFocus data-secret value={pasted} spellCheck={false} placeholder={storage ? 'https://s3.example.com' : cache ? 'redis://:password@host:6379' : 'postgresql://user:password@host:5432/app'} onChange={e => paste(e.target.value)} onBlur={() => setLeft(true)} />
          </Field>
          <p className="db-form-or" aria-hidden="true">{known ? 'Filled in from the URL' : 'or fill it in'}</p>
        </>}
        {/* What it is, where it is, who signs in: a row each. */}
        <div className="form-grid">
          {choices.length > 1 && <Field label="Database engine" className={sqlite ? undefined : 'half'}>
            <Select label="Database engine" value={v.engine} disabled={choosing} searchable={false} onChange={e => e && pick(e as DbEngine)}
              options={choices.map(e => ({ value: e, label: ENGINES[e].label }))} />
          </Field>}
          {holdsDatabases(v.engine) && <Field label={v.engine === 'mongodb' ? 'Sign-in database' : 'Database'} className="half" optional
            hint={!start.project || v.engine === 'mongodb' ? undefined : named ? 'The one this project uses.' : 'Left empty, you choose it next.'}>
            <Input value={v.database} spellCheck={false} placeholder={v.engine === 'postgres' ? v.user || 'postgres' : v.engine === 'mongodb' ? 'admin' : ''} onChange={e => set({ database: e.target.value })} />
          </Field>}
          {sqlite ? <div className="db-file-picker">
            <Button type="button" icon={<FolderOpen size={15} />} loading={choosing} disabled={busy || test === 'testing'} onClick={chooseFile}>
              {v.host ? 'Change file' : 'Select file'}
            </Button>
            <span className="muted" aria-live="polite" title={v.host}>{filename || 'No file selected'}</span>
          </div> : <>
            <div className="db-form-address">
              <Field label={storage ? 'Endpoint host' : 'Host'}><Input value={v.host} spellCheck={false} onChange={e => set({ host: e.target.value })} /></Field>
              <Field label="Port" error={v.port ? undefined : 'Required.'}><Input value={v.port || ''} inputMode="numeric" autoComplete="off" onChange={e => set({ port: Math.min(65535, Number(e.target.value.replace(/\D/g, ''))) })} /></Field>
            </div>
            <Field label={storage ? 'Access key' : 'User'} className="half" optional={cache || v.engine === 'mongodb'}><Input value={v.user} spellCheck={false} autoComplete="off" onChange={e => set({ user: e.target.value })} /></Field>
            <Field label={storage ? 'Secret key' : 'Password'} className="half" optional={!storage}><PasswordField value={v.password} autoComplete="new-password" onChange={e => set({ password: e.target.value })} /></Field>
            {storage && <Field label="Region" className="half"><Input value={v.database} spellCheck={false} onChange={e => set({ database: e.target.value })} /></Field>}
            {storage && <Field label="Only this bucket" optional className="half" hint="If your key can’t list buckets."><Input value={v.bucket ?? ''} spellCheck={false} onChange={e => set({ bucket: e.target.value.trim() })} /></Field>}
          </>}
        </div>
        <div className="db-form-more">
          <FoldToggle across open={more} onToggle={() => setMore(!more)} label="Options" controls={moreId}>
            <strong>Options</strong><span>{[v.name.trim(), !sqlite && (v.tls ? 'Encrypted' : 'Not encrypted'), v.readOnly ? 'Read-only' : 'Can make changes'].filter(Boolean).join(' · ')}</span>
          </FoldToggle>
          <Fold open={more} id={moreId}><div className="form-grid">
            <Field label="Name" optional className={sqlite ? undefined : 'half'}><Input value={v.name} placeholder={name} onChange={e => set({ name: e.target.value })} /></Field>
            {!sqlite && <Field label="Encryption" className="half" hint={v.tls === 'require' ? 'Doesn’t verify the server.' : undefined}>
              <Select label="Encryption" searchable={false} value={v.tls || 'off'} onChange={t => set({ tls: t === 'off' ? '' : (t as 'require' | 'verify') })}
                options={[{ value: 'off', label: 'None' }, ...(storage ? [] : [{ value: 'require', label: 'TLS' }]), { value: 'verify', label: storage ? 'HTTPS' : 'TLS, certificate checked' }]} />
            </Field>}
            {v.engine === 'mongodb' && <Checkbox checked={!!v.srv} onChange={srv => set({ srv, tls: srv ? 'verify' : v.tls })} label="SRV address" description="For mongodb+srv:// addresses." />}
            <Checkbox checked={!!v.readOnly} onChange={readOnly => set({ readOnly })} label="Read-only" description="Refuses every change. Good for production." />
          </div></Fold>
        </div>
        {test && test !== 'testing' && (
          <p className={`notice ${test.ok ? 'green' : 'red'}`} role="status">{test.ok ? <CheckCircle2 size={15} /> : <TriangleAlert size={15} />}<span>{test.text}</span></p>
        )}
      </div>
    </WindowForm>
  )
}
