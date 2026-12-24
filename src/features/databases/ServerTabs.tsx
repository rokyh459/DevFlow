import React, { useEffect, useMemo, useState } from 'react'
import { Ban, FileCode2, KeyRound, MoreHorizontal, OctagonX, ShieldPlus, Trash2, TriangleAlert, UserPlus, Download } from 'lucide-react'
import { downloadFiles } from '../../app/downloads'
import { db, type DbObject, type DbServer, type DbStatus, type DbUser } from '../../core/databases/client'
import { confirmAction, openForm } from '../../app/FormDialog'
import { useUi } from '../../app/state'
import { fileSize, plural } from '../../app/format'
import { Button, DataTable, EmptyState, Ghost, IconButton, Menu, Pill, SearchField, type TableColumn, useTicks } from '../../ui'
import { alter, change, useLoad } from './shared'

const Trouble = ({ text }: { text: string }) => <p className="notice red" role="alert"><TriangleAlert size={15} /><span>{text}</span></p>
export const lasted = (s: number | null) => (s === null ? '—' : s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${s % 60}s` : s < 86_400 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` : `${Math.floor(s / 86_400)}d ${Math.floor((s % 86_400) / 3600)}h`)

export function Facts({ items, waiting = false }: { items: [string, React.ReactNode, React.ReactNode?][]; waiting?: boolean }) {
  return <dl className="db-facts">{items.map(([label, value, more]) => <div key={label}><dt className="label">{label}</dt><dd><Ghost quiet on={waiting}><span>{waiting ? '12,345' : value}{more && <small>{more}</small>}</span></Ghost></dd></div>)}</dl>
}

const STATUS: DbStatus = {
  version: '', uptime: 1, connections: 1, maxConnections: 1, size: 1, cacheHits: 1,
  running: Array.from({ length: 3 }, (_, i) => ({ id: 100 + i, user: 'postgres', database: 'database', state: 'idle', seconds: 1, query: 'SELECT something FROM a_table'.slice(i * 4), wait: '' })),
  settings: Array.from({ length: 10 }, (_, i) => ({ name: 'a_setting_name'.slice(i % 5) + i, value: 'value', about: 'What this setting does to the server'.slice((i % 4) * 5) })),
}

/** What the server is doing now, read again every 5 seconds while it is on screen, and how it is set up. */
export function ActivityView({ server }: { server: DbServer }) {
  const s = useLoad(`status:${server.id}`, () => db.status(server))
  const [find, setFind] = useState('')
  useEffect(() => { const timer = setInterval(() => { if (document.visibilityState === 'visible') s.reload() }, 5000); return () => clearInterval(timer) }, [s.reload])
  const stop = (id: number, hard: boolean) => change(() => db.kill(server, id, hard), hard ? 'Closed the connection' : 'Asked it to stop')
  if (s.error) return <Trouble text={s.error.message} />
  const d = s.data ?? STATUS
  const words = find.trim().toLowerCase()
  const settings = d.settings.filter(x => !words || x.name.toLowerCase().includes(words) || x.about.toLowerCase().includes(words)) ?? []
  return (
    <div className="db-structure">
      <Facts waiting={!s.data} items={[['Running for', lasted(d.uptime ?? null)], ['Connections', d.connections ?? '—', d.maxConnections && `of ${d.maxConnections}`], ['Size', d.size ? fileSize(d.size) : '—'], ['Read from memory', d.cacheHits === null ? '—' : `${d.cacheHits}%`, 'over 95% is good']]} />
      <section aria-labelledby="db-running">
        <header><h3 id="db-running" className="label">Connections now</h3></header>
        <Ghost quiet on={!s.data}>{!d.running.length ? <p className="db-none">Nobody else is connected.</p> : (
          <div className="db-grid-wrap"><table className="db-table">
            <thead><tr><th className="end">ID</th><th>User</th><th>Database</th><th>State</th><th className="end">For</th><th>Statement</th>{!server.readOnly && <th><span className="sr-only">Actions</span></th>}</tr></thead>
            <tbody>{d.running.map(r => (
              <tr key={r.id}><td className="num">{r.id}</td><td>{r.user}</td><td>{r.database ?? <span className="faint">—</span>}</td><td>{/^(active|query|execute)$/i.test(r.state) ? <Pill tone="green">{r.state}</Pill> : <span className="muted">{r.state || '—'}</span>}</td><td className="num">{lasted(r.seconds)}</td>
                <td className="mono"><span className="fade-end">{r.query || <span className="faint">—</span>}</span></td>
                {!server.readOnly && <td className="db-struct-do"><IconButton small label={`Stop the statement of ${r.id}`} onClick={() => stop(r.id, false)}><Ban size={13} /></IconButton>
                  <IconButton small label={`Close connection ${r.id}`} onClick={() => confirmAction(`Close connection ${r.id}?`, 'What it is doing is undone, and its app has to connect again.', 'Close connection', () => stop(r.id, true))}><OctagonX size={13} /></IconButton></td>}</tr>
            ))}</tbody>
          </table></div>
        )}</Ghost>
      </section>
      <section aria-labelledby="db-settings">
        <header><h3 id="db-settings" className="label">Settings</h3><SearchField size="s" value={find} onChange={setFind} placeholder="Find a setting…" aria-label="Find a setting" /></header>
        <Ghost quiet on={!s.data}><div className="db-grid-wrap db-settings"><table className="db-table"><thead><tr><th>Name</th><th>Value</th><th>What it does</th></tr></thead>
          <tbody>{settings.map(x => <tr key={x.name}><td className="mono">{x.name}</td><td className="mono"><span className="fade-end">{x.value || <span className="faint">empty</span>}</span></td><td className="muted"><span className="fade-end">{x.about}</span></td></tr>)}</tbody></table></div></Ghost>
      </section>
    </div>
  )
}

/** Who may sign in to the server, and what they may do. */
export function UsersView({ server }: { server: DbServer }) {
  const users = useLoad(`users:${server.id}`, () => db.users(server))
  const databases = useLoad(`dbs:${server.id}`, () => db.databases(server))
  const mysql = server.engine !== 'postgres'
  const add = () => openForm({
    title: 'New user', icon: <UserPlus size={16} />, submitLabel: 'Create user',
    fields: [{ key: 'name', label: 'Name', required: true, placeholder: 'app' }, { key: 'password', label: 'Password', type: 'password', required: true }, ...(mysql ? [{ key: 'host', label: 'May connect from', initial: '%', hint: '% is anywhere' }] : [])],
    onSubmit: v => alter(server, null, { action: 'createUser', ...v }, `Created ${v.name}`),
  })
  const pick = (u: DbUser, what: string) => {
    const who = { name: u.name, host: u.host ?? undefined }
    if (what === 'password') openForm({ title: `New password for ${u.name}`, icon: <KeyRound size={16} />, submitLabel: 'Set password', description: 'Apps that use the old one can’t connect any more.', fields: [{ key: 'password', label: 'Password', type: 'password', required: true }], onSubmit: ({ password }) => alter(server, null, { action: 'setPassword', ...who, password }, `Set a new password for ${u.name}`) })
    if (what === 'grant') openForm({
      title: `Give ${u.name} access`, icon: <ShieldPlus size={16} />, submitLabel: 'Give access',
      fields: [{ key: 'database', label: 'Database', type: 'select', required: true, options: (databases.data ?? []).filter(d => !d.system).map(d => d.name) }, { key: 'level', label: 'May', type: 'select', required: true, options: [{ value: 'read', label: 'Read' }, { value: 'write', label: 'Read and change rows' }, { value: 'all', label: 'Everything' }] }],
      onSubmit: ({ database, level }) => alter(server, database, { action: 'grant', ...who, database, level }, `${u.name} can use ${database}`),
    })
    if (what === 'drop') confirmAction(`Drop “${u.name}”?`, 'Apps that sign in with it can’t connect any more.', 'Drop user', async () => { const problem = await alter(server, null, { action: 'dropUser', ...who }, `Dropped ${u.name}`); if (problem) useUi.getState().toast({ text: problem, tone: 'error' }) })
  }
  const columns = useMemo<TableColumn<DbUser>[]>(() => [
    { id: 'name', header: 'User', hideable: false, card: 'title', sortValue: u => u.name, cell: u => <strong>{u.name || <span className="faint">Anyone</span>}</strong> },
    ...(mysql ? [{ id: 'host', header: 'From', width: '9rem', card: 'meta' as const, sortValue: (u: DbUser) => u.host, cell: (u: DbUser) => <span className="muted">{u.host === '%' ? 'Anywhere' : u.host}</span> }] : []),
    { id: 'can', header: 'May', card: 'plain', sortValue: u => u.can.length, cell: u => <span className="db-pills">{u.can.length ? u.can.map(c => <Pill key={c} tone={c === 'Superuser' ? 'amber' : undefined} outline={c !== 'Superuser'}>{c}</Pill>) : <span className="faint">Only what it was given</span>}</span> },
  ], [mysql])
  return <DataTable label="Users" noun={['user', 'users']} data={users.data ?? []} loading={users.loading && !users.data} error={users.error?.message} columns={columns} getRowId={u => `${u.name}@${u.host}`} searchable searchPlaceholder="Find a user…" persistKey="db-users" cards={false}
    actions={!server.readOnly && <Button size="s" icon={<UserPlus size={13} />} onClick={add}>New user</Button>}
    rowActions={server.readOnly ? undefined : u => <Menu label={`Actions for ${u.name}`} placement="bottom-end" onPick={(v: string) => pick(u, v)}
      items={[{ value: 'grant', label: 'Give access to a database…', icon: <ShieldPlus size={14} /> }, { value: 'password', label: 'Set password…', icon: <KeyRound size={14} /> }, 'divider', { value: 'drop', label: 'Drop user…', icon: <Trash2 size={14} />, danger: true, disabled: u.name === server.user }]}
      trigger={p => <IconButton small label={`Actions for ${u.name}`} {...p}><MoreHorizontal size={15} /></IconButton>} />} />
}

const idOf = (o: DbObject) => `${o.kind}.${o.schema}.${o.name}.${o.about}`
const KINDS: [DbObject['kind'], string][] = [['function', 'Functions'], ['trigger', 'Triggers'], ['type', 'Enums'], ['sequence', 'Sequences'], ['event', 'Events'], ['extension', 'Extensions']]
const OBJECTS: DbObject[] = Array.from({ length: 5 }, (_, i) => ({ kind: 'function', schema: null, name: 'name_of_function'.slice(i * 2) + i, about: 'returns something', definition: '' }))
/** The code and types a database holds beside its tables. */
export function ObjectsView({ server, database }: { server: DbServer; database: string }) {
  const objects = useLoad(`objects:${server.id}:${database}`, () => db.objects(server, database))
  const [find, setFind] = useState('')
  const words = find.trim().toLowerCase()
  const ticks = useTicks<DbObject>({ loading: !objects.data, items: (objects.data ?? []).filter(o => !words || o.name.toLowerCase().includes(words)), idOf: idOf, noun: ['item', 'items'], name: `${database} objects`, actions: rows => (rows.some(o => o.definition) ? [
    { id: 'download', label: 'Download', icon: <Download size={15} />, formats: [{ value: 'sql', label: 'Their code', hint: '.sql' }], run: async (some, clear) => { const name = `${database} objects`; if (await downloadFiles(name, () => [{ path: `${name}.sql`, read: () => some.filter(o => o.definition).map(o => `-- ${o.kind} ${o.name}\n${o.definition}`).join('\n\n') }])) clear() } }] : []),
  table: { Name: o => o.name, Schema: o => o.schema ?? '', Kind: o => o.kind, About: o => o.about ?? '', Code: o => o.definition ?? '' } })
  if (objects.error) return <Trouble text={objects.error.message} />
  if (objects.data && !objects.data.length) return <EmptyState compact art="tasks" title="No functions or triggers">Functions, triggers, enums and extensions made in this database are listed here with their code.</EmptyState>
  const drop = (o: DbObject) => confirmAction(`Drop “${o.name}”?`, 'It is deleted, for good. If something still uses it, the server refuses.', `Drop ${o.kind === 'type' ? 'enum' : o.kind}`, async () => {
    const problem = await alter(server, database, { action: 'dropObject', kind: o.kind, name: o.name, schema: o.schema, about: o.about }, `Dropped ${o.name}`)
    if (problem) useUi.getState().toast({ text: problem, tone: 'error' })
  })
  return (
    <div className="db-structure">
      <div className="toolbar">{ticks.all}<SearchField wrapperClassName="toolbar-search" size="s" value={find} onChange={setFind} placeholder="Find by name…" aria-label="Find by name" /></div>
      {ticks.dock}
      <Ghost on={!objects.data}>{KINDS.map(([kind, title]) => {
        const all = (objects.data ?? OBJECTS).filter(o => o.kind === kind && (!words || o.name.toLowerCase().includes(words)))
        if (!all.length) return null
        return (
          <section key={kind} aria-label={title}>
            <header><h3 className="label">{title}</h3><span className="faint">{plural(all.length, 'item')}</span></header>
            <ul className="db-objects">{all.map((o, i) => (
              <li key={`${o.schema}.${o.name}.${i}`}>
                {ticks.box(o)}
                <details><summary><FileCode2 size={14} aria-hidden="true" /><strong>{o.schema && o.schema !== 'public' ? `${o.schema}.` : ''}{o.name}</strong><span className="muted">{o.about}</span></summary>{o.definition && <pre className="db-code">{o.definition}</pre>}</details>
                {!server.readOnly && <IconButton small label={`Drop ${o.name}`} onClick={() => drop(o)}><Trash2 size={13} /></IconButton>}
              </li>
            ))}</ul>
          </section>
        )
      })}</Ghost>
    </div>
  )
}
