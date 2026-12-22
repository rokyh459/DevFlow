import React, { useEffect, useMemo, useState } from 'react'
import { Copy, Database, Download, FileCode2, ListTodo, TriangleAlert } from 'lucide-react'
import { db, ENGINES, type DbServer } from '../../core/databases/client'
import { erdFromSchema, erdName } from '../../core/erd/fromSchema'
import { erdRev, tableTask } from '../../core/erd/outline'
import { parseErd } from '../../core/erd/parse'
import { DIALECTS, DIALECT_NAME, erdSql, type Dialect } from '../../core/erd/sql'
import type { Doc } from '../../core/model/schemas'
import { act, useBusy } from '../../app/hooks'
import { download, fileSize, plural } from '../../app/format'
import { href } from '../../app/router'
import { useUi } from '../../app/state'
import { Button, Checkbox, Dropdown, EmptyState, Field, SearchField, Segmented, WindowForm, openWindow } from '../../ui'
import { useLoad, useServers } from '../databases/shared'

/** The doc a diagram is in. */
type In = Pick<Doc, 'id' | 'title' | 'projectId'>

/** The statements that make the tables, for the database that is chosen. */
export const openSql = (doc: In, text: string) => openWindow(close => <Sql title={doc.title} text={text} close={close} />, { id: `erd-sql-${doc.id}-${erdRev(text)}`, icon: <FileCode2 size={16} /> })
function Sql({ title, text, close }: { title: string; text: string; close: () => void }) {
  const [dialect, setDialect] = useState<Dialect>(() => { const kept = localStorage.getItem('devflow-erd:sql') as Dialect; return DIALECTS.includes(kept) ? kept : 'postgres' })
  const { sql, notes } = useMemo(() => erdSql(parseErd(text), dialect), [text, dialect])
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'diagram'
  return (
    <WindowForm size="xl" title={`SQL for “${title}”`} onClose={close} footer={<>
      <Button icon={<Download size={14} />} disabled={!sql} onClick={() => download(`${slug}.${dialect}.sql`, sql, 'application/sql')}>Download</Button>
      <Button variant="primary" icon={<Copy size={14} />} disabled={!sql} onClick={() => void navigator.clipboard.writeText(sql).then(() => useUi.getState().toast({ text: 'Copied the SQL' }))}>Copy</Button></>}>
      <Segmented label="Database" value={dialect} onChange={d => { setDialect(d); localStorage.setItem('devflow-erd:sql', d) }} options={DIALECTS.map(d => ({ value: d, label: DIALECT_NAME[d] }))} />
      {notes.length > 0 && <div className="notice amber" role="status"><TriangleAlert size={15} /><div><strong>The diagram leaves this open</strong><ul className="problems">{notes.map(n => <li key={n}>{n}</li>)}</ul></div></div>}
      <pre className="erd-sql" tabIndex={0}>{sql || 'No tables yet.'}</pre>
    </WindowForm>
  )
}

/** Which of these, each with a word on what is in it. The list scrolls, and has a search when it is long. */
function Tables({ tables, picked, onChange }: { tables: { name: string; about: string }[]; picked: ReadonlySet<string>; onChange: (s: Set<string>) => void }) {
  const [find, setFind] = useState('')
  const query = find.trim(), list = tables.filter(t => t.name.toLowerCase().includes(query.toLowerCase())), on = list.filter(t => picked.has(t.name)).length
  const set = (some: typeof tables, want: boolean) => { const next = new Set(picked); for (const t of some) if (want) next.add(t.name); else next.delete(t.name); onChange(next) }
  return (
    <div className="erd-pick">
      {tables.length > 8 && <SearchField size="s" value={find} onChange={setFind} placeholder="Find a table" aria-label="Find a table" />}
      {list.length ? (
        <div className="erd-pick-box">
          {tables.length > 1 && <div className="erd-pick-all">
            <Checkbox label={query ? 'All found' : 'All tables'} description={`${on} of ${list.length}`} checked={on === list.length} indeterminate={on > 0 && on < list.length} onChange={want => set(list, want)} />
          </div>}
          <ul className="edge-y">{list.map(t => <li key={t.name}><Checkbox label={<span title={t.name}>{t.name}</span>} description={t.about} checked={picked.has(t.name)} onChange={want => set([t], want)} /></li>)}</ul>
        </div>
      ) : <EmptyState compact art="search" title={`No table matches “${query}”`} actions={<Button size="s" onClick={() => setFind('')}>Clear the search</Button>} />}
    </div>
  )
}

/** A task for each chosen table, all in one go, so one undo takes them back. */
export const openTasks = (doc: In, text: string) => openWindow(close => <Tasks doc={doc} text={text} close={close} />, { id: `erd-tasks-${doc.id}-${erdRev(text)}`, icon: <ListTodo size={16} /> })
function Tasks({ doc, text, close }: { doc: In; text: string; close: () => void }) {
  const erd = useMemo(() => parseErd(text), [text])
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set(erd.tables.map(t => t.name)))
  const tables = useMemo(() => {
    const ties = new Map<string, number>()
    for (const r of erd.relations) for (const name of new Set([r.left.table, r.right.table])) ties.set(name, (ties.get(name) ?? 0) + 1)
    return erd.tables.map(t => ({ name: t.name, about: [plural(t.columns.length, 'column'), ties.has(t.name) && plural(ties.get(t.name)!, 'relation')].filter(Boolean).join(' · ') }))
  }, [erd])
  const [busy, run] = useBusy()
  const tasks = erd.tables.filter(t => picked.has(t.name)).map(t => tableTask(erd, t, doc))
  return (
    <WindowForm title="Make tasks from tables" description={`Each table gets a task${doc.projectId ? '' : ' in Unsorted'} that lists its columns and relations and links to this diagram.`} onClose={close}
      onSubmit={e => { e.preventDefault(); run(async () => { if (await act('task.createMany', { projectId: doc.projectId, tasks })) close() }) }}
      footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button variant="primary" type="submit" loading={busy} disabled={!tasks.length}>{`Make ${plural(tasks.length, 'task')}`}</Button></>}>
      <Tables tables={tables} picked={picked} onChange={setPicked} />
    </WindowForm>
  )
}

interface Wanted { title: string; submit: string; onPick: (text: string, database: string) => Promise<unknown> }
/** Tables of a database this computer is connected to, as diagram text. Only their structure is read. */
export const openFromDatabase = (wanted: Wanted) => openWindow(close => <FromDatabase wanted={wanted} close={close} />, { id: 'erd-database', icon: <Database size={16} /> })
const drawable = (s: DbServer) => ENGINES[s.engine].kind === 'databases' && s.engine !== 'mongodb'
function FromDatabase({ wanted, close }: { wanted: Wanted; close: () => void }) {
  const servers = useServers()?.filter(drawable)
  const [id, setId] = useState<string | null>(null), [database, setDatabase] = useState<string | null>(null), [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [busy, run] = useBusy()
  const server = servers?.find(s => s.id === id) ?? (servers?.length === 1 ? servers[0] : undefined)
  const databases = useLoad(server ? `erd:databases:${server.id}` : null, () => db.databases(server!)), 
    // The largest first. PostgreSQL’s own “postgres” is on every server and mostly empty, so it isn't chosen by itself.
    list = useMemo(() => databases.data?.filter(d => !d.system).sort((a, b) => (b.size ?? 0) - (a.size ?? 0)), [databases.data])
  const usual = server?.database && server.database !== 'postgres' ? list?.find(d => d.name === server.database)?.name : undefined
  const chosen = database ?? usual ?? (list?.length === 1 ? list[0].name : null), others = list?.filter(d => d.name !== chosen && d.name !== 'postgres').slice(0, 5) ?? []
  const schema = useLoad(server && chosen ? `schema:${server.id}:${chosen}` : null, () => db.schema(server!, chosen!))
  const tables = useMemo(() => schema.data?.map(t => ({ name: erdName(t), about: plural(t.columns.length, 'column') })) ?? [], [schema.data])
  useEffect(() => { setPicked(new Set(tables.map(t => t.name))) }, [tables])
  const error = databases.error ?? schema.error
  if (servers && !servers.length) return (
    <WindowForm title={wanted.title} onClose={close} footer={<Button variant="ghost" onClick={close}>Close</Button>}>
      <EmptyState compact art="missing" title="No database is connected" actions={<a className="btn" href={href('databases')} onClick={close}>Open Databases</a>}>Connect one on the Databases page first. PostgreSQL, MySQL, MariaDB and SQLite can be drawn.</EmptyState>
    </WindowForm>
  )
  return (
    <WindowForm title={wanted.title} description="Reads the tables, columns and keys. No rows are read, and nothing in the database changes." onClose={close}
      onSubmit={e => { e.preventDefault(); run(async () => { await wanted.onPick(erdFromSchema(schema.data!, picked), chosen!); close() }) }}
      footer={<><Button variant="ghost" onClick={close}>Cancel</Button><Button variant="primary" type="submit" loading={busy} disabled={!schema.data || !picked.size}>{picked.size ? `${wanted.submit} ${plural(picked.size, 'table')}` : wanted.submit}</Button></>}>
      <Field label="Connection"><Dropdown label="Connection" value={server?.id ?? null} options={(servers ?? []).map(s => ({ value: s.id, label: s.name, description: ENGINES[s.engine].label }))} onChange={v => { setId(v); setDatabase(null) }} /></Field>
      {server && !databases.error && <Field label="Database"><Dropdown label="Database" placeholder={list ? 'Choose…' : 'Reading…'} disabled={!list} value={chosen} options={(list ?? []).map(d => ({ value: d.name, label: d.name, description: d.size ? fileSize(d.size) : undefined }))} onChange={setDatabase} /></Field>}
      {error && <p className="notice red" role="alert"><TriangleAlert size={15} /><span>{error.message}</span></p>}
      {chosen && !error && (schema.data ? tables.length ? <Tables tables={tables} picked={picked} onChange={setPicked} /> : <div className="erd-none" role="status">
        <p>“{chosen}” has no tables.{others.length > 0 && ' This connection has other databases, the largest first:'}</p>
        {others.length > 0 && <div>{others.map(d => <Button key={d.name} size="s" onClick={() => setDatabase(d.name)}>{d.name}</Button>)}</div>}
      </div> : <p className="muted">Reading the tables…</p>)}
    </WindowForm>
  )
}
