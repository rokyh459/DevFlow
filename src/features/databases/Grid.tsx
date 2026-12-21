import React from 'react'
import { ArrowDown, ArrowUp, KeyRound } from 'lucide-react'
import type { DbColumn } from '../../core/databases/client'
import { Checkbox, cx } from '../../ui'

export type Sort = { column: string; direction: 'asc' | 'desc' } | null

/**
 * Rows as a database shows them: every column, in order, under a pinned header, scrolled sideways when wide. Numbers
 * and dates in mono and aligned, NULL told apart from an empty text, long values cut to one line (the whole value is
 * in the tooltip and the row's window).
 */
export function Grid({ columns, rows, keys = [], sort, onSort, selected, onSelect, onOpen, label, maxHeight }: {
  columns: DbColumn[]
  rows: (string | null)[][]
  /** Primary key columns, marked in the header. */
  keys?: string[]
  sort?: Sort
  /** Sorting is done by the server: a click asks for it. */
  onSort?: (sort: Sort) => void
  /** Row indexes ticked; without `onSelect` there are no boxes. */
  selected?: Set<number>
  onSelect?: (selected: Set<number>) => void
  onOpen?: (row: number) => void
  label: string
  maxHeight?: string
}) {
  const all = !!selected && rows.length > 0 && selected.size === rows.length
  const toggle = (i: number) => { const next = new Set(selected); if (next.has(i)) next.delete(i); else next.add(i); onSelect?.(next) }
  const nextSort = (name: string): Sort => (sort?.column !== name ? { column: name, direction: 'asc' } : sort.direction === 'asc' ? { column: name, direction: 'desc' } : null)
  return (
    <div className="db-grid-wrap" style={maxHeight ? { maxHeight } : undefined} tabIndex={0} role="region" aria-label={label}>
      <table className="db-table">
        <thead>
          <tr>
            {onSelect && <th className="db-check"><Checkbox aria-label="Select all rows" checked={all} indeterminate={!!selected?.size && !all} onChange={on => onSelect(on ? new Set(rows.map((_, i) => i)) : new Set())} /></th>}
            {columns.map(c => {
              const sorted = sort?.column === c.name ? sort.direction : null
              const inner = <>{keys.includes(c.name) && <KeyRound size={11} className="db-key" aria-label="Primary key" />}<span>{c.name}</span>{sorted === 'asc' ? <ArrowUp size={12} /> : sorted === 'desc' ? <ArrowDown size={12} /> : null}</>
              return (
                <th key={c.name} className={cx(alignEnd(c) && 'end')} aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : undefined}>
                  {onSort ? <button type="button" className="db-sort" onClick={() => onSort(nextSort(c.name))}>{inner}</button> : <span className="db-sort">{inner}</span>}
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} aria-selected={selected?.has(i) || undefined} data-open={onOpen ? true : undefined}
              onClick={onOpen ? e => { if (!(e.target as HTMLElement).closest('input, button, a') && !getSelection()?.toString()) onOpen(i) } : undefined}>
              {onSelect && <td className="db-check"><Checkbox aria-label={`Select row ${i + 1}`} checked={!!selected?.has(i)} onChange={() => toggle(i)} /></td>}
              {row.map((v, c) => <td key={c} className={cx(columns[c] && kindClass(columns[c]))} title={v && v.length > 40 ? v.slice(0, 2000) : undefined}><Value v={v} /></td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const alignEnd = (c: DbColumn) => c.type === 'number'
const kindClass = (c: DbColumn) => (c.type === 'number' ? 'num' : c.type === 'date' || c.type === 'binary' || c.type === 'json' ? 'mono' : undefined)

export const Value = ({ v }: { v: string | null }) =>
  v === null ? <span className="db-null">NULL</span> : v === '' ? <span className="db-empty">empty</span> : <>{v.length > 300 ? `${v.slice(0, 300)}…` : v}</>

/** A result as CSV, for the download button. */
export function csvOf(columns: DbColumn[], rows: (string | null)[][]) {
  const cell = (v: string | null) => (v === null ? '' : /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
  return [columns.map(c => cell(c.name)).join(','), ...rows.map(r => r.map(cell).join(','))].join('\r\n')
}
