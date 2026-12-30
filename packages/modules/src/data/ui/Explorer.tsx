import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Copy, Database, DatabaseBackup, Download, Eye, FileCode2, Gauge, Layers, MoreHorizontal, Pencil, Plus, RefreshCw, Rows3, Table2, TableProperties, Trash2 } from 'lucide-react'
import { db, type DbDatabase, type DbServer, type DbTable, type TableRef } from '@devflow/core/databases/client'
import { confirmAction, openForm } from '@devflow/kit/forms/FormDialog'
import { href, navigate, setParams, useRoute } from '@devflow/kit/routing/router'
import { fileSize, plural } from '@devflow/kit/data/format'
import { Ghost, Button, DataTable, Fold, FoldToggle, IconButton, Menu, Pill, SearchField, cx, type TableColumn } from '@devflow/ui'
import { backUp } from './backup'
import { Tree, Reveal, TreeGhost } from './Pane'
import { change, count } from '@devflow/kit/computer/shared'
import { isPg, tableName } from './sql'
import { tableChange } from './Structure'
import { usePlace } from './Place'

/* ── The tree on the left ── */

/** What a database holds, folding out under it. While it folds away it keeps what it showed, though another one is open by then. */
function Branch({ open, id, children }: { open: boolean; id: string; children: React.ReactNode }) {
  const shown = useRef<React.ReactNode>(null)
  if (open) shown.current = children
  return <Fold open={open} id={id}>{shown.current}</Fold>
}

/** `failed`: the server can't be connected to. `unread`: the open database's tables can't be read. Neither is still loading. */
export function Explorer({ server, databases, tables, unread, create, database, table, schema, system, setSystem }: {
  server: DbServer; databases?: DbDatabase[]; tables?: DbTable[]; unread?: boolean; /** Makes a new database. */ create?: () => void; database: string | null; table: string | null; schema: string | null; system: boolean; setSystem: (on: boolean) => void
}) {
  const { params } = useRoute()
  const ids = React.useId()
  const [find, setFind] = useState('')
  /** The open database is folded shut, until something else is opened or looked for. */
  const [shut, setShut] = useState(false)
  useEffect(() => setShut(false), [database, table])
  const thing = server.engine === 'mongodb' ? 'collection' : 'table'
  const words = find.trim().toLowerCase()
  const { path, only } = usePlace(server)
  const shownDbs = (databases ?? []).filter(d => (only ? only.includes(d.name) : system || !d.system || d.name === database) && (!words || d.name.toLowerCase().includes(words) || d.name === database))
  const shownTables = (tables ?? []).filter(t => !words || tableName(t).toLowerCase().includes(words))
  const hidden = only ? 0 : (databases ?? []).filter(d => d.system).length
  const link = (to: Record<string, string | null>) => href(path, to)
  return (
    <Tree label="Databases"
      head={<><SearchField value={find} onChange={v => { setFind(v); setShut(false) }} placeholder={database ? `Find a ${thing}…` : 'Find a database…'} aria-label={`Find a database or ${thing}`} size="s" />
        {server.engine !== 'sqlite' && !only && <div className="dbx-row">
          <a className={cx('dbx-item', !database && 'current')} aria-current={!database ? 'page' : undefined} href={href(path)}><Layers size={14} aria-hidden="true" /><span className="dbx-name">All databases</span></a>
          {create && <IconButton small label="New database" className="dbx-new" onClick={create}><Plus size={14} /></IconButton>}
        </div>}</>}
      foot={hidden > 0 && <button type="button" className="dbx-system" onClick={() => setSystem(!system)}>{system ? 'Hide' : 'Show'} {plural(hidden, 'system database')}</button>}>
      <Ghost quiet on={!databases}>{!databases ? <TreeGhost rows={4} /> : <><ul className="dbx-list">
        {shownDbs.map(d => {
          const chosen = d.name === database, open = chosen && !shut, id = `${ids}-${d.name}`
          const toggle = () => (chosen ? setShut(!shut) : navigate(path, { db: d.name }))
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
      </ul><Reveal at={tables && `${database}.${schema}.${table}`} /></>}</Ghost>
    </Tree>
  )
}

/* ── A server's databases ── */

export function DatabaseList({ server, databases, loading, open }: { server: DbServer; databases?: DbDatabase[]; loading: boolean; open: (name: string) => void }) {
  const { path } = usePlace(server)
  const columns = useMemo<TableColumn<DbDatabase>[]>(() => [
    { id: 'name', header: 'Database', hideable: false, card: 'title', sortValue: d => d.name, cell: d => <a className="cell-open" href={href(path, { db: d.name })}><Database size={15} className="faint" /><span>{d.name}</span>{d.system && <Pill outline>System</Pill>}</a> },
    ...(isPg(server) ? [] : [{ id: 'tables', header: 'Tables', width: '7rem', align: 'end' as const, card: 'meta' as const, sortValue: (d: DbDatabase) => d.tables, cardCell: (d: DbDatabase) => d.tables !== null && plural(d.tables, 'table'), cell: (d: DbDatabase) => count(d.tables) }]),
    { id: 'size', header: 'Size', width: '7rem', align: 'end', card: 'meta', sortValue: d => d.size, cardCell: d => d.size !== null && fileSize(d.size), cell: d => (d.size === null ? <span className="faint">—</span> : fileSize(d.size)) },
    { id: 'encoding', header: 'Encoding', width: '8rem', card: 'meta', sortValue: d => d.encoding, cell: d => <span className="muted">{d.encoding ?? '—'}</span> },
  ], [server, path])
  return (
    <DataTable label="Databases" noun={['database', 'databases']} data={databases ?? []} loading={loading && !databases} columns={columns} getRowId={d => d.name}
        onRowOpen={d => open(d.name)} searchable={false} persistKey="db-databases" cards={false}
        defaultState={{ pageSize: 50 }}
        actions={!server.readOnly && <Button size="s" icon={<Plus size={13} />} onClick={() => newDatabase(server, open)}>New database</Button>}
        rowActions={d => <Menu label={`Actions for ${d.name}`} placement="bottom-end" onPick={(v: string) => (v === 'open' ? open(d.name) : v === 'backup' ? backUp(server, d.name) : dropDatabase(server, d.name))}
          items={[{ value: 'open', label: 'Open', icon: <Database size={14} /> }, { value: 'backup', label: 'Back up…', icon: <DatabaseBackup size={14} /> }, ...(server.readOnly ? [] : ['divider' as const, { value: 'drop', label: 'Drop database…', icon: <Trash2 size={14} />, danger: true, disabled: d.system }])]}
          trigger={p => <IconButton small label={`Actions for ${d.name}`} {...p}><MoreHorizontal size={15} /></IconButton>} />}
        empty={{ art: 'repo', title: 'No databases yet', body: 'Create the first one.', action: <Button icon={<Plus size={14} />} onClick={() => newDatabase(server, open)}>New database</Button> }} />
  )
}

export function newDatabase(server: DbServer, then?: (name: string) => void) {
  openForm({
    title: 'New database', icon: <Database size={16} />, submitLabel: 'Create database',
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
    description: 'Every table in it is deleted for good. Type its name to confirm.',
    fields: [{ key: 'name', label: 'Name of the database', required: true, placeholder: name }],
    onSubmit: async ({ name: typed }) => {
      if (typed !== name) return 'That isn’t the database’s name.'
      if (!(await change(() => db.dropDatabase(server, name), `Dropped ${name}`))) return 'It wasn’t dropped.'
      then?.()
    },
  })
}

/* ── A database's tables ── */

export const tableItems = (server: DbServer, kind: 'table' | 'view') => [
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

export function tableAction(server: DbServer, database: string, t: TableRef & { kind: 'table' | 'view' }, what: string, gone?: () => void, moved?: (name: string) => void) {
  const name = tableName({ schema: t.schema, name: t.table })
  if (what === 'empty') confirmAction(`Empty “${name}”?`, 'Every row is deleted for good. The table stays.', 'Empty table', () => change(() => db.emptyTable(server, database, t), `Emptied ${name}`))
  else if (what === 'drop') confirmAction(`Drop “${name}”?`, 'Everything in it is deleted for good.', t.kind === 'view' ? 'Drop view' : 'Drop table', async () => { if (await change(() => db.dropTable(server, database, { ...t, view: t.kind === 'view' }), `Dropped ${name}`)) gone?.() })
  else if (what === 'backup') backUp(server, database, { schema: t.schema, table: t.table })
  else if (['rename', 'duplicate', 'analyze', 'vacuum'].includes(what)) tableChange(server, database, { schema: t.schema, table: t.table }, what, moved)
  else setParams({ tab: what === 'data' ? null : what })
}

export function TableList({ server, database, tables, loading, error, open, newTable: onNew }: {
  server: DbServer; database: string; tables?: DbTable[]; loading: boolean; error?: string
  open: (t: DbTable, tab?: string) => void; newTable: () => void
}) {
  const { path } = usePlace(server)
  const schemas = [...new Set((tables ?? []).map(t => t.schema).filter(Boolean))] as string[]
  const views = !!tables?.some(t => t.kind === 'view')
  const columns = useMemo<TableColumn<DbTable>[]>(() => [
    { id: 'name', header: 'Name', hideable: false, card: 'title', sortValue: t => t.name, cell: t => {
      const Icon = t.kind === 'view' ? Eye : Table2
      return <a className="cell-open" href={href(path, { db: database, schema: t.schema, table: t.name })}><Icon size={15} className="faint" /><span>{t.name}</span></a>
    } },
    ...(schemas.length > 1 ? [{ id: 'schema', header: 'Schema', width: '8rem', card: 'subtitle' as const, sortValue: (t: DbTable) => t.schema, cell: (t: DbTable) => <span className="muted">{t.schema}</span> }] : []),
    ...(views ? [{ id: 'kind', header: 'Kind', width: '6rem', card: 'meta' as const, sortValue: (t: DbTable) => t.kind, cell: (t: DbTable) => <span className="muted">{t.kind === 'view' ? 'View' : 'Table'}</span> }] : []),
    { id: 'rows', header: 'Rows', width: '7rem', align: 'end', card: 'meta', sortValue: t => t.rows, cardCell: t => t.rows !== null && `${t.rows.toLocaleString()} rows`, cell: t => (t.rows === null ? <span className="faint">—</span> : <span title="The server’s estimate">{t.rows.toLocaleString()}</span>) },
    { id: 'size', header: 'Size', width: '7rem', align: 'end', card: 'meta', sortValue: t => t.size, cardCell: t => !!t.size && fileSize(t.size), cell: t => (t.size ? fileSize(t.size) : <span className="faint">—</span>) },
    { id: 'comment', header: 'Comment', card: 'plain', hiddenByDefault: true, sortValue: t => t.comment, cell: t => <span className="muted">{t.comment}</span> },
  ], [server, path, database, schemas.length, views])
  return (
    <DataTable label={`Tables in ${database}`} noun={['table', 'tables']} data={tables ?? []} loading={loading && !tables} error={error} columns={columns} getRowId={t => `${t.schema}.${t.name}`}
      onRowOpen={t => open(t)} searchable={false} persistKey="db-tables" cards={false}
      filters={[...(schemas.length > 1 ? [{ id: 'schema', label: 'Schema', options: schemas.map(s => ({ value: s, label: s })), value: (t: DbTable) => t.schema }] : [])]}
      defaultState={{ pageSize: 50 }}
      actions={!server.readOnly && <Button size="s" icon={<Plus size={13} />} onClick={onNew}>New table</Button>}
      rowActions={t => <Menu label={`Actions for ${t.name}`} placement="bottom-end" onPick={(v: string) => (!['data', 'structure', 'sql'].includes(v) ? tableAction(server, database, { schema: t.schema, table: t.name, kind: t.kind }, v) : open(t, v === 'data' ? undefined : v))}
        items={tableItems(server, t.kind)} trigger={p => <IconButton small label={`Actions for ${t.name}`} {...p}><MoreHorizontal size={15} /></IconButton>} />}
      empty={{ art: 'repo', title: 'No tables yet', body: 'Create the first one.', action: !server.readOnly && <Button variant="primary" icon={<Plus size={14} />} onClick={onNew}>New table</Button> }} />
  )
}
