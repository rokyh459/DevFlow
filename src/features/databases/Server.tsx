import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity, Copy, Database, DatabaseBackup, Download, Eye, FileCode2, FileUp, FolderPlus, Gauge, KeyRound, Layers, MoreHorizontal, Pencil, Plus, RefreshCw, Rows3,
  Table2, TableProperties, Trash2, Unplug,
} from 'lucide-react'
import { ENGINES, db, type DbDatabase, type DbServer, type DbTable, type TableRef } from '../../core/databases/client'
import { confirmAction, openForm } from '../../app/FormDialog'
import { Page } from '../../app/Shell'
import { href, navigate, setParams, useRoute } from '../../app/router'
import { useCommands } from '../../app/shortcuts'
import { useUi } from '../../app/state'
import { fileSize, plural } from '../../app/format'
import { Ghost, Button, DataTable, Fold, FoldToggle, IconButton, Menu, Pill, SearchField, Segmented, cx, type TableColumn } from '../../ui'
import { backUp, restore } from './backup'
import { openCredentials } from './Credentials'
import { Later, Pane, PaneHead, Tree, Reveal, TreeGhost } from './Pane'
import { RowsView } from './Rows'
import { openServerForm } from './ServerForm'
import { Unreachable } from './Unreachable'
import { ActivityView, ObjectsView, UsersView } from './ServerTabs'
import { alter, change, count, refreshDb, serverPath, useLoad } from './shared'
import { isPg, quote, tableName } from './sql'
import { newView, openNewTable, StructureView, tableChange } from './Structure'

/** Loaded when first opened: the editor and the diagram are the big parts of this page. */
const SqlConsole = React.lazy(() => import('./SqlConsole').then(m => ({ default: m.SqlConsole })))
const Diagram = React.lazy(() => import('./diagram/Diagram').then(m => ({ default: m.Diagram })))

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
  const go = (to: { db?: string | null; schema?: string | null; table?: string | null; tab?: string | null }) => navigate(serverPath(server), to)

  const makeTable = () => openNewTable(server, database!, [...new Set((tables.data ?? []).map(t => t.schema).filter(Boolean))] as string[], t => go({ db: database, schema: t.schema, table: t.table, tab: 'structure' }))
  useCommands({ 'data.refresh': refreshDb, 'data.table': !!database && !server.readOnly && makeTable, 'data.database': !sqlite && !server.readOnly && (() => pickServer('new-db')) })

  const pickServer = (what: string) => {
    if (what === 'edit') openServerForm({ server })
    if (what === 'credentials') openCredentials(server, database)
    if (what === 'new-db') newDatabase(server, name => go({ db: name }))
    if (what === 'activity') go({ tab: 'activity' })
    if (what === 'disconnect') void db.disconnect(server).then(() => useUi.getState().toast({ text: 'Disconnected. DevFlow connects again when you open something.' }))
  }

  let main: React.ReactNode
  if (dbs.error) {
    main = <div className="dbx-pane"><Unreachable server={server} title="Can’t connect to this server" error={dbs.error.message} loading={dbs.loading} reload={dbs.reload} /></div>
  } else if (!database) {
    const view = tab === 'activity' || tab === 'users' ? tab : 'databases'
    main = (
      <Pane>
        <PaneHead icon={<Database size={16} />} title={view === 'databases' ? 'Databases' : view === 'users' ? 'Users' : 'Activity'}
          views={<Segmented size="s" label="View" value={view} onChange={v => setParams({ tab: v === 'databases' ? null : v })} options={[{ value: 'databases', label: 'Databases' }, { value: 'activity', label: 'Activity' }, { value: 'users', label: 'Users' }]} />} />
        {view === 'activity' ? <ActivityView server={server} /> : view === 'users' ? <UsersView server={server} />
          : <DatabaseList server={server} databases={dbs.data?.filter(d => system || !d.system)} loading={dbs.loading} open={name => go({ db: name })} />}
      </Pane>
    )
  } else if (!table) {
    const view = tab === 'sql' || tab === 'diagram' || tab === 'objects' ? tab : 'tables'
    const make = makeTable
    main = (
      <Pane>
        <PaneHead icon={<Database size={16} />} title={sqlite ? server.name : database} sub={tables.data ? plural(tables.data.length, 'table') : undefined}
          views={<Segmented size="s" label="View" value={view} onChange={v => setParams({ tab: v === 'tables' ? null : v })} options={[{ value: 'tables', label: 'Tables' }, { value: 'diagram', label: 'Diagram' }, { value: 'sql', label: 'SQL' }, { value: 'objects', label: 'Code' }]} />}
          actions={<Menu label={`Actions for ${database}`} placement="bottom-end" onPick={(v: string) => {
            if (v === 'new-table') make()
            if (v === 'new-view') newView(server, database, t => go({ db: database, schema: t.schema, table: t.table }))
            if (v === 'new-schema') openForm({ title: 'New schema', icon: <FolderPlus size={16} />, submitLabel: 'Create schema', fields: [{ key: 'name', label: 'Name', required: true }], onSubmit: ({ name }) => alter(server, database, { action: 'createSchema', name }, `Created ${name}`) })
            if (v === 'backup') backUp(server, database)
            if (v === 'restore') restore(server, database)
            if (v === 'drop') dropDatabase(server, database, () => go({}))
          }}
            items={[
              ...(server.readOnly ? [] : [{ value: 'new-table', label: 'New table…', icon: <Plus size={14} /> }, { value: 'new-view', label: 'New view…', icon: <Eye size={14} /> }, ...(isPg(server) ? [{ value: 'new-schema', label: 'New schema…', icon: <FolderPlus size={14} /> }] : []), 'divider' as const]),
              { value: 'backup', label: 'Back up…', icon: <DatabaseBackup size={14} /> },
              ...(server.readOnly ? [] : [{ value: 'restore', label: 'Restore from a file…', icon: <FileUp size={14} /> }, ...(sqlite ? [] : ['divider' as const, { value: 'drop', label: 'Drop database…', icon: <Trash2 size={14} />, danger: true }])]),
            ]}
            trigger={p => <IconButton small label={`Actions for ${database}`} {...p}><MoreHorizontal size={15} /></IconButton>} />} />
        {view === 'sql' ? <Later><SqlConsole key={database} server={server} database={database} /></Later>
          : view === 'diagram' ? <Later><Diagram key={database} server={server} database={database} open={t => go({ db: database, schema: t.schema, table: t.table })} /></Later>
            : view === 'objects' ? <ObjectsView server={server} database={database} />
              : <TableList server={server} database={database} tables={tables.data} loading={tables.loading} error={tables.error?.message}
                open={(t, to) => go({ db: database, schema: t.schema, table: t.name, tab: to ?? null })} newTable={make} />}
      </Pane>
    )
  } else {
    const t: TableRef = { schema: schema ?? (isPg(server) ? 'public' : null), table }
    const view = tab === 'structure' || tab === 'sql' ? tab : 'data'
    const kind = current?.kind ?? 'table'
    main = (
      <Pane>
        <PaneHead icon={kind === 'view' ? <Eye size={16} /> : <Table2 size={16} />} title={tableName({ schema: t.schema, name: table })}
          sub={<>{kind === 'view' && <Pill outline>View</Pill>}{current && <span>{current.rows === null ? '' : `${current.rows.toLocaleString()} rows`}{current.size ? ` · ${fileSize(current.size)}` : ''}</span>}</>}
          views={<Segmented size="s" label="View" value={view} onChange={v => setParams({ tab: v === 'data' ? null : v })}
            options={[{ value: 'data', label: 'Data' }, { value: 'structure', label: 'Structure' }, { value: 'sql', label: 'SQL' }]} />}
          actions={<Menu label={`Actions for ${table}`} placement="bottom-end" onPick={(v: string) => tableAction(server, database, { ...t, kind }, v, () => go({ db: database }), name => go({ db: database, schema: t.schema, table: name }))}
            items={tableItems(server, kind)} trigger={p => <IconButton small label={`Actions for ${table}`} {...p}><MoreHorizontal size={15} /></IconButton>} />} />
        {view === 'structure' ? <StructureView server={server} database={database} t={t} view={kind === 'view'} />
          : view === 'sql' ? <Later><SqlConsole key={`${database}:${table}`} server={server} database={database} start={`SELECT * FROM ${quote(server, t)} LIMIT 100;`} /></Later>
            : <RowsView key={`${database}:${t.schema}:${table}:${params.get('col')}:${params.get('val')}`} server={server} database={database} t={t} estimate={current?.rows ?? null} editable={kind === 'table'} />}
      </Pane>
    )
  }

  return (
    <Page title={server.name} crumbs={[{ label: 'Databases', href: href('databases') }]}
      meta={<span className="db-meta">{ENGINES[server.engine].label} · {server.host}{!sqlite && ':' + server.port}{server.readOnly && ' · read-only'}</span>}
      actions={<>
        <IconButton small label="Read again" onClick={refreshDb}><RefreshCw size={15} className={dbs.loading || tables.loading ? 'spin' : undefined} /></IconButton>
        <Button size="s" variant="ghost" icon={<KeyRound size={14} />} onClick={() => openCredentials(server, sqlite ? null : database)}>Credentials</Button>
        <Menu label="Server actions" placement="bottom-end" onPick={pickServer}
          items={[...(sqlite || server.readOnly ? [] : [{ value: 'new-db', label: 'New database…', icon: <Plus size={14} /> }]), ...(sqlite ? [] : [{ value: 'activity', label: 'Activity', icon: <Activity size={14} /> }]), { value: 'edit', label: 'Edit connection', icon: <Pencil size={14} /> }, 'divider', { value: 'disconnect', label: 'Disconnect', icon: <Unplug size={14} /> }]}
          trigger={p => <IconButton small label="Server actions" {...p}><MoreHorizontal size={15} /></IconButton>} />
      </>}>
      <div className="dbx-frame"><div className="dbx">
        <Explorer server={server} databases={dbs.data} tables={tables.data} failed={!!dbs.error} create={sqlite || server.readOnly ? undefined : () => newDatabase(server, name => go({ db: name }))} unread={!!tables.error} database={database} table={table} schema={schema} system={system} setSystem={setSystem} />
        <section className="dbx-main" aria-label="Open database">{main}</section>
      </div></div>
    </Page>
  )
}

/* ── The tree on the left ── */

/** What a database holds, folding out under it. While it folds away it keeps what it showed, though another one is open by then. */
function Branch({ open, id, children }: { open: boolean; id: string; children: React.ReactNode }) {
  const shown = useRef<React.ReactNode>(null)
  if (open) shown.current = children
  return <Fold open={open} id={id}>{shown.current}</Fold>
}

/** `failed`: the server can't be connected to. `unread`: the open database's tables can't be read. Neither is still loading. */
export function Explorer({ server, databases, tables, failed, unread, create, database, table, schema, system, setSystem }: {
  server: DbServer; databases?: DbDatabase[]; tables?: DbTable[]; failed?: boolean; unread?: boolean; /** Makes a new database. */ create?: () => void; database: string | null; table: string | null; schema: string | null; system: boolean; setSystem: (on: boolean) => void
}) {
  const { params } = useRoute()
  const ids = React.useId()
  const [find, setFind] = useState('')
  /** The open database is folded shut, until something else is opened or looked for. */
  const [shut, setShut] = useState(false)
  useEffect(() => setShut(false), [database, table])
  const thing = server.engine === 'mongodb' ? 'collection' : 'table'
  const words = find.trim().toLowerCase()
  const shownDbs = (databases ?? []).filter(d => (system || !d.system || d.name === database) && (!words || d.name.toLowerCase().includes(words) || d.name === database))
  const shownTables = (tables ?? []).filter(t => !words || tableName(t).toLowerCase().includes(words))
  const hidden = (databases ?? []).filter(d => d.system).length
  const link = (to: Record<string, string | null>) => href(serverPath(server), to)
  return (
    <Tree label="Databases"
      head={!failed && <><SearchField value={find} onChange={v => { setFind(v); setShut(false) }} placeholder={database ? `Find a ${thing}…` : 'Find a database…'} aria-label={`Find a database or ${thing}`} size="s" />
        {server.engine !== 'sqlite' && <div className="dbx-row">
          <a className={cx('dbx-item', !database && 'current')} aria-current={!database ? 'page' : undefined} href={href(serverPath(server))}><Layers size={14} aria-hidden="true" /><span className="dbx-name">All databases</span></a>
          {create && <IconButton small label="New database" className="dbx-new" onClick={create}><Plus size={14} /></IconButton>}
        </div>}</>}
      foot={hidden > 0 && <button type="button" className="dbx-system" onClick={() => setSystem(!system)}>{system ? 'Hide' : 'Show'} {plural(hidden, 'system database')}</button>}>
      {failed ? <p className="dbx-none">Not connected</p> : <Ghost quiet on={!databases}>{!databases ? <TreeGhost rows={4} /> : <><ul className="dbx-list">
        {shownDbs.map(d => {
          const chosen = d.name === database, open = chosen && !shut, id = `${ids}-${d.name}`
          const toggle = () => (chosen ? setShut(!shut) : navigate(serverPath(server), { db: d.name }))
          return (
            <li key={d.name}>
              <div className="dbx-row">
              <a className={cx('dbx-item', chosen && 'chosen', chosen && !table && 'current')} aria-current={chosen && !table ? 'page' : undefined} href={link({ db: d.name })}
                onClick={e => { if (chosen && !table && !params.get('tab') && !e.metaKey && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); toggle() } }}>
                <Database size={14} aria-hidden="true" /><span className="dbx-name">{d.name}</span>
                {d.tables !== null && <span className="dbx-count">{d.tables}</span>}
              </a>
              <FoldToggle open={open} onToggle={toggle} controls={id} label={`${open ? 'Collapse' : 'Expand'} ${d.name}`} />
              </div>
              <Branch open={open} id={id}>{unread && !tables ? <p className="dbx-none dbx-sub">Couldn’t be read</p> : <Ghost quiet on={!tables}>{!tables ? <TreeGhost className="dbx-sub" icon={false} rows={Math.min(d.tables || 5, 14)} /> : (
                <ul className="dbx-sub">
                  {!shownTables.length && <li className="dbx-none">{words ? `No ${thing} matches` : `No ${thing}s`}</li>}
                  {shownTables.map(t => {
                    const here = t.name === table && (t.schema ?? null) === (schema ?? (isPg(server) ? 'public' : null))
                    return (
                      <li key={`${t.schema}.${t.name}`}>
                        <a className={cx('dbx-item', here && 'current')} aria-current={here ? 'page' : undefined} href={link({ db: d.name, schema: t.schema, table: t.name })}>
                          <span className="dbx-name">{tableName(t)}</span>{t.kind === 'view' && <Eye size={13} className="faint" aria-label="View" />}
                        </a>
                      </li>
                    )
                  })}
                </ul>
              )}</Ghost>}</Branch>
            </li>
          )
        })}
      </ul><Reveal at={tables && `${database}.${schema}.${table}`} /></>}</Ghost>}
    </Tree>
  )
}

/* ── A server's databases ── */

function DatabaseList({ server, databases, loading, open }: { server: DbServer; databases?: DbDatabase[]; loading: boolean; open: (name: string) => void }) {
  const columns = useMemo<TableColumn<DbDatabase>[]>(() => [
    { id: 'name', header: 'Database', hideable: false, card: 'title', sortValue: d => d.name, cell: d => <a className="cell-open" href={href(serverPath(server), { db: d.name })}><Database size={15} className="faint" /><span>{d.name}</span>{d.system && <Pill outline>System</Pill>}</a> },
    ...(isPg(server) ? [] : [{ id: 'tables', header: 'Tables', width: '7rem', align: 'end' as const, card: 'meta' as const, sortValue: (d: DbDatabase) => d.tables, cardCell: (d: DbDatabase) => d.tables !== null && plural(d.tables, 'table'), cell: (d: DbDatabase) => count(d.tables) }]),
    { id: 'size', header: 'Size', width: '7rem', align: 'end', card: 'meta', sortValue: d => d.size, cardCell: d => d.size !== null && fileSize(d.size), cell: d => (d.size === null ? <span className="faint">—</span> : fileSize(d.size)) },
    { id: 'encoding', header: 'Encoding', width: '8rem', card: 'meta', sortValue: d => d.encoding, cell: d => <span className="muted">{d.encoding ?? '—'}</span> },
  ], [server])
  return (
    <DataTable label="Databases" noun={['database', 'databases']} data={databases ?? []} loading={loading && !databases} columns={columns} getRowId={d => d.name}
        onRowOpen={d => open(d.name)} searchable={false} persistKey="db-databases" cards={false}
        defaultState={{ pageSize: 50 }}
        actions={!server.readOnly && <Button size="s" icon={<Plus size={13} />} onClick={() => newDatabase(server, open)}>New database</Button>}
        rowActions={d => <Menu label={`Actions for ${d.name}`} placement="bottom-end" onPick={(v: string) => (v === 'open' ? open(d.name) : v === 'backup' ? backUp(server, d.name) : dropDatabase(server, d.name))}
          items={[{ value: 'open', label: 'Open', icon: <Database size={14} /> }, { value: 'backup', label: 'Back up…', icon: <DatabaseBackup size={14} /> }, ...(server.readOnly ? [] : ['divider' as const, { value: 'drop', label: 'Drop database…', icon: <Trash2 size={14} />, danger: true, disabled: d.system }])]}
          trigger={p => <IconButton small label={`Actions for ${d.name}`} {...p}><MoreHorizontal size={15} /></IconButton>} />}
        empty={{ art: 'repo', title: 'No databases yet', body: 'Make the first one: it takes a name.', action: <Button icon={<Plus size={14} />} onClick={() => newDatabase(server, open)}>New database</Button> }} />
  )
}

function newDatabase(server: DbServer, then?: (name: string) => void) {
  openForm({
    title: 'New database', icon: <Database size={16} />, submitLabel: 'Create database',
    description: isPg(server) ? undefined : 'Made with utf8mb4, so it holds any text, emoji included.',
    fields: [{ key: 'name', label: 'Name', required: true, placeholder: 'my_app' }],
    onSubmit: async ({ name }) => {
      if (!(await change(() => db.createDatabase(server, name), `Created ${name}`))) return 'It wasn’t created.'
      then?.(name)
    },
  })
}

export function dropDatabase(server: DbServer, name: string, then?: () => void) {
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

const tableItems = (server: DbServer, kind: 'table' | 'view') => [
  { value: 'data', label: 'Browse rows', icon: <Rows3 size={14} /> },
  { value: 'structure', label: 'Structure', icon: <TableProperties size={14} /> },
  { value: 'sql', label: 'Query in SQL', icon: <FileCode2 size={14} /> },
  ...(kind === 'table' && server.engine !== 'sqlite' ? [{ value: 'backup', label: 'Back up…', icon: <Download size={14} /> }] : []),
  ...(server.readOnly ? [] : [
    'divider' as const,
    ...(kind === 'table' ? [
      { value: 'rename', label: 'Rename…', icon: <Pencil size={14} /> }, { value: 'duplicate', label: 'Copy table…', icon: <Copy size={14} /> },
      { value: 'analyze', label: 'Update statistics', icon: <Gauge size={14} /> }, { value: 'vacuum', label: ['mysql', 'mariadb'].includes(server.engine) ? 'Optimize' : 'Vacuum', icon: <RefreshCw size={14} /> },
      'divider' as const, { value: 'empty', label: 'Empty table…', icon: <Trash2 size={14} />, danger: true }] : []),
    { value: 'drop', label: kind === 'view' ? 'Drop view…' : 'Drop table…', icon: <Trash2 size={14} />, danger: true },
  ]),
]

function tableAction(server: DbServer, database: string, t: TableRef & { kind: 'table' | 'view' }, what: string, gone?: () => void, moved?: (name: string) => void) {
  const name = tableName({ schema: t.schema, name: t.table })
  if (what === 'empty') confirmAction(`Empty “${name}”?`, 'Every row in it is deleted, for good. The table and its columns stay.', 'Empty table', () => change(() => db.emptyTable(server, database, t), `Emptied ${name}`))
  else if (what === 'drop') confirmAction(`Drop “${name}”?`, `The ${t.kind} is deleted with everything in it, for good. There is no undo.`, t.kind === 'view' ? 'Drop view' : 'Drop table', async () => { if (await change(() => db.dropTable(server, database, { ...t, view: t.kind === 'view' }), `Dropped ${name}`)) gone?.() })
  else if (what === 'backup') backUp(server, database, { schema: t.schema, table: t.table })
  else if (['rename', 'duplicate', 'analyze', 'vacuum'].includes(what)) tableChange(server, database, { schema: t.schema, table: t.table }, what, moved)
  else setParams({ tab: what === 'data' ? null : what })
}

function TableList({ server, database, tables, loading, error, open, newTable: onNew }: {
  server: DbServer; database: string; tables?: DbTable[]; loading: boolean; error?: string
  open: (t: DbTable, tab?: string) => void; newTable: () => void
}) {
  const schemas = [...new Set((tables ?? []).map(t => t.schema).filter(Boolean))] as string[]
  const views = !!tables?.some(t => t.kind === 'view')
  const columns = useMemo<TableColumn<DbTable>[]>(() => [
    { id: 'name', header: 'Name', hideable: false, card: 'title', sortValue: t => t.name, cell: t => {
      const Icon = t.kind === 'view' ? Eye : Table2
      return <a className="cell-open" href={href(serverPath(server), { db: database, schema: t.schema, table: t.name })}><Icon size={15} className="faint" /><span>{t.name}</span></a>
    } },
    ...(schemas.length > 1 ? [{ id: 'schema', header: 'Schema', width: '8rem', card: 'subtitle' as const, sortValue: (t: DbTable) => t.schema, cell: (t: DbTable) => <span className="muted">{t.schema}</span> }] : []),
    ...(views ? [{ id: 'kind', header: 'Kind', width: '6rem', card: 'meta' as const, sortValue: (t: DbTable) => t.kind, cell: (t: DbTable) => <span className="muted">{t.kind === 'view' ? 'View' : 'Table'}</span> }] : []),
    { id: 'rows', header: 'Rows', width: '7rem', align: 'end', card: 'meta', sortValue: t => t.rows, cardCell: t => t.rows !== null && `${t.rows.toLocaleString()} rows`, cell: t => (t.rows === null ? <span className="faint">—</span> : <span title="The server’s estimate">{t.rows.toLocaleString()}</span>) },
    { id: 'size', header: 'Size', width: '7rem', align: 'end', card: 'meta', sortValue: t => t.size, cardCell: t => !!t.size && fileSize(t.size), cell: t => (t.size ? fileSize(t.size) : <span className="faint">—</span>) },
    { id: 'comment', header: 'Comment', card: 'plain', hiddenByDefault: true, sortValue: t => t.comment, cell: t => <span className="muted">{t.comment}</span> },
  ], [server, database, schemas.length, views])
  return (
    <DataTable label={`Tables in ${database}`} noun={['table', 'tables']} data={tables ?? []} loading={loading && !tables} error={error} columns={columns} getRowId={t => `${t.schema}.${t.name}`}
      onRowOpen={t => open(t)} searchable={false} persistKey="db-tables" cards={false}
      filters={[...(schemas.length > 1 ? [{ id: 'schema', label: 'Schema', options: schemas.map(s => ({ value: s, label: s })), value: (t: DbTable) => t.schema }] : [])]}
      defaultState={{ pageSize: 50 }}
      actions={!server.readOnly && <Button size="s" icon={<Plus size={13} />} onClick={onNew}>New table</Button>}
      rowActions={t => <Menu label={`Actions for ${t.name}`} placement="bottom-end" onPick={(v: string) => (!['data', 'structure', 'sql'].includes(v) ? tableAction(server, database, { schema: t.schema, table: t.name, kind: t.kind }, v) : open(t, v === 'data' ? undefined : v))}
        items={tableItems(server, t.kind)} trigger={p => <IconButton small label={`Actions for ${t.name}`} {...p}><MoreHorizontal size={15} /></IconButton>} />}
      empty={{ art: 'repo', title: 'No tables yet', body: 'Make the first one column by column, or run your migrations.', action: !server.readOnly && <Button variant="primary" icon={<Plus size={14} />} onClick={onNew}>New table</Button> }} />
  )
}
