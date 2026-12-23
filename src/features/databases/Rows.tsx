import React, { useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Download, FileUp, Filter, KeyRound, MoreHorizontal, Plus, Trash2, TriangleAlert, X } from 'lucide-react'
import { db, type DbRows, type DbServer, type FilterOp, type RowFilter, type TableRef } from '../../core/databases/client'
import { confirmAction } from '../../app/FormDialog'
import { href, useRoute } from '../../app/router'
import { useCommands } from '../../app/shortcuts'
import { useUi } from '../../app/state'
import { download, plural } from '../../app/format'
import { Button, EmptyState, Ghost, IconButton, Input, Menu, Select, cx } from '../../ui'
import { Grid, type Sort } from './Grid'
import { openRowForm } from './RowForm'
import { change, refreshDb, serverPath, useLoad } from './shared'
import { quote, quoteName } from './sql'
import { csvOf, insertsOf, jsonOf, parseCsv } from './text'

const PAGES = [50, 100, 250, 500]
const OPS: { value: FilterOp; label: string }[] = [
  { value: 'eq', label: 'is' }, { value: 'ne', label: 'is not' }, { value: 'has', label: 'contains' }, { value: 'starts', label: 'starts with' }, { value: 'gt', label: 'more than' }, { value: 'gte', label: 'at least' },
  { value: 'lt', label: 'less than' }, { value: 'lte', label: 'at most' }, { value: 'in', label: 'is one of' }, { value: 'null', label: 'is NULL' }, { value: 'set', label: 'is not NULL' },
]
const bare = (op: FilterOp) => op === 'null' || op === 'set'

/** What the grid's skeleton is drawn from. */
const STAND_IN = {
  columns: ['id', 'name', 'created_at', 'status'].map(name => ({ name, type: 'text' }) as DbRows['columns'][number]),
  rows: Array.from({ length: 12 }, (_, i) => [String(100 + i), 'some text in a cell'.slice((i * 3) % 9), '2026-01-01 00:00:00', 'active']),
}

/** A table's rows: filtered, sorted and paged by the server, changed in place or in a window, taken in and out as files. */
export function RowsView({ server, database, t, estimate, editable }: { server: DbServer; database: string; t: TableRef; estimate: number | null; editable: boolean }) {
  const { params } = useRoute()
  // A link from a foreign key opens the row it points to.
  const [filters, setFilters] = useState<RowFilter[]>(() => (params.get('col') ? [{ column: params.get('col')!, op: 'eq', value: params.get('val') ?? '' }] : []))
  const [draft, setDraft] = useState(filters)
  const [filtering, setFiltering] = useState(filters.length > 0)
  const [size, setSize] = useState(() => Number(localStorage.getItem('devflow-db-page')) || 100)
  const [page, setPage] = useState(1)
  const [sort, setSort] = useState<Sort>(null)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [busy, setBusy] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const where = `${server.id}:${database}:${t.schema}:${t.table}`
  const rows = useLoad(`rows:${where}:${page}:${size}:${sort?.column}:${sort?.direction}:${JSON.stringify(filters)}`, () => db.rows(server, database, t, { limit: size, offset: (page - 1) * size, sort, estimate, filters }))
  const structure = useLoad(`structure:${where}`, () => db.structure(server, database, t))
  const schema = useLoad(`schema:${server.id}:${database}`, () => db.schema(server, database))
  const keys = structure.data?.columns.filter(c => c.primary).map(c => c.name) ?? []
  // What is shown while the next page is read is the last one, not a jump to nothing.
  const last = useRef(rows.data)
  if (rows.data) last.current = rows.data
  // The first rows wait for the structure: it decides the boxes, the key marks and the notice, which would push them aside.
  const data = !structure.data && !structure.error ? undefined : rows.data ?? (rows.loading ? last.current : undefined)
  const pages = data?.total ? Math.max(1, Math.ceil(data.total / size)) : page
  const writable = editable && !server.readOnly
  const valuesOf = (i: number) => Object.fromEntries(data!.columns.map((c, j) => [c.name, data!.rows[i][j]]))
  const keyOf = (i: number) => { const v = valuesOf(i); return Object.fromEntries(keys.map(k => [k, v[k]])) }
  const hasBoxes = writable && keys.length > 0 && !!data && (server.engine !== 'sqlite' || keys.every(key => {
    const index = data?.columns.findIndex(c => c.name === key && c.type !== 'binary') ?? -1
    return index >= 0 && !data?.rows.some(row => row[index] === null) && !data?.cut.some(([, c]) => c === index)
  }))
  // While another page is read the boxes stay in place, but a tick would land on a row about to go.
  const canEdit = hasBoxes && !!rows.data
  const reset = () => setSelected(new Set())
  const apply = (next: RowFilter[]) => { setFilters(next.filter(f => f.column && (bare(f.op) || f.value !== ''))); setPage(1); reset() }
  const links = Object.fromEntries((schema.data?.find(x => x.name === t.table && x.schema === t.schema)?.foreignKeys ?? []).filter(f => f.columns.length === 1)
    .map(f => [f.columns[0], (v: string) => href(serverPath(server), { db: server.engine === 'sqlite' ? null : database, schema: f.schema, table: f.table, col: f.targets[0], val: v })]))

  const open = (i: number, copy = false) => {
    if (!data || !structure.data) return
    const cut = data.cut.filter(([r]) => r === i).map(([, c]) => data.columns[c].name)
    openRowForm({ server, database, t, columns: structure.data.columns, values: copy ? null : valuesOf(i), key: !copy && canEdit ? keyOf(i) : null, cut: copy ? [] : cut, from: copy ? valuesOf(i) : undefined })
  }
  const add = () => openRowForm({ server, database, t, columns: structure.data!.columns, values: null, key: null, cut: [] })
  useCommands({ 'data.add': editable && !server.readOnly && !!structure.data && add })
  const remove = () => {
    const keysOf = [...selected].map(keyOf)
    confirmAction(`Delete ${plural(keysOf.length, 'row')}?`, 'They are deleted from the table, for good. There is no undo.', 'Delete', async () => { if (await change(() => db.delete(server, database, t, keysOf), `Deleted ${plural(keysOf.length, 'row')}`)) reset() })
  }
  const edit = async (r: number, c: number, value: string) => {
    try { await db.update(server, database, t, keyOf(r), { [data!.columns[c].name]: value }) } catch (e) { useUi.getState().toast({ text: (e as Error).message, tone: 'error' }); return false }
    refreshDb()
    return true
  }
  const save = async (format: string) => {
    setBusy('Reading every row…')
    try {
      const all = await db.rows(server, database, t, { limit: 100_000, offset: 0, sort, estimate, filters, whole: true })
      const [text, type] = format === 'csv' ? [csvOf(all.columns, all.rows), 'text/csv'] : format === 'json' ? [jsonOf(all.columns, all.rows), 'application/json']
        : [insertsOf(quote(server, t), all.columns, all.rows, quoteName(server), ['mysql', 'mariadb'].includes(server.engine)), 'application/sql']
      download(`${t.table}.${format}`, text, type)
      if ((all.total ?? 0) > all.rows.length) useUi.getState().toast({ text: `The file has the first ${all.rows.length.toLocaleString()} rows. Use Back up for all of them.` })
    } catch (e) { useUi.getState().toast({ text: (e as Error).message, tone: 'error' }) }
    setBusy('')
  }
  const takeIn = async (picked: File | undefined) => {
    if (!picked || !structure.data) return
    const names = structure.data.columns.map(c => c.name)
    let columns: string[], list: (string | null)[][]
    try {
      if (/\.json$/i.test(picked.name)) {
        const items = JSON.parse(await picked.text()) as Record<string, unknown>[]
        if (!Array.isArray(items)) throw new Error('The file has to be a list of rows.')
        columns = [...new Set(items.flatMap(i => Object.keys(i)))]
        list = items.map(i => columns.map(c => (i[c] === null || i[c] === undefined ? null : typeof i[c] === 'object' ? JSON.stringify(i[c]) : String(i[c]))))
      } else {
        const [head = [], ...body] = parseCsv(await picked.text())
        columns = head.map(h => h.trim())
        // An empty cell is NULL where the column takes one, and empty text where it doesn't.
        const nullable = columns.map(c => structure.data!.columns.find(x => x.name === c)?.nullable)
        const odd = body.findIndex(r => r.length !== columns.length)
        if (odd >= 0) throw new Error(`Line ${odd + 2} has ${plural(body[odd].length, 'value')}, and the first line names ${plural(columns.length, 'column')}.`)
        list = body.map(r => r.map((v, i) => (v === '' && nullable[i] ? null : v)))
      }
      const unknown = columns.filter(c => !names.includes(c))
      if (unknown.length) throw new Error(`${t.table} has no column ${unknown.map(u => `“${u}”`).join(', ')}. The first line has to name its columns.`)
      if (!list.length) throw new Error('There are no rows in this file.')
    } catch (e) { useUi.getState().toast({ text: (e as Error).message, tone: 'error' }); return }
    confirmAction(`Import ${plural(list.length, 'row')} into ${t.table}?`, `From ${picked.name}, into ${columns.join(', ')}. All of them are added, or none if one is refused.`, 'Import', async () => {
      setBusy('Importing…')
      await change(() => db.insertMany(server, database, t, columns, list), `Imported ${plural(list.length, 'row')}`)
      setBusy('')
    })
  }

  const first = (page - 1) * size + 1
  const columnOptions = (structure.data?.columns ?? []).map(c => ({ value: c.name, label: c.name }))
  return (
    <div className="db-rows">
      <div className="db-rows-bar">
        <Button size="s" variant={filters.length ? undefined : 'ghost'} icon={<Filter size={13} />} aria-expanded={filtering} disabled={!structure.data}
          onClick={() => { if (!filtering && !draft.length) setDraft([{ column: columnOptions[0]?.value ?? '', op: 'has', value: '' }]); setFiltering(!filtering) }}>{filters.length ? plural(filters.length, 'filter') : 'Filter'}</Button>
        <span className="db-rows-count" aria-live="polite">
          {busy || (!data ? !rows.error && <Ghost quiet><span>1–50 of 1,234</span></Ghost> : !data.rows.length ? 'No rows' : `${first.toLocaleString()}–${(first + data.rows.length - 1).toLocaleString()} of ${data.approximate ? 'about ' : ''}${data.total?.toLocaleString() ?? '?'}`)}
        </span>
        {selected.size === 1 && canEdit && <Button size="s" variant="ghost" onClick={() => open([...selected][0], true)}>Duplicate</Button>}
        {selected.size > 0 && <Button size="s" variant="danger" icon={<Trash2 size={13} />} onClick={remove}>Delete {plural(selected.size, 'row')}</Button>}
        <span className="page-spacer" />
        {data && data.total !== null && data.total > size && (
          <div className="db-pager">
            <IconButton small label="Previous page" disabled={page <= 1} onClick={() => { setPage(p => p - 1); reset() }}><ChevronLeft size={15} /></IconButton>
            <span className="faint">Page {page.toLocaleString()} of {pages.toLocaleString()}</span>
            <IconButton small label="Next page" disabled={page >= pages} onClick={() => { setPage(p => p + 1); reset() }}><ChevronRight size={15} /></IconButton>
          </div>
        )}
        <Menu label="Rows" placement="bottom-end" onPick={(v: string) => { if (v === 'import') file.current?.click(); else if (/^\d/.test(v)) { setSize(Number(v)); localStorage.setItem('devflow-db-page', v); setPage(1); reset() } else void save(v) }}
          items={[{ heading: filters.length ? 'Download what matches' : 'Download' }, { value: 'csv', label: 'CSV', icon: <Download size={14} /> }, { value: 'json', label: 'JSON', icon: <Download size={14} /> }, { value: 'sql', label: 'SQL inserts', icon: <Download size={14} /> },
            ...(writable ? ['divider' as const, { value: 'import', label: 'Import CSV or JSON…', icon: <FileUp size={14} /> }] : []), { heading: 'Rows on a page' }, ...PAGES.map(n => ({ value: String(n), label: String(n), checked: n === size }))]}
          trigger={p => <IconButton small label="More for these rows" {...p}><MoreHorizontal size={15} /></IconButton>} />
        <input ref={file} type="file" hidden accept=".csv,.tsv,.json,text/csv,application/json" onChange={e => { void takeIn(e.target.files?.[0]); e.target.value = '' }} />
        {writable && <Button size="s" icon={<Plus size={13} />} disabled={!structure.data} onClick={add}>Add row</Button>}
      </div>
      {filtering && (
        <form className="db-filters" onSubmit={e => { e.preventDefault(); apply(draft) }}>
          {draft.map((f, i) => {
            const set = (p: Partial<RowFilter>) => { const next = draft.map((x, j) => (j === i ? { ...x, ...p } : x)); setDraft(next); if (p.op && bare(p.op)) apply(next) }
            return (
              <div key={i} className="db-filter">
                <Select label="Column" value={f.column} options={columnOptions} onChange={c => c && set({ column: c })} />
                <Select label="Comparison" searchable={false} value={f.op} options={OPS} onChange={o => o && set({ op: o as FilterOp })} />
                {!bare(f.op) && <Input aria-label="Value" value={f.value} spellCheck={false} placeholder={f.op === 'in' ? 'a, b, c' : 'Value'} onChange={e => set({ value: e.target.value })} onBlur={() => apply(draft)} />}
                <IconButton small label="Remove filter" onClick={() => { const next = draft.filter((_, j) => j !== i); setDraft(next); apply(next); if (!next.length) setFiltering(false) }}><X size={14} /></IconButton>
              </div>
            )
          })}
          <div className="db-filter-end">
            <Button size="s" variant="ghost" icon={<Plus size={13} />} onClick={() => setDraft([...draft, { column: columnOptions[0]?.value ?? '', op: 'has', value: '' }])}>Another filter</Button>
            {filters.length > 0 && <Button size="s" variant="ghost" onClick={() => { setDraft([]); apply([]); setFiltering(false) }}>Clear</Button>}
            <button type="submit" hidden />
          </div>
        </form>
      )}
      {editable && structure.data && !keys.length && <p className="notice amber"><KeyRound size={15} /><span>This table has no primary key, so its rows can’t be told apart here. Read them here; change them in SQL.</span></p>}
      {rows.error ? <p className="notice red" role="alert"><TriangleAlert size={15} /><span>{rows.error.message}</span></p>
        : data && !data.rows.length ? (filters.length
          ? <EmptyState compact art="missing" title="No row matches" actions={<Button size="s" onClick={() => { setDraft([]); apply([]); setFiltering(false) }}>Clear the filters</Button>}>Every filter has to match. Try fewer, or “contains” instead of “is”.</EmptyState>
          : <EmptyState compact art="tasks" title="This table is empty" actions={writable && structure.data && <Button size="s" icon={<Plus size={13} />} onClick={add}>Add row</Button>}>Rows added here, by your app or in SQL, show up here.</EmptyState>)
          : <Ghost on={!data}>{!data ? <Grid label="" columns={STAND_IN.columns} rows={STAND_IN.rows} maxHeight="calc(100dvh - 17rem)" /> : <div className={cx(rows.loading && 'db-reading')}>
            <Grid label={`Rows of ${t.table}`} columns={data.columns} rows={data.rows} keys={keys} sort={sort} links={links} onSort={s => { setSort(s); setPage(1); reset() }}
              selected={hasBoxes ? selected : undefined} onSelect={canEdit ? setSelected : undefined} onOpen={structure.data ? open : undefined}
              onEdit={canEdit ? edit : undefined} locked={(r, c) => data.columns[c].type === 'binary' || data.cut.some(([x, y]) => x === r && y === c)} maxHeight="calc(100dvh - 17rem)" />
          </div>}</Ghost>}
    </div>
  )
}
