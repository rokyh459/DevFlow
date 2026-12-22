import React, { useEffect, useState } from 'react'
import { ArrowRight, Copy, KeyRound, Link2, ListOrdered, Eye, Pencil, Plus, Table2, TableProperties, Trash2, TriangleAlert } from 'lucide-react'
import { db, type Change, type DbServer, type DbStructure, type SchemaTable, type TableRef } from '../../core/databases/client'
import { confirmAction, openForm } from '../../app/FormDialog'
import { href } from '../../app/router'
import { useUi } from '../../app/state'
import { Button, Checkbox, Field, Ghost, IconButton, Input, Pill, Select, WindowForm, openWindow } from '../../ui'
import { alter, serverPath, useLoad } from './shared'
import { isPg, tableName } from './sql'

type Column = DbStructure['columns'][number]
type NewColumn = Pick<Column, 'name' | 'type' | 'nullable' | 'primary' | 'auto'> & { default: string }

const TYPES: Partial<Record<DbServer['engine'], string[]>> = {
  postgres: ['bigint', 'integer', 'smallint', 'numeric(10,2)', 'double precision', 'boolean', 'text', 'varchar(255)', 'uuid', 'timestamptz', 'timestamp', 'date', 'time', 'interval', 'jsonb', 'json', 'bytea', 'text[]', 'inet'],
  mysql: ['bigint unsigned', 'bigint', 'int', 'smallint', 'tinyint(1)', 'decimal(10,2)', 'double', 'varchar(255)', 'char(36)', 'text', 'longtext', 'datetime', 'timestamp', 'date', 'time', 'json', 'blob', "enum('a','b')"],
  sqlite: ['INTEGER', 'TEXT', 'REAL', 'NUMERIC', 'BLOB'],
}
const typesOf = (s: DbServer) => TYPES[s.engine === 'mariadb' ? 'mysql' : s.engine] ?? []
const RULES = ['NO ACTION', 'CASCADE', 'SET NULL', 'RESTRICT']

const TABLE: Pick<DbStructure, 'columns' | 'indexes'> = {
  columns: Array.from({ length: 6 }, (_, i) => ({ name: 'column_name'.slice(i % 5), type: 'varchar(255)', nullable: true, primary: false, auto: false, default: null, comment: '' }) as unknown as DbStructure['columns'][number]).map((c, i) => ({ ...c, name: c.name + i })),
  indexes: [{ name: 'name_of_the_index', primary: false, unique: false, definition: 'CREATE INDEX name ON table (column)' } as unknown as DbStructure['indexes'][number]],
}

/* ── A table's columns, indexes, keys and definition ── */

export function StructureView({ server, database, t, view }: { server: DbServer; database: string; t: TableRef; view: boolean }) {
  const s = useLoad(`structure:${server.id}:${database}:${t.schema}:${t.table}`, () => db.structure(server, database, t))
  const schema = useLoad(`schema:${server.id}:${database}`, () => db.schema(server, database))
  const definition = useLoad(`definition:${server.id}:${database}:${t.schema}:${t.table}`, () => db.definition(server, database, { ...t, view }))
  if (s.error) return <p className="notice red" role="alert"><TriangleAlert size={15} /><span>{s.error.message}</span></p>
  const waiting = !s.data, { columns, indexes } = s.data ?? TABLE
  const writable = !view && !server.readOnly
  const mine = schema.data?.find(x => x.name === t.table && x.schema === t.schema)
  const pointing = (schema.data ?? []).flatMap(x => x.foreignKeys.filter(f => f.table === t.table && (f.schema ?? null) === (t.schema ?? null)).map(f => ({ ...f, from: x })))
  const make = (what: Change, said: string) => alter(server, database, { ...t, ...what }, said)
  const ask = (title: string, text: string, label: string, what: Change, said: string) => confirmAction(title, text, label, async () => { const problem = await make(what, said); if (problem) useUi.getState().toast({ text: problem, tone: 'error' }) })
  const link = (to: { schema: string | null; name: string }) => href(serverPath(server), { db: server.engine === 'sqlite' ? null : database, schema: to.schema, table: to.name, tab: 'structure' })
  return (
    <div className="db-structure">
      <section aria-labelledby="db-cols">
        <header><h3 id="db-cols" className="label">Columns</h3>{writable && <Button size="s" icon={<Plus size={13} />} onClick={() => openColumn(server, database, t)}>Add column</Button>}</header>
        <Ghost quiet on={waiting}><div className="db-grid-wrap">
          <table className="db-table db-struct">
            <thead><tr><th>Name</th><th>Type</th><th>Null</th><th>Default</th><th>Comment</th>{writable && <th><span className="sr-only">Actions</span></th>}</tr></thead>
            <tbody>
              {columns.map(c => (
                <tr key={c.name}>
                  <td><span className="db-colname">{c.primary && <KeyRound size={12} className="db-key" aria-label="Primary key" />}{c.name}</span></td>
                  <td className="mono">{c.type}{c.auto && <Pill tone="accent">auto</Pill>}</td>
                  <td>{c.nullable ? 'Yes' : <span className="faint">No</span>}</td>
                  <td className="mono">{c.default === null ? <span className="faint">—</span> : c.default}</td>
                  <td className="muted">{c.comment}</td>
                  {writable && <td className="db-struct-do">
                    <IconButton small label={`Change ${c.name}`} onClick={() => openColumn(server, database, t, c)}><Pencil size={13} /></IconButton>
                    <IconButton small label={`Drop ${c.name}`} onClick={() => ask(`Drop “${c.name}”?`, 'The column and every value in it are deleted, for good.', 'Drop column', { action: 'dropColumn', name: c.name }, `Dropped ${c.name}`)}><Trash2 size={13} /></IconButton>
                  </td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div></Ghost>
      </section>
      {!view && <section aria-labelledby="db-idx">
        <header><h3 id="db-idx" className="label">Indexes</h3>{writable && <Button size="s" variant="ghost" icon={<Plus size={13} />} onClick={() => openIndex(server, database, t, columns)}>Add index</Button>}</header>
        <Ghost quiet on={waiting}>{!indexes.length ? <p className="muted">No indexes.</p> : (
          <ul className="db-indexes">
            {indexes.map(i => (
              <li key={i.name}><strong>{i.name}</strong>{i.primary ? <Pill tone="accent">Primary</Pill> : i.unique && <Pill outline>Unique</Pill>}
                {writable && !i.primary && <IconButton small label={`Drop ${i.name}`} onClick={() => ask(`Drop “${i.name}”?`, i.unique ? 'Values in these columns will no longer have to be unique.' : 'Queries that use it get slower. The rows stay as they are.', 'Drop index', { action: 'dropIndex', name: i.name, constraint: i.constraint }, `Dropped ${i.name}`)}><Trash2 size={13} /></IconButton>}
                <code>{i.definition}</code></li>
            ))}
          </ul>
        )}</Ghost>
      </section>}
      {!view && <section aria-labelledby="db-fks">
        <header><h3 id="db-fks" className="label">Foreign keys</h3>{writable && server.engine !== 'sqlite' && schema.data && <Button size="s" variant="ghost" icon={<Plus size={13} />} onClick={() => openForeignKey(server, database, t, columns, schema.data!)}>Add foreign key</Button>}</header>
        <Ghost quiet on={!schema.data && !schema.error}>{!mine?.foreignKeys.length && !pointing.length ? <p className="muted">This table isn’t tied to another.</p> : (
          <ul className="db-indexes">
            {mine?.foreignKeys.map(f => (
              <li key={f.name}><strong>{f.columns.join(', ')}</strong><ArrowRight size={13} className="faint" aria-label="points to" /><a href={link({ schema: f.schema, name: f.table })}>{tableName({ schema: f.schema, name: f.table })}.{f.targets.join(', ')}</a>
                {writable && server.engine !== 'sqlite' && <IconButton small label={`Drop ${f.name}`} onClick={() => ask(`Drop “${f.name}”?`, 'Rows here may then point to rows that don’t exist.', 'Drop foreign key', { action: 'dropForeignKey', name: f.name }, `Dropped ${f.name}`)}><Trash2 size={13} /></IconButton>}
                <code>{f.name} · on delete {f.onDelete.toLowerCase()} · on update {f.onUpdate.toLowerCase()}</code></li>
            ))}
            {pointing.map(f => <li key={`${f.from.schema}.${f.from.name}.${f.name}`}><a href={link(f.from)}>{tableName(f.from)}.{f.columns.join(', ')}</a><ArrowRight size={13} className="faint" aria-label="points to" /><strong>{f.targets.join(', ')}</strong></li>)}
          </ul>
        )}</Ghost>
      </section>}
      <section aria-labelledby="db-def">
        <header><h3 id="db-def" className="label">Definition</h3>{definition.data && <Button size="s" variant="ghost" icon={<Copy size={13} />} onClick={() => navigator.clipboard.writeText(definition.data!).then(() => useUi.getState().toast({ text: 'Copied the definition' }))}>Copy</Button>}</header>
        {definition.error ? <p className="muted">{definition.error.message}</p> : <Ghost quiet on={!definition.data}><pre className="db-code">{definition.data ?? 'CREATE TABLE the_table (\n  id integer,\n  name text not null,\n  another_column text\n)'}</pre></Ghost>}
      </section>
    </div>
  )
}

/* ── Forms ── */

/** What a form is about to run, read from the helper as it is filled in, so nothing is a surprise. */
function useSql(server: DbServer, database: string | null, what: Change | null) {
  const [sql, setSql] = useState('')
  const key = JSON.stringify(what)
  useEffect(() => {
    if (!what) return setSql('')
    let live = true
    const timer = setTimeout(() => db.previewChange(server, database, what).then(s => { if (live) setSql(s) }, () => { if (live) setSql('') }), 200)
    return () => { live = false; clearTimeout(timer) }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  return sql
}

/** A window whose fields make one change, with its SQL at the bottom. */
function ChangeWindow({ server, database, title, name, submit, said, what, size, children, onClose, then }: {
  server: DbServer; database: string; title: string; name?: string; submit: string; said: string; what: Change | null; size?: 'l'; children: React.ReactNode; onClose: () => void; then?: () => void
}) {
  const sql = useSql(server, database, what)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!what || busy) return
    setBusy(true)
    const problem = await alter(server, database, what, said)
    setBusy(false)
    setError(problem)
    if (!problem) { onClose(); then?.() }
  }
  return (
    <WindowForm title={title} name={name || title} size={size} onSubmit={save} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" loading={busy} disabled={!what || !sql}>{submit}</Button></>}>
      <div className="form-grid">
        {children}
        {sql && <div className="db-will"><span className="label">Runs</span><pre className="db-code">{sql}</pre></div>}
        {error && <p className="notice red" role="alert"><TriangleAlert size={15} /><span>{error}</span></p>}
      </div>
    </WindowForm>
  )
}

const openColumn = (server: DbServer, database: string, t: TableRef, was?: Column) => openWindow(close => <ColumnForm {...{ server, database, t, was }} onClose={close} />, { icon: <TableProperties size={16} /> })
function ColumnForm({ server, database, t, was, onClose }: { server: DbServer; database: string; t: TableRef; was?: Column; onClose: () => void }) {
  const [v, setV] = useState({ name: was?.name ?? '', type: was?.type ?? typesOf(server)[was ? 0 : 7] ?? 'TEXT', nullable: was?.nullable ?? true, default: was?.default ?? '', comment: was?.comment ?? '' })
  const set = (p: Partial<typeof v>) => setV(x => ({ ...x, ...p }))
  const column = { ...v, auto: was?.auto }
  const changed = !was || v.name !== was.name || v.type !== was.type || v.nullable !== was.nullable || v.default !== (was.default ?? '') || v.comment !== was.comment
  const what = v.name.trim() && v.type.trim() && changed ? { ...t, ...(was ? { action: 'changeColumn', was, column } : { action: 'addColumn', column }) } : null
  return (
    <ChangeWindow {...{ server, database, what, onClose }} title={was ? 'Change column' : `New column in ${t.table}`} name={v.name} submit={was ? 'Change column' : 'Add column'} said={was ? `Changed ${v.name}` : `Added ${v.name}`}>
      <Field label="Name" required className="half"><Input autoFocus value={v.name} spellCheck={false} onChange={e => set({ name: e.target.value })} /></Field>
      <Field label="Type" required className="half"><TypeInput server={server} value={v.type} onChange={type => set({ type })} /></Field>
      <Field label="Default" optional className="half" hint="As SQL: 'text', 0, now()"><Input className="mono-text" value={v.default} spellCheck={false} onChange={e => set({ default: e.target.value })} /></Field>
      {server.engine !== 'sqlite' && <Field label="Comment" optional className="half"><Input value={v.comment} onChange={e => set({ comment: e.target.value })} /></Field>}
      <div><Checkbox checked={v.nullable} onChange={nullable => set({ nullable })} label="May be NULL" /></div>
    </ChangeWindow>
  )
}
function TypeInput({ server, value, onChange, ...rest }: { server: DbServer; value: string; onChange: (v: string) => void; id?: string; 'aria-label'?: string }) {
  const id = `db-types-${server.engine}`
  return <><Input {...rest} className="mono-text" list={id} value={value} spellCheck={false} onChange={e => onChange(e.target.value)} /><datalist id={id}>{typesOf(server).map(x => <option key={x} value={x} />)}</datalist></>
}

/** Columns picked in order, for an index. */
const openIndex = (server: DbServer, database: string, t: TableRef, columns: Column[]) => openWindow(close => <IndexForm {...{ server, database, t, columns }} onClose={close} />, { icon: <ListOrdered size={16} /> })
function IndexForm({ server, database, t, columns, onClose }: { server: DbServer; database: string; t: TableRef; columns: Column[]; onClose: () => void }) {
  const [picked, setPicked] = useState<string[]>([])
  const [typed, setTyped] = useState('')
  const [unique, setUnique] = useState(false)
  const name = typed.trim() || `${t.table}_${picked.join('_')}_${unique ? 'key' : 'idx'}`.slice(0, 60)
  return (
    <ChangeWindow {...{ server, database, onClose }} title={`New index on ${t.table}`} submit="Add index" said={`Added ${name}`} what={picked.length ? { ...t, action: 'addIndex', name, columns: picked, unique } : null}>
      <fieldset className="db-pick-columns"><legend className="field-label">Columns, in the order you pick them</legend>
        {columns.map(c => { const at = picked.indexOf(c.name); return <button key={c.name} type="button" aria-pressed={at >= 0} onClick={() => setPicked(at >= 0 ? picked.filter(p => p !== c.name) : [...picked, c.name])}>{at >= 0 && <b>{at + 1}</b>}{c.name}</button> })}
      </fieldset>
      <Field label="Name" optional><Input value={typed} placeholder={picked.length ? name : ''} spellCheck={false} onChange={e => setTyped(e.target.value)} /></Field>
      <div><Checkbox checked={unique} onChange={setUnique} label="Values must be unique" /></div>
    </ChangeWindow>
  )
}

const openForeignKey = (server: DbServer, database: string, t: TableRef, columns: Column[], tables: SchemaTable[]) => openWindow(close => <ForeignKeyForm {...{ server, database, t, columns, tables }} onClose={close} />, { icon: <Link2 size={16} /> })
function ForeignKeyForm({ server, database, t, columns, tables, onClose }: { server: DbServer; database: string; t: TableRef; columns: Column[]; tables: SchemaTable[]; onClose: () => void }) {
  const [v, setV] = useState({ column: '', table: '', target: '', onDelete: 'NO ACTION', onUpdate: 'NO ACTION' })
  const set = (p: Partial<typeof v>) => setV(x => ({ ...x, ...p }))
  const to = tables.find(x => tableName(x) === v.table)
  const what = v.column && to && v.target ? { action: 'addForeignKey', schema: t.schema, table: t.table, foreign: { schema: to.schema, table: to.name }, name: `${t.table}_${v.column}_fkey`.slice(0, 60), columns: [v.column], targets: [v.target], onDelete: v.onDelete, onUpdate: v.onUpdate } : null
  return (
    <ChangeWindow {...{ server, database, what, onClose }} title={`New foreign key in ${t.table}`} submit="Add foreign key" said="Added the foreign key">
      <Field label="Column" required><Select label="Column" value={v.column} options={columns.map(c => ({ value: c.name, label: c.name }))} placeholder="Choose a column" onChange={c => set({ column: c ?? '' })} /></Field>
      <Field label="Points to" required className="half"><Select label="Table" value={v.table} options={tables.map(x => ({ value: tableName(x), label: tableName(x) }))} placeholder="Choose a table"
        onChange={x => { const next = tables.find(y => tableName(y) === x); set({ table: x ?? '', target: next?.columns.find(c => c.primary)?.name ?? '' }) }} /></Field>
      <Field label="Its column" required className="half"><Select label="Its column" value={v.target} disabled={!to} options={(to?.columns ?? []).map(c => ({ value: c.name, label: c.name }))} placeholder="Choose a column" onChange={c => set({ target: c ?? '' })} /></Field>
      <Field label="When it is deleted" className="half"><Select label="When it is deleted" searchable={false} value={v.onDelete} options={RULES.map(r => ({ value: r, label: r }))} onChange={r => r && set({ onDelete: r })} /></Field>
      <Field label="When its key changes" className="half"><Select label="When its key changes" searchable={false} value={v.onUpdate} options={RULES.map(r => ({ value: r, label: r }))} onChange={r => r && set({ onUpdate: r })} /></Field>
    </ChangeWindow>
  )
}

/** A new table, column by column. */
export const openNewTable = (server: DbServer, database: string, schemas: string[], then?: (t: TableRef) => void) => openWindow(close => <TableForm {...{ server, database, schemas, then }} onClose={close} />, { icon: <Table2 size={16} /> })
function TableForm({ server, database, schemas, then, onClose }: { server: DbServer; database: string; schemas: string[]; then?: (t: TableRef) => void; onClose: () => void }) {
  const pg = isPg(server), lite = server.engine === 'sqlite'
  const [name, setName] = useState('')
  const [schema, setSchema] = useState(schemas.includes('public') || !schemas.length ? 'public' : schemas[0])
  const [columns, setColumns] = useState<NewColumn[]>([
    { name: 'id', type: lite ? 'INTEGER' : pg ? 'bigint' : 'bigint unsigned', nullable: false, primary: true, auto: true, default: '' },
    { name: 'name', type: lite ? 'TEXT' : pg ? 'text' : 'varchar(255)', nullable: false, primary: false, auto: false, default: '' },
    { name: 'created_at', type: lite ? 'TEXT' : pg ? 'timestamptz' : 'timestamp', nullable: false, primary: false, auto: false, default: pg ? 'now()' : 'CURRENT_TIMESTAMP' },
  ])
  const set = (i: number, p: Partial<NewColumn>) => setColumns(columns.map((c, j) => (j === i ? { ...c, ...p } : c)))
  const t: TableRef = { schema: pg ? schema : null, table: name.trim() }
  const what = t.table && columns.length && columns.every(c => c.name.trim() && c.type.trim()) ? { ...t, action: 'createTable', columns } : null
  return (
    <ChangeWindow {...{ server, database, what, onClose }} size="l" title="New table" name={name} submit="Create table" said={`Created ${name}`} then={() => then?.(t)}>
      <Field label="Name" required className={schemas.length > 1 ? 'half' : undefined}><Input autoFocus value={name} placeholder="invoices" spellCheck={false} onChange={e => setName(e.target.value)} /></Field>
      {schemas.length > 1 && <Field label="Schema" className="half"><Select label="Schema" value={schema} options={schemas.map(s => ({ value: s, label: s }))} onChange={s => s && setSchema(s)} /></Field>}
      <div className="db-design" role="table" aria-label="Columns">
        <div role="row" className="db-design-head">{['Column', 'Type', 'Default', 'Key', 'Auto', 'Null', ''].map((h, i) => <span key={i} role="columnheader">{h}</span>)}</div>
        {columns.map((c, i) => (
          <div role="row" key={i}>
            <Input aria-label={`Column ${i + 1}`} value={c.name} spellCheck={false} onChange={e => set(i, { name: e.target.value })} />
            <TypeInput aria-label={`Type of column ${i + 1}`} server={server} value={c.type} onChange={type => set(i, { type })} />
            <Input aria-label={`Default of column ${i + 1}`} className="mono-text" value={c.default} disabled={c.auto} spellCheck={false} onChange={e => set(i, { default: e.target.value })} />
            <Checkbox aria-label="Primary key" checked={c.primary} onChange={primary => set(i, { primary, ...(primary ? { nullable: false } : { auto: false }) })} />
            <Checkbox aria-label="Numbered by the server" checked={c.auto} disabled={!c.primary || !/int|serial/i.test(c.type)} onChange={auto => set(i, { auto, default: '' })} />
            <Checkbox aria-label="May be NULL" checked={c.nullable} disabled={c.primary} onChange={nullable => set(i, { nullable })} />
            <IconButton small label={`Remove column ${i + 1}`} disabled={columns.length === 1} onClick={() => setColumns(columns.filter((_, j) => j !== i))}><Trash2 size={13} /></IconButton>
          </div>
        ))}
        <Button size="s" variant="ghost" icon={<Plus size={13} />} onClick={() => setColumns([...columns, { name: '', type: lite ? 'TEXT' : pg ? 'text' : 'varchar(255)', nullable: true, primary: false, auto: false, default: '' }])}>Add column</Button>
      </div>
    </ChangeWindow>
  )
}

/** Renames, copies and looks after a table, from its ⋯ menu. */
export function tableChange(server: DbServer, database: string, t: TableRef, what: string, moved?: (name: string) => void) {
  const tell = (problem: string | null) => { if (problem) useUi.getState().toast({ text: problem, tone: 'error' }) }
  if (what === 'rename') openForm({
    title: `Rename ${t.table}`, icon: <Pencil size={16} />, submitLabel: 'Rename', description: 'Views, code and queries that use the old name stop finding it.', fields: [{ key: 'to', label: 'New name', required: true, initial: t.table }],
    onSubmit: async ({ to }) => { if (to === t.table) return; const problem = await alter(server, database, { ...t, action: 'renameTable', to }, `Renamed to ${to}`); if (!problem) moved?.(to); return problem },
  })
  else if (what === 'duplicate') openForm({
    title: `Copy ${t.table}`, icon: <Copy size={16} />, submitLabel: 'Copy table', fields: [{ key: 'to', label: 'Name of the copy', required: true, initial: `${t.table}_copy` }, { key: 'data', label: 'With its rows', type: 'checkbox', initial: 'true' }],
    onSubmit: ({ to, data }) => alter(server, database, { ...t, action: 'duplicateTable', to, data: data === 'true' }, `Copied to ${to}`),
  })
  else void alter(server, database, { ...t, action: 'maintain', kind: what }, { analyze: 'Statistics are up to date', vacuum: 'Space was taken back', reindex: 'Indexes were rebuilt' }[what] ?? 'Done').then(tell)
}

/** A new view, from a query. */
export const newView = (server: DbServer, database: string, then?: (t: TableRef) => void) => openForm({
  title: 'New view', icon: <Eye size={16} />, submitLabel: 'Create view',
  fields: [{ key: 'name', label: 'Name', required: true, placeholder: 'active_customers' }, { key: 'sql', label: 'Query', type: 'textarea', required: true, placeholder: 'SELECT * FROM customers WHERE active' }],
  onSubmit: async ({ name, sql }) => { const t = { schema: isPg(server) ? 'public' : null, table: name }; const problem = await alter(server, database, { ...t, action: 'createView', sql }, `Created ${name}`); if (!problem) then?.(t); return problem },
})
