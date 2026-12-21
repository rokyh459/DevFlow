import React, { useMemo, useRef, useState } from 'react'
import {
  ChevronLeft, ChevronRight, Database, Download, Eye, FileCode2, KeyRound, MoreHorizontal, Pencil, Play, Plus, RefreshCw, Rows3,
  Table2, TableProperties, Trash2, TriangleAlert, Unplug,
} from 'lucide-react'
import { ENGINES, db, type DbDatabase, type DbQuery, type DbServer, type DbStructure, type DbTable, type TableRef } from '../../core/databases/client'
import { confirmAction, openForm } from '../../app/FormDialog'
import { Page } from '../../app/Shell'
import { href, navigate, setParams, useRoute } from '../../app/router'
import { useUi } from '../../app/state'
import { download, fileSize, plural } from '../../app/format'
import { Button, DataTable, EmptyState, IconButton, Kbd, Menu, Pill, SearchField, Segmented, TextArea, cx, type TableColumn } from '../../ui'
import { Grid, csvOf, type Sort } from './Grid'
import { openRowForm } from './RowForm'
import { openServerForm } from './ServerForm'
import { change, count, refreshDb, useLoad } from './shared'

const PAGE = 100
const isPg = (s: DbServer) => s.engine === 'postgres'
const tableName = (t: { schema: string | null; name: string }) => (t.schema && t.schema !== 'public' ? `${t.schema}.${t.name}` : t.name)

/** #/databases/<server>?db=&schema=&table=&tab=: the server's databases on the left, what is open on the right. */
export function ServerPage({ server }: { server: DbServer }) {
  const { params } = useRoute()
  const sqlite = server.engine === 'sqlite'
  const database = sqlite ? 'main' : params.get('db')
  const table = params.get('table')
  const schema = params.get('schema')
  const tab = params.get('tab')
  const dbs = useLoad(`dbs:${server.id}:${server.host}:${server.port}:${server.user}:${server.password}`, () => db.databases(server))
  const tables = useLoad(database ? `tables:${server.id}:${database}` : null, () => db.tables(server, database!))
  const current = tables.data?.find(t => t.name === table && (t.schema ?? null) === (schema ?? (isPg(server) ? 'public' : null)))
  // System databases (mysql, information_schema, template1…) stay out of the way until asked for, in the tree and the list alike.
  const [system, setSystem] = useState(false)
  const go = (to: { db?: string | null; schema?: string | null; table?: string | null; tab?: string | null }) => navigate(`databases/${server.id}`, to)

  const pickServer = (what: string) => {
    if (what === 'edit') openServerForm({ server })
    if (what === 'new-db') newDatabase(server, name => go({ db: name }))
    if (what === 'disconnect') void db.disconnect(server).then(() => useUi.getState().toast({ text: 'Disconnected. DevFlow connects again when you open something.' }))
  }

  let main: React.ReactNode
  if (dbs.error) {
    main = <div className="dbx-pane"><EmptyState art="missing" title="Can’t connect to this server" actions={<><Button variant="primary" icon={<Pencil size={14} />} onClick={() => openServerForm({ server })}>Edit connection</Button><Button icon={<RefreshCw size={14} />} onClick={dbs.reload}>Try again</Button></>}>{dbs.error.message}</EmptyState></div>
  } else if (!database) {
    main = <DatabaseList server={server} databases={dbs.data?.filter(d => system || !d.system)} loading={dbs.loading} reload={dbs.reload} open={name => go({ db: name })} />
  } else if (!table) {
    const view = tab === 'sql' ? 'sql' : 'tables'
    main = (
      <div className="dbx-pane">
        <PaneHead icon={<Database size={16} />} title={database} sub={tables.data ? plural(tables.data.length, 'table') : undefined}
          views={<Segmented size="s" label="View" value={view} onChange={v => setParams({ tab: v === 'tables' ? null : v })} options={[{ value: 'tables', label: 'Tables' }, { value: 'sql', label: 'SQL' }]} />}
          actions={<Menu label={`Actions for ${database}`} placement="bottom-end" onPick={(v: string) => (v === 'drop' ? dropDatabase(server, database, () => go({})) : newTable(server, database, () => setParams({ tab: 'sql' })))}
            items={sqlite ? [{ value: 'new-table', label: 'New table…', icon: <Plus size={14} /> }] : [{ value: 'new-table', label: 'New table…', icon: <Plus size={14} /> }, 'divider', { value: 'drop', label: 'Drop database…', icon: <Trash2 size={14} />, danger: true }]}
            trigger={p => <IconButton small label={`Actions for ${database}`} {...p}><MoreHorizontal size={15} /></IconButton>} />} />
        {view === 'sql' ? <SqlConsole key={database} server={server} database={database} />
          : <TableList server={server} database={database} tables={tables.data} loading={tables.loading} error={tables.error?.message} reload={tables.reload}
            open={(t, to) => go({ db: database, schema: t.schema, table: t.name, tab: to ?? null })} newTable={() => newTable(server, database, () => setParams({ tab: 'sql' }))} />}
      </div>
    )
  } else {
    const t: TableRef = { schema: schema ?? (isPg(server) ? 'public' : null), table }
    const view = tab === 'structure' || tab === 'sql' ? tab : 'data'
    const kind = current?.kind ?? 'table'
    main = (
      <div className="dbx-pane">
        <PaneHead icon={kind === 'view' ? <Eye size={16} /> : <Table2 size={16} />} title={tableName({ schema: t.schema, name: table })}
          sub={<>{kind === 'view' && <Pill outline>View</Pill>}{current && <span>{current.rows === null ? '' : `${current.rows.toLocaleString()} rows`}{current.size ? ` · ${fileSize(current.size)}` : ''}</span>}</>}
          views={<Segmented size="s" label="View" value={view} onChange={v => setParams({ tab: v === 'data' ? null : v })}
            options={[{ value: 'data', label: 'Data' }, { value: 'structure', label: 'Structure' }, { value: 'sql', label: 'SQL' }]} />}
          actions={<Menu label={`Actions for ${table}`} placement="bottom-end" onPick={(v: string) => tableAction(server, database, { ...t, kind }, v, () => go({ db: database }))}
            items={tableItems(kind)} trigger={p => <IconButton small label={`Actions for ${table}`} {...p}><MoreHorizontal size={15} /></IconButton>} />} />
        {view === 'structure' ? <StructureView server={server} database={database} t={t} />
          : view === 'sql' ? <SqlConsole key={`${database}:${table}`} server={server} database={database} start={`SELECT * FROM ${quote(server, t)} LIMIT 100;`} />
            : <RowsView key={`${database}:${t.schema}:${table}`} server={server} database={database} t={t} estimate={current?.rows ?? null} editable={kind === 'table'} />}
      </div>
    )
  }

  return (
    <Page title={server.name} crumbs={[{ label: 'Databases', href: href('databases') }]}
      meta={<span className="db-meta">{ENGINES[server.engine].label} · {server.host}{!sqlite && ':' + server.port}</span>}
      actions={<>
        <IconButton small label="Read again" onClick={refreshDb}><RefreshCw size={15} className={dbs.loading || tables.loading ? 'spin' : undefined} /></IconButton>
        <Menu label="Server actions" placement="bottom-end" onPick={pickServer}
          items={[...(sqlite ? [] : [{ value: 'new-db', label: 'New database…', icon: <Plus size={14} /> }]), { value: 'edit', label: 'Edit connection', icon: <Pencil size={14} /> }, 'divider', { value: 'disconnect', label: 'Disconnect', icon: <Unplug size={14} /> }]}
          trigger={p => <IconButton small label="Server actions" {...p}><MoreHorizontal size={15} /></IconButton>} />
      </>}>
      <div className="dbx-frame"><div className="dbx">
        <Explorer server={server} databases={dbs.data} tables={tables.data} database={database} table={table} schema={schema} system={system} setSystem={setSystem} />
        <section className="dbx-main" aria-label="Open database">{main}</section>
      </div></div>
    </Page>
  )
}

function PaneHead({ icon, title, sub, views, actions }: { icon: React.ReactNode; title: string; sub?: React.ReactNode; views?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <header className="dbx-head">
      <span className="dbx-head-icon" aria-hidden="true">{icon}</span>
      <h2>{title}</h2>
      {sub && <span className="dbx-head-sub">{sub}</span>}
      <span className="page-spacer" />
      {views}
      {actions}
    </header>
  )
}

/* ── The tree on the left ── */

function Explorer({ server, databases, tables, database, table, schema, system, setSystem }: {
  server: DbServer; databases?: DbDatabase[]; tables?: DbTable[]; database: string | null; table: string | null; schema: string | null; system: boolean; setSystem: (on: boolean) => void
}) {
  const [find, setFind] = useState('')
  const words = find.trim().toLowerCase()
  const shownDbs = (databases ?? []).filter(d => (system || !d.system || d.name === database) && (!words || d.name.toLowerCase().includes(words) || d.name === database))
  const shownTables = (tables ?? []).filter(t => !words || tableName(t).toLowerCase().includes(words))
  const hidden = (databases ?? []).filter(d => d.system).length
  const link = (to: Record<string, string | null>) => href(`databases/${server.id}`, to)
  return (
    <nav className="dbx-tree" aria-label="Databases">
      <SearchField value={find} onChange={setFind} placeholder="Find…" aria-label="Find a database or table" size="s" />
      <ul className="dbx-list">
        {!databases && Array.from({ length: 4 }, (_, i) => <li key={i} className="dbx-ghost" aria-hidden="true" />)}
        {shownDbs.map(d => {
          const open = d.name === database
          return (
            <li key={d.name}>
              <a className={cx('dbx-item', open && !table && 'current')} aria-current={open && !table ? 'page' : undefined} href={link({ db: d.name })}>
                <ChevronRight size={13} className={cx('dbx-chev', open && 'open')} aria-hidden="true" />
                <Database size={14} aria-hidden="true" /><span className="dbx-name">{d.name}</span>
                {d.tables !== null && <span className="dbx-count">{d.tables}</span>}
              </a>
              {open && (
                <ul className="dbx-sub">
                  {!tables && <li className="dbx-ghost" aria-hidden="true" />}
                  {tables && !shownTables.length && <li className="dbx-none">{words ? 'No table matches' : 'No tables'}</li>}
                  {shownTables.map(t => {
                    const here = t.name === table && (t.schema ?? null) === (schema ?? (isPg(server) ? 'public' : null))
                    const Icon = t.kind === 'view' ? Eye : Table2
                    return (
                      <li key={`${t.schema}.${t.name}`}>
                        <a className={cx('dbx-item', here && 'current')} aria-current={here ? 'page' : undefined} href={link({ db: d.name, schema: t.schema, table: t.name })}>
                          <Icon size={13} aria-hidden="true" /><span className="dbx-name">{tableName(t)}</span>
                        </a>
                      </li>
                    )
                  })}
                </ul>
              )}
            </li>
          )
        })}
      </ul>
      {hidden > 0 && <button type="button" className="dbx-system" onClick={() => setSystem(!system)}>{system ? 'Hide' : 'Show'} {plural(hidden, 'system database')}</button>}
    </nav>
  )
}

/* ── A server's databases ── */

function DatabaseList({ server, databases, loading, reload, open }: { server: DbServer; databases?: DbDatabase[]; loading: boolean; reload: () => void; open: (name: string) => void }) {
  const columns = useMemo<TableColumn<DbDatabase>[]>(() => [
    { id: 'name', header: 'Database', hideable: false, card: 'title', sortValue: d => d.name, cell: d => <a className="cell-open" href={href(`databases/${server.id}`, { db: d.name })}><Database size={15} className="faint" /><span>{d.name}</span>{d.system && <Pill outline>System</Pill>}</a> },
    ...(isPg(server) ? [] : [{ id: 'tables', header: 'Tables', width: '7rem', align: 'end' as const, card: 'meta' as const, sortValue: (d: DbDatabase) => d.tables, cardCell: (d: DbDatabase) => d.tables !== null && plural(d.tables, 'table'), cell: (d: DbDatabase) => count(d.tables) }]),
    { id: 'size', header: 'Size', width: '7rem', align: 'end', card: 'meta', sortValue: d => d.size, cardCell: d => d.size !== null && fileSize(d.size), cell: d => (d.size === null ? <span className="faint">—</span> : fileSize(d.size)) },
    { id: 'encoding', header: 'Encoding', width: '8rem', card: 'meta', sortValue: d => d.encoding, cell: d => <span className="muted">{d.encoding ?? '—'}</span> },
  ], [server])
  return (
    <div className="dbx-pane">
      <DataTable label="Databases" noun={['database', 'databases']} data={databases ?? []} loading={loading && !databases} columns={columns} getRowId={d => d.name}
        onRowOpen={d => open(d.name)} selectable={false} searchable searchPlaceholder="Find a database…" onReload={reload} reloading={loading} persistKey="db-databases" cards={false}
        defaultState={{ pageSize: 50 }}
        actions={<Button size="s" icon={<Plus size={13} />} onClick={() => newDatabase(server, open)}>New database</Button>}
        rowActions={d => <Menu label={`Actions for ${d.name}`} placement="bottom-end" onPick={(v: string) => (v === 'open' ? open(d.name) : dropDatabase(server, d.name))}
          items={[{ value: 'open', label: 'Open', icon: <Database size={14} /> }, 'divider', { value: 'drop', label: 'Drop database…', icon: <Trash2 size={14} />, danger: true, disabled: d.system }]}
          trigger={p => <IconButton small label={`Actions for ${d.name}`} {...p}><MoreHorizontal size={15} /></IconButton>} />}
        empty={{ art: 'repo', title: 'No databases yet', body: 'Make the first one: it takes a name.', action: <Button icon={<Plus size={14} />} onClick={() => newDatabase(server, open)}>New database</Button> }} />
    </div>
  )
}

function newDatabase(server: DbServer, then?: (name: string) => void) {
  openForm({
    title: 'New database', icon: <Database size={16} />, submitLabel: 'Create',
    description: isPg(server) ? undefined : 'Made with utf8mb4, so it holds any text, emoji included.',
    fields: [{ key: 'name', label: 'Name', required: true, placeholder: 'my_app' }],
    onSubmit: async ({ name }) => {
      if (!(await change(() => db.createDatabase(server, name), `Created ${name}`))) return 'It wasn’t created.'
      then?.(name)
    },
  })
}

function dropDatabase(server: DbServer, name: string, then?: () => void) {
  openForm({
    title: `Drop “${name}”?`, icon: <Trash2 size={16} />, danger: true, submitLabel: 'Drop database',
    description: 'This deletes the database and every table in it, for good. There is no undo. Type its name to go on.',
    fields: [{ key: 'name', label: 'Name of the database', required: true, placeholder: name }],
    onSubmit: async ({ name: typed }) => {
      if (typed !== name) return 'That isn’t the database’s name.'
      if (!(await change(() => db.dropDatabase(server, name), `Dropped ${name}`))) return 'It wasn’t dropped.'
      then?.()
    },
  })
}

/* ── A database's tables ── */

const tableItems = (kind: 'table' | 'view') => [
  { value: 'data', label: 'Browse rows', icon: <Rows3 size={14} /> },
  { value: 'structure', label: 'Structure', icon: <TableProperties size={14} /> },
  { value: 'sql', label: 'Query in SQL', icon: <FileCode2 size={14} /> },
  'divider' as const,
  ...(kind === 'table' ? [{ value: 'empty', label: 'Empty table…', icon: <Trash2 size={14} />, danger: true }] : []),
  { value: 'drop', label: kind === 'view' ? 'Drop view…' : 'Drop table…', icon: <Trash2 size={14} />, danger: true },
]

function tableAction(server: DbServer, database: string, t: TableRef & { kind: 'table' | 'view' }, what: string, gone?: () => void) {
  const name = tableName({ schema: t.schema, name: t.table })
  if (what === 'empty') confirmAction(`Empty “${name}”?`, 'Every row in it is deleted, for good. The table and its columns stay.', 'Empty table', () => change(() => db.emptyTable(server, database, t), `Emptied ${name}`))
  else if (what === 'drop') confirmAction(`Drop “${name}”?`, `The ${t.kind} is deleted with everything in it, for good. There is no undo.`, t.kind === 'view' ? 'Drop view' : 'Drop table', async () => { if (await change(() => db.dropTable(server, database, { ...t, view: t.kind === 'view' }), `Dropped ${name}`)) gone?.() })
  else setParams({ tab: what === 'data' ? null : what })
}

function TableList({ server, database, tables, loading, error, reload, open, newTable: onNew }: {
  server: DbServer; database: string; tables?: DbTable[]; loading: boolean; error?: string; reload: () => void
  open: (t: DbTable, tab?: string) => void; newTable: () => void
}) {
  const schemas = [...new Set((tables ?? []).map(t => t.schema).filter(Boolean))] as string[]
  const columns = useMemo<TableColumn<DbTable>[]>(() => [
    { id: 'name', header: 'Name', hideable: false, card: 'title', sortValue: t => t.name, cell: t => {
      const Icon = t.kind === 'view' ? Eye : Table2
      return <a className="cell-open" href={href(`databases/${server.id}`, { db: database, schema: t.schema, table: t.name })}><Icon size={15} className="faint" /><span>{t.name}</span></a>
    } },
    ...(schemas.length > 1 ? [{ id: 'schema', header: 'Schema', width: '8rem', card: 'subtitle' as const, sortValue: (t: DbTable) => t.schema, cell: (t: DbTable) => <span className="muted">{t.schema}</span> }] : []),
    { id: 'kind', header: 'Kind', width: '6rem', card: 'meta', sortValue: t => t.kind, cell: t => <span className="muted">{t.kind === 'view' ? 'View' : 'Table'}</span> },
    { id: 'rows', header: 'Rows', width: '7rem', align: 'end', card: 'meta', sortValue: t => t.rows, cardCell: t => t.rows !== null && `${t.rows.toLocaleString()} rows`, cell: t => (t.rows === null ? <span className="faint">—</span> : <span title="The server’s estimate">{t.rows.toLocaleString()}</span>) },
    { id: 'size', header: 'Size', width: '7rem', align: 'end', card: 'meta', sortValue: t => t.size, cardCell: t => !!t.size && fileSize(t.size), cell: t => (t.size ? fileSize(t.size) : <span className="faint">—</span>) },
    { id: 'comment', header: 'Comment', card: 'plain', hiddenByDefault: true, sortValue: t => t.comment, cell: t => <span className="muted">{t.comment}</span> },
  ], [server, database, schemas.length])
  return (
    <DataTable label={`Tables in ${database}`} noun={['table', 'tables']} data={tables ?? []} loading={loading && !tables} error={error} columns={columns} getRowId={t => `${t.schema}.${t.name}`}
      onRowOpen={t => open(t)} selectable={false} searchable searchPlaceholder="Find a table…" onReload={reload} reloading={loading} persistKey="db-tables" cards={false}
      filters={[{ id: 'kind', label: 'Kind', options: [{ value: 'table', label: 'Tables' }, { value: 'view', label: 'Views' }], value: t => t.kind },
        ...(schemas.length > 1 ? [{ id: 'schema', label: 'Schema', options: schemas.map(s => ({ value: s, label: s })), value: (t: DbTable) => t.schema }] : [])]}
      defaultState={{ pageSize: 50 }}
      actions={<Button size="s" icon={<Plus size={13} />} onClick={onNew}>New table</Button>}
      rowActions={t => <Menu label={`Actions for ${t.name}`} placement="bottom-end" onPick={(v: string) => (v === 'empty' || v === 'drop' ? tableAction(server, database, { schema: t.schema, table: t.name, kind: t.kind }, v) : open(t, v === 'data' ? undefined : v))}
        items={tableItems(t.kind)} trigger={p => <IconButton small label={`Actions for ${t.name}`} {...p}><MoreHorizontal size={15} /></IconButton>} />}
      empty={{ art: 'repo', title: 'No tables yet', body: 'Write the first one in SQL: DevFlow starts it for you.', action: <Button icon={<Plus size={14} />} onClick={onNew}>New table</Button> }} />
  )
}

/** Starts a CREATE TABLE in the SQL tab, in this engine's words. */
function newTable(server: DbServer, database: string, then: () => void) {
  const sql = server.engine === 'sqlite'
    ? 'CREATE TABLE new_table (id INTEGER PRIMARY KEY, name TEXT NOT NULL);'
    : isPg(server)
    ? 'CREATE TABLE public.new_table (\n  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,\n  name text NOT NULL,\n  created_at timestamptz NOT NULL DEFAULT now()\n);'
    : 'CREATE TABLE new_table (\n  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,\n  name VARCHAR(255) NOT NULL,\n  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP\n);'
  localStorage.setItem(sqlKey(server, database), sql)
  then()
}

/* ── A table's rows ── */

function RowsView({ server, database, t, estimate, editable }: { server: DbServer; database: string; t: TableRef; estimate: number | null; editable: boolean }) {
  const [page, setPage] = useState(1)
  const [sort, setSort] = useState<Sort>(null)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const where = `${server.id}:${database}:${t.schema}:${t.table}`
  const rows = useLoad(`rows:${where}:${page}:${sort?.column}:${sort?.direction}`, () => db.rows(server, database, t, { limit: PAGE, offset: (page - 1) * PAGE, sort, estimate }))
  const structure = useLoad(`structure:${where}`, () => db.structure(server, database, t))
  const keys = structure.data?.columns.filter(c => c.primary).map(c => c.name) ?? []
  const data = rows.data
  const pages = data?.total ? Math.max(1, Math.ceil(data.total / PAGE)) : page
  const keyOf = (i: number) => Object.fromEntries(keys.map(k => [k, data!.rows[i][data!.columns.findIndex(c => c.name === k)]]))
  const canEdit = editable && keys.length > 0 && !!structure.data && (server.engine !== 'sqlite' || keys.every(key => {
    const index = data?.columns.findIndex(c => c.name === key && c.type !== 'binary') ?? -1
    return index >= 0 && !data?.rows.some(row => row[index] === null) && !data?.cut.some(([, c]) => c === index)
  }))
  const reset = () => { setSelected(new Set()) }

  const openRow = (i: number) => {
    if (!data || !structure.data) return
    const cut = data.cut.filter(([r]) => r === i).map(([, c]) => data.columns[c].name)
    openRowForm({ server, database, t, columns: structure.data.columns, values: Object.fromEntries(data.columns.map((c, j) => [c.name, data.rows[i][j]])), key: canEdit ? keyOf(i) : null, cut })
  }
  const remove = () => {
    const keysOf = [...selected].map(keyOf)
    confirmAction(`Delete ${plural(keysOf.length, 'row')}?`, 'They are deleted from the table, for good. There is no undo.', 'Delete', async () => { if (await change(() => db.delete(server, database, t, keysOf), `Deleted ${plural(keysOf.length, 'row')}`)) reset() })
  }
  const first = (page - 1) * PAGE + 1
  return (
    <div className="db-rows">
      <div className="db-rows-bar">
        <span className="db-rows-count" aria-live="polite">
          {!data ? (rows.loading ? 'Reading…' : '') : !data.rows.length ? 'No rows' : `${first.toLocaleString()}–${(first + data.rows.length - 1).toLocaleString()} of ${data.approximate ? 'about ' : ''}${data.total?.toLocaleString() ?? '?'}`}
        </span>
        {selected.size > 0 && <Button size="s" variant="danger" icon={<Trash2 size={13} />} onClick={remove}>Delete {plural(selected.size, 'row')}</Button>}
        <span className="page-spacer" />
        {data && data.total !== null && data.total > PAGE && (
          <div className="db-pager">
            <IconButton small label="Previous page" disabled={page <= 1} onClick={() => { setPage(p => p - 1); reset() }}><ChevronLeft size={15} /></IconButton>
            <span className="faint">Page {page.toLocaleString()} of {pages.toLocaleString()}</span>
            <IconButton small label="Next page" disabled={page >= pages} onClick={() => { setPage(p => p + 1); reset() }}><ChevronRight size={15} /></IconButton>
          </div>
        )}
        {editable && structure.data && <Button size="s" icon={<Plus size={13} />} onClick={() => openRowForm({ server, database, t, columns: structure.data!.columns, values: null, key: null, cut: [] })}>Add row</Button>}
      </div>
      {editable && structure.data && !keys.length && <p className="notice amber"><KeyRound size={15} /><span>This table has no primary key, so its rows can’t be told apart here. Read them here; change them in SQL.</span></p>}
      {rows.error ? <p className="notice red" role="alert"><TriangleAlert size={15} /><span>{rows.error.message}</span></p>
        : data && !data.rows.length ? <EmptyState compact art="tasks" title="This table is empty" actions={editable && structure.data && <Button size="s" icon={<Plus size={13} />} onClick={() => openRowForm({ server, database, t, columns: structure.data!.columns, values: null, key: null, cut: [] })}>Add row</Button>}>Rows added here, by your app or in SQL, show up here.</EmptyState>
          : data && <div className={cx(rows.loading && 'db-reading')}>
            <Grid label={`Rows of ${t.table}`} columns={data.columns} rows={data.rows} keys={keys} sort={sort} onSort={s => { setSort(s); setPage(1); reset() }}
              selected={canEdit ? selected : undefined} onSelect={canEdit ? setSelected : undefined} onOpen={structure.data ? openRow : undefined} maxHeight="calc(100dvh - 17rem)" />
          </div>}
    </div>
  )
}

/* ── A table's columns and indexes ── */

function StructureView({ server, database, t }: { server: DbServer; database: string; t: TableRef }) {
  const s = useLoad(`structure:${server.id}:${database}:${t.schema}:${t.table}`, () => db.structure(server, database, t))
  if (s.error) return <p className="notice red" role="alert"><TriangleAlert size={15} /><span>{s.error.message}</span></p>
  if (!s.data) return <p className="muted db-reading-line"><RefreshCw size={14} className="spin" /> Reading…</p>
  return (
    <div className="db-structure">
      <section aria-labelledby="db-cols">
        <h3 id="db-cols" className="label">Columns</h3>
        <div className="db-grid-wrap">
          <table className="db-table db-struct">
            <thead><tr><th>Name</th><th>Type</th><th>Null</th><th>Default</th><th>Comment</th></tr></thead>
            <tbody>
              {s.data.columns.map(c => (
                <tr key={c.name}>
                  <td><span className="db-colname">{c.primary && <KeyRound size={12} className="db-key" aria-label="Primary key" />}{c.name}</span></td>
                  <td className="mono">{c.type}{c.auto && <Pill tone="accent">auto</Pill>}</td>
                  <td>{c.nullable ? 'Yes' : <span className="faint">No</span>}</td>
                  <td className="mono">{c.default === null ? <span className="faint">—</span> : c.default}</td>
                  <td className="muted">{c.comment}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section aria-labelledby="db-idx">
        <h3 id="db-idx" className="label">Indexes</h3>
        {!s.data.indexes.length ? <p className="muted">No indexes.</p> : (
          <ul className="db-indexes">
            {s.data.indexes.map(i => (
              <li key={i.name}><strong>{i.name}</strong>{i.primary ? <Pill tone="accent">Primary</Pill> : i.unique && <Pill outline>Unique</Pill>}<code>{i.definition}</code></li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

/* ── SQL ── */

const sqlKey = (server: DbServer, database: string | null) => `devflow-sql:${server.id}:${database ?? ''}`
const quote = (server: DbServer, t: TableRef) => (isPg(server) ? `${t.schema && t.schema !== 'public' ? `"${t.schema}".` : ''}"${t.table}"` : `\`${t.table}\``)

/** Statements typed by hand: the selection, or all of it, with Ctrl+Enter. What was typed is kept per database on this computer. */
function SqlConsole({ server, database, start = '' }: { server: DbServer; database: string; start?: string }) {
  const key = sqlKey(server, database)
  const [text, setText] = useState(() => localStorage.getItem(key) ?? start)
  const [out, setOut] = useState<DbQuery | null>(null)
  const [busy, setBusy] = useState(false)
  const area = useRef<HTMLTextAreaElement>(null)
  const edit = (v: string) => { setText(v); localStorage.setItem(key, v) }
  const run = async () => {
    const el = area.current
    const part = el && el.selectionStart !== el.selectionEnd ? text.slice(el.selectionStart, el.selectionEnd) : text
    if (!part.trim() || busy) return
    setBusy(true)
    try {
      const r = await db.query(server, database, part)
      setOut(r)
      if (r.results.some(x => x.command !== 'SELECT' && x.command !== 'SHOW')) refreshDb()
    } catch (e) { setOut({ results: [], ms: 0, error: { message: (e as Error).message, code: null, position: null } }) }
    setBusy(false)
  }
  const mac = /Mac/.test(navigator.platform)
  return (
    <div className="db-sql">
      <div className="db-sql-editor">
        <TextArea ref={area} className="code-edit" rows={8} autosize maxRows={22} spellCheck={false} value={text} aria-label="SQL"
          placeholder={server.engine === 'sqlite' ? 'Run one SQLite statement at a time' : `SELECT * FROM … — runs in ${database}`} onChange={e => edit(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void run() } }} />
        <div className="db-sql-bar">
          <span className="faint"><Kbd>{mac ? '⌘' : 'Ctrl'}</Kbd> <Kbd>Enter</Kbd> runs it · select a part to run only that</span>
          <span className="page-spacer" />
          <Button variant="primary" size="s" icon={<Play size={13} />} loading={busy} onClick={run} disabled={!text.trim()}>Run</Button>
        </div>
      </div>
      {out && <Results out={out} />}
    </div>
  )
}

function Results({ out }: { out: DbQuery }) {
  const many = out.results.length > 1
  return (
    <div className="db-results" aria-live="polite">
      {out.results.map((r, i) => (
        <section key={i} className="db-result">
          <header className="db-result-head">
            <strong>{many ? `${i + 1}. ` : ''}{r.command}</strong>
            <span className="muted">
              {r.rows ? `${plural(r.total ?? r.rows.length, 'row')}${r.truncated ? `, the first ${r.rows.length.toLocaleString()} shown` : ''}`
                : r.affected !== null && r.affected !== undefined ? `${plural(r.affected, 'row')} changed` : 'Done'}
              {i === out.results.length - 1 && !out.error ? ` · ${out.ms.toLocaleString()} ms` : ''}
            </span>
            <span className="page-spacer" />
            {r.rows && r.rows.length > 0 && <Button size="s" variant="ghost" icon={<Download size={13} />} onClick={() => download(`result-${i + 1}.csv`, csvOf(r.columns, r.rows!), 'text/csv')}>CSV</Button>}
          </header>
          {r.rows && (r.rows.length ? <Grid label={`Result ${i + 1}`} columns={r.columns} rows={r.rows} maxHeight="28rem" /> : <p className="faint">No rows.</p>)}
        </section>
      ))}
      {out.error && <p className="notice red" role="alert"><TriangleAlert size={15} /><span>{out.error.message}{out.error.code ? <span className="faint"> ({out.error.code})</span> : null}</span></p>}
    </div>
  )
}

