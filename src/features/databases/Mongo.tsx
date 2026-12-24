import React, { useMemo, useRef, useState } from 'react'
import { Braces, ChevronLeft, ChevronRight, Copy, Database, DatabaseBackup, Download, FileUp, KeyRound, MoreHorizontal, Pencil, Play, Plus, RefreshCw, Table2, Trash2, TriangleAlert, Unplug } from 'lucide-react'
import { db, type DbDatabase, type DbServer, type DbStructure, type DbTable } from '../../core/databases/client'
import { confirmAction, openForm } from '../../app/FormDialog'
import { Page } from '../../app/Shell'
import { href, navigate, setParams, useRoute } from '../../app/router'
import { useCommands } from '../../app/shortcuts'
import { useUi } from '../../app/state'
import { download, fileSize, plural } from '../../app/format'
import { Button, DataTable, EmptyState, Field, Ghost, IconButton, Input, Menu, Pill, Segmented, TextArea, WindowForm, cx, openWindow, type TableColumn } from '../../ui'
import { backUp, restore } from './backup'
import { openCredentials } from './Credentials'
import { Pane, PaneHead } from './Pane'
import { Explorer, dropDatabase } from './Server'
import { openServerForm } from './ServerForm'
import { Unreachable } from './Unreachable'
import { change, refreshDb, serverPath, useLoad } from './shared'
import { plainJson, short } from './text'

/** A MongoDB server: the same page as an SQL one, with documents in place of rows. */

const show = (json: string, how: (v: unknown) => unknown) => JSON.stringify(how(JSON.parse(json)), null, 2)

export function MongoPage({ server }: { server: DbServer }) {
  const { params } = useRoute()
  const database = params.get('db'), table = params.get('table'), tab = params.get('tab')
  const dbs = useLoad(`dbs:${server.id}:${server.host}:${server.port}:${server.user}:${server.password}`, () => db.databases(server))
  const tables = useLoad(database ? `tables:${server.id}:${database}` : null, () => db.tables(server, database!))
  const [system, setSystem] = useState(false)
  const current = tables.data?.find(t => t.name === table)
  const go = (to: { db?: string | null; table?: string | null; tab?: string | null }) => navigate(serverPath(server), to)
  const writable = !server.readOnly

  const newCollection = (into: string | null) => openForm({
    title: into ? 'New collection' : 'New database', icon: <Plus size={16} />, submitLabel: into ? 'Create collection' : 'Create database', description: into ? undefined : 'MongoDB makes a database with its first collection.',
    fields: [...(into ? [] : [{ key: 'db', label: 'Database', required: true, placeholder: 'my_app' }]), { key: 'name', label: into ? 'Name' : 'First collection', required: true, placeholder: 'users' }],
    onSubmit: async v => { const name = into ?? v.db; if (!(await change(() => db.manage(server, name, 'createCollection', { name: v.name }), `Created ${v.name}`))) return 'It wasn’t created.'; go({ db: name, table: v.name }) },
  })
  useCommands({ 'data.refresh': refreshDb, 'data.table': writable && !!database && (() => newCollection(database)), 'data.database': writable && (() => newCollection(null)) })
  const act = (what: string, t: DbTable) => {
    if (what === 'open') go({ db: database, table: t.name })
    if (what === 'backup') backUp(server, database!, { schema: null, table: t.name })
    if (what === 'rename') openForm({ title: `Rename ${t.name}`, icon: <Pencil size={16} />, submitLabel: 'Rename', description: 'Code that uses the old name stops finding it.', fields: [{ key: 'name', label: 'New name', required: true, initial: t.name }], onSubmit: async ({ name }) => { if (!(await change(() => db.manage(server, database!, 'renameCollection', { table: t.name, name }), `Renamed to ${name}`))) return 'It wasn’t renamed.'; go({ db: database, table: table ? name : null }) } })
    if (what === 'drop') confirmAction(`Drop “${t.name}”?`, 'The collection and every document in it are deleted, for good. There is no undo.', 'Drop collection', async () => { if (await change(() => db.manage(server, database!, 'dropCollection', { table: t.name }), `Dropped ${t.name}`)) go({ db: database }) })
  }
  const saving = { value: 'backup', label: 'Back up…', icon: <DatabaseBackup size={14} /> }
  const itemsOf = (t: DbTable) => [...(t.kind === 'view' ? [] : [saving]), ...(writable ? changes : [])]
  const changes = [{ value: 'rename', label: 'Rename…', icon: <Pencil size={14} /> }, 'divider' as const, { value: 'drop', label: 'Drop collection…', icon: <Trash2 size={14} />, danger: true }]

  let main: React.ReactNode
  if (dbs.error) main = <Unreachable server={server} title="Can’t connect to this server" error={dbs.error.message} loading={dbs.loading} reload={dbs.reload} />
  else if (!database) main = <>
    <PaneHead icon={<Database size={16} />} title="Databases" />
    <MongoDatabases server={server} databases={dbs.data?.filter(d => system || !d.system)} loading={dbs.loading} open={name => go({ db: name })} make={() => newCollection(null)} />
  </>
  else if (!table) main = <>
    <PaneHead icon={<Database size={16} />} title={database} sub={tables.data && plural(tables.data.length, 'collection')}
      actions={<Menu label={`Actions for ${database}`} placement="bottom-end" onPick={(v: string) => { if (v === 'backup') backUp(server, database); if (v === 'restore') restore(server, database); if (v === 'drop') dropDatabase(server, database, () => go({})) }}
        items={[saving, ...(writable ? [{ value: 'restore', label: 'Restore from a file…', icon: <FileUp size={14} /> }, 'divider' as const, { value: 'drop', label: 'Drop database…', icon: <Trash2 size={14} />, danger: true }] : [])]}
        trigger={p => <IconButton small label={`Actions for ${database}`} {...p}><MoreHorizontal size={15} /></IconButton>} />} />
    <Collections server={server} database={database} tables={tables.data} loading={tables.loading} error={tables.error?.message} open={t => go({ db: database, table: t.name })} make={() => newCollection(database)}
      actions={t => !!itemsOf(t).length && <Menu label={`Actions for ${t.name}`} placement="bottom-end" onPick={(v: string) => act(v, t)} items={itemsOf(t)} trigger={p => <IconButton small label={`Actions for ${t.name}`} {...p}><MoreHorizontal size={15} /></IconButton>} />} />
  </>
  else {
    const view = tab === 'aggregate' || tab === 'indexes' ? tab : 'documents'
    main = <>
      <PaneHead icon={<Braces size={16} />} title={table} sub={current && <>{current.kind === 'view' && <Pill outline>View</Pill>}{current.rows !== null && plural(current.rows, 'document')}{current.size ? ` · ${fileSize(current.size)}` : ''}</>}
        views={<Segmented size="s" label="View" value={view} onChange={v => setParams({ tab: v === 'documents' ? null : v })} options={[{ value: 'documents', label: 'Documents' }, { value: 'aggregate', label: 'Aggregate' }, { value: 'indexes', label: 'Indexes' }]} />}
        actions={current && !!itemsOf(current).length && <Menu label={`Actions for ${table}`} placement="bottom-end" onPick={(v: string) => act(v, current)} items={itemsOf(current)} trigger={p => <IconButton small label={`Actions for ${table}`} {...p}><MoreHorizontal size={15} /></IconButton>} />} />
      {view === 'aggregate' ? <Aggregate key={`${database}:${table}`} server={server} database={database} table={table} />
        : view === 'indexes' ? <Indexes server={server} database={database} table={table} />
          : <Documents key={`${database}:${table}`} server={server} database={database} table={table} editable={writable && current?.kind === 'table'} />}
    </>
  }
  return (
    <Page title={server.name} crumbs={[{ label: 'Databases', href: href('databases') }]} meta={<span className="db-meta">MongoDB · {server.host}:{server.port}{server.readOnly && ' · read-only'}</span>}
      actions={<>
        <IconButton small label="Read again" onClick={refreshDb}><RefreshCw size={15} className={dbs.loading || tables.loading ? 'spin' : undefined} /></IconButton>
        <Button size="s" variant="ghost" icon={<KeyRound size={14} />} onClick={() => openCredentials(server, database)}>Credentials</Button>
        <Menu label="Server actions" placement="bottom-end" onPick={(v: string) => { if (v === 'edit') openServerForm({ server }); if (v === 'new') newCollection(null); if (v === 'disconnect') void change(() => db.disconnect(server), 'Disconnected') }}
          items={[...(writable ? [{ value: 'new', label: 'New database…', icon: <Plus size={14} /> }] : []), { value: 'edit', label: 'Edit connection', icon: <Pencil size={14} /> }, 'divider', { value: 'disconnect', label: 'Disconnect', icon: <Unplug size={14} /> }]}
          trigger={p => <IconButton small label="Server actions" {...p}><MoreHorizontal size={15} /></IconButton>} />
      </>}>
      <div className="dbx-frame"><div className="dbx">
        <Explorer server={server} databases={dbs.data} tables={tables.data} failed={!!dbs.error} create={writable ? () => newCollection(null) : undefined} unread={!!tables.error} database={database} table={table} schema={null} system={system} setSystem={setSystem} />
        <section className="dbx-main" aria-label="Open database"><Pane>{main}</Pane></section>
      </div></div>
    </Page>
  )
}

function MongoDatabases({ server, databases, loading, open, make }: { server: DbServer; databases?: DbDatabase[]; loading: boolean; open: (name: string) => void; make: () => void }) {
  const columns = useMemo<TableColumn<DbDatabase>[]>(() => [
    { id: 'name', header: 'Database', hideable: false, card: 'title', sortValue: d => d.name, cell: d => <a className="cell-open" href={href(serverPath(server), { db: d.name })}><Database size={15} className="faint" /><span>{d.name}</span>{d.system && <Pill outline>System</Pill>}</a> },
    { id: 'size', header: 'Size', width: '7rem', align: 'end', card: 'meta', sortValue: d => d.size, cell: d => (d.size === null ? '—' : fileSize(d.size)) },
  ], [server])
  const button = !server.readOnly && <Button size="s" icon={<Plus size={13} />} onClick={make}>New database</Button>
  return <DataTable label="Databases" noun={['database', 'databases']} data={databases ?? []} loading={loading && !databases} columns={columns} getRowId={d => d.name} onRowOpen={d => open(d.name)} searchPlaceholder="Find a database…" persistKey="db-mongo-databases" cards={false} defaultState={{ pageSize: 50 }} actions={button}
    rowActions={d => <Menu label={`Actions for ${d.name}`} placement="bottom-end" onPick={(v: string) => (v === 'open' ? open(d.name) : v === 'backup' ? backUp(server, d.name) : dropDatabase(server, d.name))}
      items={[{ value: 'open', label: 'Open', icon: <Database size={14} /> }, { value: 'backup', label: 'Back up…', icon: <DatabaseBackup size={14} /> }, ...(server.readOnly ? [] : ['divider' as const, { value: 'drop', label: 'Drop database…', icon: <Trash2 size={14} />, danger: true, disabled: d.system }])]} trigger={p => <IconButton small label={`Actions for ${d.name}`} {...p}><MoreHorizontal size={15} /></IconButton>} />}
    empty={{ art: 'repo', title: 'No databases yet', body: 'Make the first one, or let your app write to it.', action: !server.readOnly && <Button variant="primary" icon={<Plus size={14} />} onClick={make}>New database</Button> }} />
}

function Collections({ server, database, tables, loading, error, open, make, actions }: { server: DbServer; database: string; tables?: DbTable[]; loading: boolean; error?: string; open: (t: DbTable) => void; make: () => void; actions?: (t: DbTable) => React.ReactNode }) {
  const columns = useMemo<TableColumn<DbTable>[]>(() => [
    { id: 'name', header: 'Collection', hideable: false, card: 'title', sortValue: t => t.name, cell: t => <a className="cell-open" href={href(serverPath(server), { db: database, table: t.name })}><Table2 size={15} className="faint" /><span>{t.name}</span>{t.kind === 'view' && <Pill outline>View</Pill>}</a> },
    { id: 'rows', header: 'Documents', width: '8rem', align: 'end', card: 'meta', sortValue: t => t.rows, cell: t => t.rows?.toLocaleString() ?? '—' },
    { id: 'size', header: 'Size', width: '7rem', align: 'end', card: 'meta', sortValue: t => t.size, cell: t => (t.size ? fileSize(t.size) : '—') },
  ], [server, database])
  const button = !server.readOnly && <Button size="s" icon={<Plus size={13} />} onClick={make}>New collection</Button>
  return <DataTable label={`Collections in ${database}`} noun={['collection', 'collections']} data={tables ?? []} loading={loading && !tables} error={error} columns={columns} getRowId={t => t.name} onRowOpen={open} searchPlaceholder="Find a collection…" persistKey="db-collections" cards={false} defaultState={{ pageSize: 50 }} actions={button} rowActions={actions}
    empty={{ art: 'repo', title: 'No collections yet', body: 'Make the first one, or let your app write to it.', action: !server.readOnly && <Button variant="primary" icon={<Plus size={14} />} onClick={make}>New collection</Button> }} />
}

/* ── Documents ── */

const PAGE = 25
const openDocument = (server: DbServer, database: string, table: string, doc?: { id: string | null; json: string }) => openWindow(close => <DocumentForm {...{ server, database, table, doc }} onClose={close} />, { icon: <Braces size={16} /> })
function DocumentForm({ server, database, table, doc, onClose }: { server: DbServer; database: string; table: string; doc?: { id: string | null; json: string }; onClose: () => void }) {
  const [text, setText] = useState(() => (doc ? show(doc.json, plainJson) : '{\n  \n}'))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      await db.documents(server, database, table, doc?.id ? 'replace' : 'insert', text, { documentId: doc?.id ?? undefined })
      useUi.getState().toast({ text: doc?.id ? 'Saved the document' : 'Added the document' })
      refreshDb()
      onClose()
    } catch (err) { setError((err as Error).message); setBusy(false) }
  }
  return (
    <WindowForm title={doc?.id ? 'Edit document' : `New document in ${table}`} name={table} size="l" onSubmit={save} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" loading={busy}>{doc?.id ? 'Save' : 'Add document'}</Button></>}>
      <Field label="Document" error={error} hint={<>JSON. Types JSON has no word for are written as {'{"$oid": "…"}'} and {'{"$date": "2026-01-31T00:00:00Z"}'}.{!doc && ' Without an _id, MongoDB gives it one.'}</>}>
        <TextArea autoFocus className="code-edit" rows={18} value={text} spellCheck={false} onChange={e => setText(e.target.value)} />
      </Field>
    </WindowForm>
  )
}

function Documents({ server, database, table, editable }: { server: DbServer; database: string; table: string; editable: boolean }) {
  const [draft, setDraft] = useState({ filter: '', sort: '', projection: '' })
  const [asked, setAsked] = useState(draft)
  const [more, setMore] = useState(false)
  const [offset, setOffset] = useState(0)
  const found = useLoad(`docs:${server.id}:${database}:${table}:${offset}:${JSON.stringify(asked)}`, () => db.documents(server, database, table, 'find', asked.filter || '{}', { offset, sort: asked.sort, projection: asked.projection }))
  const last = useRef(found.data)
  if (found.data) last.current = found.data
  const data = found.data ?? (found.loading ? last.current : undefined)
  const n = data?.documents.length ?? 0
  useCommands({ 'data.add': editable && (() => openDocument(server, database, table)) })
  const remove = (id: string) => confirmAction('Delete this document?', `It is deleted from ${table}, for good. There is no undo.`, 'Delete', async () => { if (await change(() => db.documents(server, database, table, 'delete', '{}', { documentId: id }), 'Deleted the document') && offset && n === 1) setOffset(offset - PAGE) })
  return (
    <div className="db-rows">
      <form className="db-mongo-find" onSubmit={e => { e.preventDefault(); setAsked(draft); setOffset(0); if (JSON.stringify(draft) === JSON.stringify(asked)) found.reload() }}>
        <Input aria-label="Filter" className="mono-text" value={draft.filter} spellCheck={false} placeholder={'{ "status": "active" }'} onChange={e => setDraft({ ...draft, filter: e.target.value })} />
        <Button type="button" variant="ghost" aria-expanded={more} onClick={() => setMore(!more)}>Options</Button>
        <Button type="submit" loading={found.loading && !!last.current}>Find</Button>
        {more && <div className="form-grid">
          <Field label="Sort" optional className="half"><Input className="mono-text" value={draft.sort} spellCheck={false} placeholder={'{ "createdAt": -1 }'} onChange={e => setDraft({ ...draft, sort: e.target.value })} /></Field>
          <Field label="Only these fields" optional className="half"><Input className="mono-text" value={draft.projection} spellCheck={false} placeholder={'{ "name": 1 }'} onChange={e => setDraft({ ...draft, projection: e.target.value })} /></Field>
        </div>}
      </form>
      <div className="db-rows-bar">
        <span className="db-rows-count" aria-live="polite">{!data ? !found.error && <Ghost quiet><span>1–25 of 1,234</span></Ghost> : !n ? 'No documents' : `${(offset + 1).toLocaleString()}–${(offset + n).toLocaleString()}${data.total ? ` of ${data.total.toLocaleString()}` : ''}`}</span>
        <span className="page-spacer" />
        {(offset > 0 || data?.more) && <div className="db-pager">
          <IconButton small label="Previous page" disabled={!offset} onClick={() => setOffset(Math.max(0, offset - PAGE))}><ChevronLeft size={15} /></IconButton>
          <IconButton small label="Next page" disabled={!data?.more} onClick={() => setOffset(offset + PAGE)}><ChevronRight size={15} /></IconButton>
        </div>}
        {n > 0 && <IconButton small label="Download these as JSON" onClick={() => download(`${table}.json`, `[\n${data!.documents.map(d => show(d.json, plainJson)).join(',\n')}\n]`, 'application/json')}><Download size={15} /></IconButton>}
        {editable && <Button size="s" icon={<Plus size={13} />} onClick={() => openDocument(server, database, table)}>Add document</Button>}
      </div>
      {found.error ? <Trouble text={found.error.message} />
        : data && !n ? <EmptyState compact art={asked.filter ? 'missing' : 'tasks'} title={asked.filter ? 'No document matches' : 'This collection is empty'}>{asked.filter ? 'Check the names and the types: "5" is not 5.' : 'Documents added here or by your app show up here.'}</EmptyState>
          : <Ghost on={!data}>{!data ? <DocumentList documents={DOCS} /> : <DocumentList documents={data.documents} faded={found.loading && !found.data}
            // A document read in part can't be put back whole.
            actions={(id, json) => <>
              {editable && id && !asked.projection.trim() && <IconButton small label="Edit document" onClick={() => openDocument(server, database, table, { id, json })}><Pencil size={13} /></IconButton>}
              {editable && id && <IconButton small label="Delete document" onClick={() => remove(id)}><Trash2 size={13} /></IconButton>}
            </>} />}</Ghost>}
    </div>
  )
}

const Trouble = ({ text }: { text: string }) => <p className="notice red" role="alert"><TriangleAlert size={15} /><span>{text}</span></p>

const DOCS = Array.from({ length: 5 }, (_, i) => ({ id: String(i), json: JSON.stringify({ _id: '65f1c0a2b3d4e5f6a7b8c9d0', name: 'a name in here'.slice(i), state: 'active', count: 12 }) }))
function DocumentList({ documents, faded, actions }: { documents: { id: string | null; json: string }[]; faded?: boolean; actions?: (id: string | null, json: string) => React.ReactNode }) {
  return (
    <ul className={cx('db-documents', faded && 'db-reading')}>
      {documents.map(({ id, json }, i) => (
        <li key={id ?? i}>
          <pre className="db-code" tabIndex={0}>{show(json, short)}</pre>
          <div className="db-document-do">
            <IconButton small label="Copy document" onClick={() => navigator.clipboard.writeText(show(json, plainJson)).then(() => useUi.getState().toast({ text: 'Copied the document' }))}><Copy size={13} /></IconButton>
            {actions?.(id, json)}
          </div>
        </li>
      ))}
    </ul>
  )
}

function Aggregate({ server, database, table }: { server: DbServer; database: string; table: string }) {
  const key = `devflow-pipeline:${server.id}:${database}:${table}`
  const [text, setText] = useState(() => localStorage.getItem(key) ?? '[\n  { "$group": { "_id": "$status", "count": { "$sum": 1 } } },\n  { "$sort": { "count": -1 } }\n]')
  const [out, setOut] = useState<{ documents: { id: string | null; json: string }[]; more: boolean } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const run = async () => {
    if (busy) return
    setBusy(true)
    setError(null)
    localStorage.setItem(key, text)
    try { setOut(await db.documents(server, database, table, 'aggregate', text)) } catch (e) { setError((e as Error).message) }
    setBusy(false)
  }
  return (
    <div className="db-sql">
      <Field label="Pipeline" hint="A JSON array of stages. Ctrl+Enter runs it."><TextArea className="code-edit" rows={9} value={text} spellCheck={false} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void run() } }} /></Field>
      <div className="db-rows-bar"><span className="db-rows-count" aria-live="polite">{out && !error ? `${plural(out.documents.length, 'result')}${out.more ? ', and more' : ''}` : ''}</span><span className="page-spacer" /><Button size="s" variant="primary" icon={<Play size={13} />} loading={busy} onClick={run}>Run</Button></div>
      {error ? <Trouble text={error} /> : out && <DocumentList documents={out.documents} />}
    </div>
  )
}

function Indexes({ server, database, table }: { server: DbServer; database: string; table: string }) {
  const list = useLoad(`mongo-indexes:${server.id}:${database}:${table}`, () => db.manage<{ indexes: DbStructure['indexes'] }>(server, database, 'indexes', { table }).then(r => r.indexes))
  const add = () => openForm({
    title: `New index on ${table}`, icon: <Plus size={16} />, submitLabel: 'Add index',
    fields: [{ key: 'json', label: 'Fields', required: true, placeholder: '{ "email": 1 }', hint: '1 is ascending, -1 descending, "text" for text search.' }, { key: 'name', label: 'Name' }, { key: 'unique', label: 'Values must be unique', type: 'checkbox' }],
    onSubmit: async v => { try { await db.manage(server, database, 'createIndex', { table, json: v.json, name: v.name, unique: v.unique === 'true' }) } catch (e) { return (e as Error).message } useUi.getState().toast({ text: 'Added the index' }); refreshDb() },
  })
  if (list.error) return <Trouble text={list.error.message} />
  return (
    <div className="db-structure"><section aria-label="Indexes">
      <header><h3 className="label">Indexes</h3>{!server.readOnly && <Button size="s" icon={<Plus size={13} />} onClick={add}>Add index</Button>}</header>
      <ul className="db-indexes">{list.data?.map(i => (
        <li key={i.name}><strong>{i.name}</strong>{i.primary ? <Pill tone="accent">Primary</Pill> : i.unique && <Pill outline>Unique</Pill>}
          {!server.readOnly && !i.primary && <IconButton small label={`Drop ${i.name}`} onClick={() => confirmAction(`Drop “${i.name}”?`, 'Queries that use it get slower. The documents stay as they are.', 'Drop index', () => change(() => db.manage(server, database, 'dropIndex', { table, name: i.name }), `Dropped ${i.name}`))}><Trash2 size={13} /></IconButton>}
          <code>{i.definition}</code></li>
      ))}</ul>
    </section></div>
  )
}
