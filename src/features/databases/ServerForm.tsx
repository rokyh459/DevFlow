import React, { useState } from 'react'
import { CheckCircle2, Database, PlugZap, TriangleAlert } from 'lucide-react'
import { ENGINES, db, saveServer, type DbEngine, type DbServer, type FoundServer } from '../../core/databases/client'
import { navigate } from '../../app/router'
import { useUi } from '../../app/state'
import { Button, Field, Input, NumberField, PasswordField, Segmented, WindowForm, windowKind } from '../../ui'
import { refreshDb } from './shared'

type Draft = Omit<DbServer, 'id' | 'createdAt'> & { id?: string }

const fromFound = (f: FoundServer): Draft => ({
  name: f.label, engine: f.engine, host: f.host, port: f.port ?? ENGINES[f.engine].port, user: f.user ?? ENGINES[f.engine].user,
  password: f.password ?? '', database: f.database ?? '', source: f.source, container: f.container ?? null,
})
/** Saves a found server as it was found, without asking. */
export const saveFound = (f: FoundServer) => saveServer(fromFound(f))
const blank = (): Draft => ({ name: '', engine: 'mysql', host: '127.0.0.1', port: 3306, user: 'root', password: '', database: '', source: 'manual', container: null })

const serverWindow = windowKind('db-server', (start: { server?: DbServer; found?: FoundServer; open?: boolean }) => ({
  content: close => <ServerForm start={start} onClose={close} />,
  icon: <Database size={16} />,
  ...(start.server ? { id: `db-server:${start.server.id}` } : {}),
}))
/** Add a server (blank, or one found on this computer) or change one, in a window. `open` goes to it once saved. */
export const openServerForm = (start: { server?: DbServer; found?: FoundServer; open?: boolean } = {}) => serverWindow(start)

function ServerForm({ start, onClose }: { start: { server?: DbServer; found?: FoundServer; open?: boolean }; onClose: () => void }) {
  const [v, setV] = useState<Draft>(() => start.server ?? (start.found ? fromFound(start.found) : blank()))
  const [test, setTest] = useState<{ ok: boolean; text: string } | 'testing' | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (p: Partial<Draft>) => { setV(x => ({ ...x, ...p })); setTest(null) }
  const pick = (engine: DbEngine) => set({
    engine,
    // A port or user that was the old engine's default follows the new one.
    ...(v.port === ENGINES[v.engine].port ? { port: ENGINES[engine].port } : {}),
    ...(v.user === ENGINES[v.engine].user ? { user: ENGINES[engine].user } : {}),
  })
  const name = v.name.trim() || `${ENGINES[v.engine].label} on ${v.host}:${v.port}`

  const run = async () => {
    setTest('testing')
    try { setTest({ ok: true, text: `Connected to ${ENGINES[v.engine].label} ${(await db.test(v)).version}` }) } catch (e) { setTest({ ok: false, text: (e as Error).message }) }
  }
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    const saved = await saveServer({ ...v, name, host: v.host.trim() || '127.0.0.1', user: v.user.trim(), database: v.database.trim() })
    setBusy(false)
    refreshDb()
    useUi.getState().toast({ text: start.server ? `Saved “${saved.name}”` : `Added “${saved.name}”` })
    onClose()
    if (start.open) navigate(`databases/${saved.id}`)
  }

  return (
    <WindowForm name={name} title={start.server ? 'Edit server' : 'Add a database server'} onSubmit={save}
      description={start.server ? undefined : 'Kept on this computer only: never in your backup.'}
      footer={<>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button icon={<PlugZap size={14} />} loading={test === 'testing'} onClick={run} disabled={!v.port}>Test</Button>
        <Button type="submit" variant="primary" loading={busy} disabled={!v.port}>{start.server ? 'Save' : 'Add server'}</Button>
      </>}>
      <div className="form-grid">
        <Field label="Kind of server">
          <Segmented label="Kind of server" value={v.engine} onChange={pick}
            options={(Object.keys(ENGINES) as DbEngine[]).map(e => ({ value: e, label: ENGINES[e].label }))} />
        </Field>
        <Field label="Name" optional><Input autoFocus value={v.name} placeholder={name} onChange={e => set({ name: e.target.value })} /></Field>
        <Field label="Host" className="half"><Input value={v.host} spellCheck={false} onChange={e => set({ host: e.target.value })} /></Field>
        <Field label="Port" className="half" required><NumberField value={v.port || null} min={1} max={65535} onChange={port => set({ port: port ?? 0 })} /></Field>
        <Field label="User" className="half"><Input value={v.user} spellCheck={false} autoComplete="off" onChange={e => set({ user: e.target.value })} /></Field>
        <Field label="Password" className="half" optional><PasswordField value={v.password} autoComplete="new-password" onChange={e => set({ password: e.target.value })} /></Field>
        <Field label={v.engine === 'postgres' ? 'Database to connect to' : 'Default database'} optional
          hint={v.engine === 'postgres' ? `Empty connects to “${v.user || 'postgres'}”, then you can open any other.` : 'You can open every database the user may see.'}>
          <Input value={v.database} spellCheck={false} placeholder={v.engine === 'postgres' ? v.user || 'postgres' : ''} onChange={e => set({ database: e.target.value })} />
        </Field>
        {test && test !== 'testing' && (
          <p className={`notice ${test.ok ? 'green' : 'red'}`} role="status">{test.ok ? <CheckCircle2 size={15} /> : <TriangleAlert size={15} />}<span>{test.text}</span></p>
        )}
      </div>
    </WindowForm>
  )
}
