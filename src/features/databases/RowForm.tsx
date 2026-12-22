import React, { useState } from 'react'
import { Rows3, Trash2 } from 'lucide-react'
import { db, type DbServer, type DbStructure, type TableRef } from '../../core/databases/client'
import { confirmAction } from '../../app/FormDialog'
import { Button, Field, Input, TextArea, WindowForm, cx, openWindow } from '../../ui'
import { change } from './shared'

type Column = DbStructure['columns'][number]
/** A field's value, or what stands in for one: NULL, or (when adding) the column's default. */
type Cell = { mode: 'value'; text: string } | { mode: 'null' } | { mode: 'default' }

interface Spec {
  server: DbServer
  database: string
  t: TableRef
  columns: Column[]
  /** The row as it was read; null adds a new one. */
  values: Record<string, string | null> | null
  /** How the row is picked out to change it; null when it can only be read. */
  key: Record<string, string | null> | null
  /** Values too long to have been read whole: they can't be changed here. */
  cut: string[]
  /** For a new row: another one's values to start from. */
  from?: Record<string, string | null>
}

/** One row in a window: every column with its type, to read, change, add or delete. */
export const openRowForm = (spec: Spec) => openWindow(close => <RowForm spec={spec} onClose={close} />, { icon: <Rows3 size={16} /> })

/** A column whose values run long gets a box that grows: text, JSON, XML, blobs, and varchar of 256 or more. */
const long = (c: Column) => /text|json|xml|blob/i.test(c.type) || Number(/char(?:acter)?(?: varying)?\((\d+)\)/i.exec(c.type)?.[1] ?? 0) >= 256

function RowForm({ spec, onClose }: { spec: Spec; onClose: () => void }) {
  const { server, database, t, columns, values, key, cut, from } = spec
  const adding = values === null
  const readOnly = !adding && !key
  const [cells, setCells] = useState<Record<string, Cell>>(() => Object.fromEntries(columns.map(c => {
    if (from && !c.primary && !c.auto && from[c.name] !== undefined) return [c.name, from[c.name] === null ? { mode: 'null' } : { mode: 'value', text: from[c.name]! }]
    if (adding) return [c.name, c.auto || c.default !== null ? { mode: 'default' } : c.nullable ? { mode: 'null' } : { mode: 'value', text: '' }]
    const v = values[c.name]
    return [c.name, v === null || v === undefined ? { mode: 'null' } : { mode: 'value', text: v }]
  })))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = (name: string, cell: Cell) => setCells(x => ({ ...x, [name]: cell }))
  const valueOf = (cell: Cell) => (cell.mode === 'value' ? cell.text : null)
  // Only what changed is written; a new row leaves its defaults to the server.
  const changes = Object.fromEntries(columns.flatMap(c => {
    const cell = cells[c.name]
    if (adding) return cell.mode === 'default' ? [] : [[c.name, valueOf(cell)]]
    return cut.includes(c.name) || valueOf(cell) === (values[c.name] ?? null) ? [] : [[c.name, valueOf(cell)]]
  }))
  const dirty = Object.keys(changes).length > 0
  // The cursor starts in the first field a person would fill in, not in an id the server sets.
  const first = columns.findIndex(c => !(readOnly || cut.includes(c.name)) && !c.auto && !(c.primary && !adding))
  const title = `${t.table}${!adding && key ? ` · ${Object.values(key).join(', ')}` : ''}`

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (readOnly || (!adding && !dirty)) return onClose()
    setBusy(true)
    setError(null)
    try {
      if (adding) await db.insert(server, database, t, changes)
      else await db.update(server, database, t, key!, changes)
      await change(async () => {}, adding ? `Added a row to ${t.table}` : `Saved the row in ${t.table}`)
      onClose()
    } catch (err) { setError((err as Error).message) } finally { setBusy(false) }
  }
  const remove = () => confirmAction('Delete this row?', 'It is deleted from the table, for good. There is no undo.', 'Delete', async () => {
    if (await change(() => db.delete(server, database, t, [key!]), `Deleted a row from ${t.table}`)) onClose()
  })

  return (
    <WindowForm size="l" title={adding ? `New row in ${t.table}` : readOnly ? `Row of ${t.table}` : `Edit row`} name={title} onSubmit={save}
      description={readOnly ? (server.readOnly ? 'This connection is read-only.' : 'The table has no primary key, so this row can be read here but changed only in SQL.') : undefined}
      footer={<>
        {!adding && key && <Button variant="danger" icon={<Trash2 size={14} />} onClick={remove} className="db-row-delete">Delete</Button>}
        <Button variant="ghost" onClick={onClose}>{readOnly ? 'Close' : 'Cancel'}</Button>
        {!readOnly && <Button type="submit" variant="primary" loading={busy} disabled={!adding && !dirty}>{adding ? 'Add row' : 'Save'}</Button>}
      </>}>
      <div className="form-grid db-row-form">
        {columns.map((c, i) => {
          const cell = cells[c.name]
          const locked = readOnly || cut.includes(c.name)
          const hint = [c.type, c.primary && 'primary key', c.auto && 'set by the server', cut.includes(c.name) && 'too long to change here: use SQL', adding && c.default !== null && !c.auto && `default ${c.default}`].filter(Boolean).join(' · ')
          return (
            <Field key={c.name} label={c.name} hint={hint} className={cx(!long(c) && columns.length > 4 && 'half')}
              aside={!locked && <CellMode cell={cell} column={c} adding={adding} onChange={m => set(c.name, m === 'value' ? { mode: 'value', text: cell.mode === 'value' ? cell.text : '' } : { mode: m })} />}>
              {cell.mode !== 'value'
                ? <Input readOnly value="" placeholder={cell.mode === 'null' ? 'NULL' : 'Default'} className="db-standin" onFocus={() => !locked && set(c.name, { mode: 'value', text: '' })} autoFocus={i === first} />
                : long(c)
                  ? <TextArea className="code-edit" rows={2} autosize maxRows={12} spellCheck={false} readOnly={locked} value={cell.text} onChange={e => set(c.name, { mode: 'value', text: e.target.value })} autoFocus={i === first} />
                  : <Input className="mono-text" spellCheck={false} readOnly={locked} value={cell.text} onChange={e => set(c.name, { mode: 'value', text: e.target.value })} autoFocus={i === first} />}
            </Field>
          )
        })}
        {error && <p className="notice red" role="alert">{error}</p>}
      </div>
    </WindowForm>
  )
}

/** Beside a field's label: whether it holds a value, NULL, or (adding) the default. */
function CellMode({ cell, column, adding, onChange }: { cell: Cell; column: Column; adding: boolean; onChange: (mode: Cell['mode']) => void }) {
  const modes: Cell['mode'][] = ['value', ...(column.nullable ? ['null' as const] : []), ...(adding && (column.auto || column.default !== null) ? ['default' as const] : [])]
  if (modes.length < 2) return null
  const label = { value: 'Value', null: 'NULL', default: 'Default' }
  return (
    <span className="db-cellmode" role="group" aria-label={`What ${column.name} holds`}>
      {modes.map(m => <button key={m} type="button" aria-pressed={cell.mode === m} onClick={() => onChange(m)}>{label[m]}</button>)}
    </span>
  )
}
