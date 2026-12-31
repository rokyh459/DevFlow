import React, { useState } from 'react'
import { Activity, Database, DatabaseBackup, Eye, FileUp, FolderPlus, KeyRound, MoreHorizontal, Pencil, Plus, RefreshCw, Table2, Trash2, Unplug } from 'lucide-react'
import { ENGINES, db, type DbServer, type TableRef } from '@devflow/core/databases/client'
import { openForm } from '@devflow/kit/forms/FormDialog'
import { navigate, setParams, useRoute } from '@devflow/kit/routing/router'
import { useCommands } from '@devflow/kit/shortcuts/shortcuts'
import { useUi } from '@devflow/kit/data/state'
import { fileSize, plural } from '@devflow/kit/data/format'
import { Button, IconButton, Menu, Pill, Segmented } from '@devflow/ui'
import { backUp, restore } from './backup'
import { openCredentials } from './Credentials'
import { Later, Pane, PaneHead } from './Pane'
import { RowsView } from './Rows'
import { openServerForm } from './ServerForm'
import { Unreachable } from './Unreachable'
import { ActivityView, ObjectsView, UsersView } from './ServerTabs'
import { alter, refreshDb, useLoad } from '@devflow/kit/computer/shared'
import { isPg, quote, tableName } from './sql'
import { newView, openNewTable, StructureView } from './Structure'
import { newDatabase, DatabaseList, dropDatabase, TableList, tableAction, tableItems, Explorer } from './Explorer'
import { ServerFrame, usePlace } from './Place'

/** Loaded when first opened: the editor and the diagram are the big parts of this page. */
const SqlConsole = React.lazy(() => import('./SqlConsole').then(m => ({ default: m.SqlConsole })))
const Diagram = React.lazy(() => import('./Diagram').then(m => ({ default: m.Diagram })))

/** #/databases/<server>?db=&schema=&table=&tab=: the server's databases on the left, what is open on the right. */
export function ServerPage({ server }: { server: DbServer }) {
  const { params } = useRoute()
  const sqlite = server.engine === 'sqlite'
  const { path, only, away } = usePlace(server), asked = params.get('db')
  const database = sqlite ? 'main' : only && !only.includes(asked ?? '') ? only[0] : asked
  const table = params.get('table')
  const schema = params.get('schema')
  const tab = params.get('tab')
  const dbs = useLoad(`dbs:${server.id}:${server.host}:${server.port}:${server.user}:${server.password}`, () => db.databases(server))
  const tables = useLoad(database ? `tables:${server.id}:${database}` : null, () => db.tables(server, database!))
  const current = tables.data?.find(t => t.name === table && (t.schema ?? null) === (schema ?? (isPg(server) ? 'public' : null)))
  // System databases (mysql, information_schema, template1…) stay out of the way until asked for, in the tree and the list alike.
  const [system, setSystem] = useState(false)
  const go = (to: { db?: string | null; schema?: string | null; table?: string | null; tab?: string | null }) => navigate(path, to)

  const makeTable = () => openNewTable(server, database!, [...new Set((tables.data ?? []).map(t => t.schema).filter(Boolean))] as string[], t => go({ db: database, schema: t.schema, table: t.table, tab: 'structure' }))
  useCommands({ 'data.refresh': refreshDb, 'data.table': !!database && !server.readOnly && makeTable, 'data.database': !sqlite && !server.readOnly && !only && (() => pickServer('new-db')) })

  const pickServer = (what: string) => {
    if (what === 'edit') openServerForm({ server })
    if (what === 'credentials') openCredentials(server, database)
    if (what === 'new-db') newDatabase(server, name => go({ db: name }))
    if (what === 'activity') go({ tab: 'activity' })
    if (what === 'disconnect') void db.disconnect(server).then(() => useUi.getState().toast({ text: 'Disconnected.' }))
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
            if (v === 'drop') dropDatabase(server, database, () => navigate(away))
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
    <ServerFrame server={server}
      meta={<>{ENGINES[server.engine].label} · {server.host}{!sqlite && ':' + server.port}{server.readOnly && ' · read-only'}</>}
      actions={<>
        <IconButton small label="Read again" onClick={refreshDb}><RefreshCw size={15} className={dbs.loading || tables.loading ? 'spin' : undefined} /></IconButton>
        <Button size="s" variant="ghost" icon={<KeyRound size={14} />} onClick={() => openCredentials(server, sqlite ? null : database)}>Credentials</Button>
        <Menu label="Server actions" placement="bottom-end" onPick={pickServer}
          items={[...(sqlite || server.readOnly || only ? [] : [{ value: 'new-db', label: 'New database…', icon: <Plus size={14} /> }]), ...(sqlite || only ? [] : [{ value: 'activity', label: 'Activity', icon: <Activity size={14} /> }]), { value: 'edit', label: 'Edit connection', icon: <Pencil size={14} /> }, 'divider', { value: 'disconnect', label: 'Disconnect', icon: <Unplug size={14} /> }]}
          trigger={p => <IconButton small label="Server actions" {...p}><MoreHorizontal size={15} /></IconButton>} />
      </>}>
      <div className="dbx-frame"><div className="dbx" data-alone={!!dbs.error || undefined}>
        {!dbs.error && <Explorer server={server} databases={dbs.data} tables={tables.data} create={sqlite || server.readOnly ? undefined : () => newDatabase(server, name => go({ db: name }))} unread={!!tables.error} database={database} table={table} schema={schema} system={system} setSystem={setSystem} />}
        <section className="dbx-main" aria-label="Open database">{main}</section>
      </div></div>
    </ServerFrame>
  )
}
