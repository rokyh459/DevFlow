import React, { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ArrowUpRight, KeyRound, Maximize2 } from 'lucide-react'
import type { DbColumn } from '@devflow/core/databases/client'
import { Checkbox, IconButton, cx } from '@devflow/ui'

export type Sort = { column: string; direction: 'asc' | 'desc' } | null

/**
 * Rows as a database shows them: every column, in order, under a pinned header, scrolled sideways when wide. Numbers
 * and dates in mono and aligned, NULL told apart from an empty text, long values cut to one line (the whole value is
 * in the tooltip and the row's window).
 */
export function Grid({ columns, rows, keys = [], sort, onSort, selected, onSelect, onOpen, onEdit, locked, links, label, maxHeight }: {
  columns: DbColumn[]
  rows: (string | null)[][]
  /** Primary key columns, marked in the header. */
  keys?: string[]
  sort?: Sort
  /** Sorting is done by the server: a click asks for it. */
  onSort?: (sort: Sort) => void
  /** Row indexes ticked; without it there are no boxes. Without `onSelect` they can't be changed for now. */
  selected?: Set<number>
  onSelect?: (selected: Set<number>) => void
  onOpen?: (row: number) => void
  /** Saves a cell changed in place; resolves to false when the server refused, and the editor stays. */
  onEdit?: (row: number, column: number, value: string) => Promise<boolean>
  /** Cells that can't be changed in place. */
  locked?: (row: number, column: number) => boolean
  /** Columns that point at another table: where a value leads. */
  links?: Record<string, (value: string) => string>
  label: string
  maxHeight?: string
}) {
  const all = !!selected && rows.length > 0 && selected.size === rows.length
  const toggle = (i: number) => { const next = new Set(selected); if (next.has(i)) next.delete(i); else next.add(i); onSelect?.(next) }
  const nextSort = (name: string): Sort => (sort?.column !== name ? { column: name, direction: 'asc' } : sort.direction === 'asc' ? { column: name, direction: 'desc' } : null)
  const wrap = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<[number, number] | null>(null)
  const [editing, setEditing] = useState(false)
  useEffect(() => { setAt(null); setEditing(false) }, [rows])
  const canEdit = (r: number, c: number) => !!onEdit && !locked?.(r, c)
  const onKey = (e: React.KeyboardEvent) => {
    if (editing || (e.target as HTMLElement).closest('input, button, a')) return
    const step = ({ ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] } as Record<string, [number, number]>)[e.key]
    if (step && rows.length) {
      e.preventDefault()
      const next: [number, number] = at ? [Math.max(0, Math.min(rows.length - 1, at[0] + step[0])), Math.max(0, Math.min(columns.length - 1, at[1] + step[1]))] : [0, 0]
      setAt(next)
      requestAnimationFrame(() => wrap.current?.querySelector('td.at')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }))
    } else if (at && e.key === 'Enter') { e.preventDefault(); if (canEdit(...at)) setEditing(true); else onOpen?.(at[0]) }
    else if (at && e.key === 'c' && (e.ctrlKey || e.metaKey) && !getSelection()?.toString()) { e.preventDefault(); void navigator.clipboard.writeText(rows[at[0]][at[1]] ?? '') }
    else if (at && e.key === 'Escape') setAt(null)
  }
  return (
    <div ref={wrap} className="db-grid-wrap" style={maxHeight ? { maxHeight } : undefined} tabIndex={0} role="region" aria-label={label} onKeyDown={onKey}>
      <table className="db-table">
        <thead>
          <tr>
            {onOpen && <th className="db-open"><span className="sr-only">Open</span></th>}
            {selected && <th className="db-check"><Checkbox aria-label="Select all rows" disabled={!onSelect} checked={all} indeterminate={selected.size > 0 && !all} onChange={on => onSelect?.(on ? new Set(rows.map((_, i) => i)) : new Set())} /></th>}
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
            <tr key={i} aria-selected={selected?.has(i) || undefined}>
              {onOpen && <td className="db-open"><IconButton small label={`Open row ${i + 1}`} onClick={() => onOpen(i)}><Maximize2 size={12} /></IconButton></td>}
              {selected && <td className="db-check"><Checkbox aria-label={`Select row ${i + 1}`} disabled={!onSelect} checked={selected.has(i)} onChange={() => toggle(i)} /></td>}
              {row.map((v, c) => {
                const here = at?.[0] === i && at[1] === c, link = v !== null && columns[c] ? links?.[columns[c].name] : undefined
                return (
                  <td key={c} className={cx(columns[c] && kindClass(columns[c]), here && 'at', here && editing && 'editing')} title={v && v.length > 40 ? v.slice(0, 2000) : undefined}
                    onClick={() => { if (!here) { setAt([i, c]); setEditing(false) } }} onDoubleClick={() => { if (canEdit(i, c)) { setAt([i, c]); setEditing(true) } else onOpen?.(i) }}>
                    {here && editing ? <CellEditor start={v ?? ''} label={`${columns[c].name}, row ${i + 1}`} onDone={() => { setEditing(false); wrap.current?.focus({ preventScroll: true }) }} onSave={text => onEdit!(i, c, text)} />
                      : <><Value v={v} type={columns[c]?.type} />{link && <a className="db-follow" href={link(v!)} aria-label={`Open ${columns[c].name} ${v}`} title="Open the row this points to"><ArrowUpRight size={12} /></a>}</>}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** One value, changed in place: Enter or leaving it saves, Escape puts it back. */
function CellEditor({ start, label, onSave, onDone }: { start: string; label: string; onSave: (text: string) => Promise<boolean>; onDone: () => void }) {
  const [text, setText] = useState(start)
  const over = useRef(false)
  const save = async () => {
    if (over.current) return
    over.current = true
    if (text === start || await onSave(text)) onDone()
    else over.current = false
  }
  return <input className="db-cell-input" autoFocus aria-label={label} spellCheck={false} value={text} onFocus={e => e.target.select()} onChange={e => setText(e.target.value)} onBlur={save}
    onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') void save(); if (e.key === 'Escape') { over.current = true; onDone() } }} />
}

const alignEnd = (c: DbColumn) => c.type === 'number'
const kindClass = (c: DbColumn) => (c.type === 'number' ? 'num' : c.type === 'date' || c.type === 'binary' || c.type === 'json' ? 'mono' : undefined)

/** `t` and `1` are what a server sends for a yes/no column. */
const YES: Record<string, string> = { t: 'true', f: 'false', 1: 'true', 0: 'false' }
export const Value = ({ v, type }: { v: string | null; type?: DbColumn['type'] }) =>
  type === 'bool' && v !== null && YES[v] ? <span className={v === 't' || v === '1' ? undefined : 'faint'}>{YES[v]}</span> :
  v === null ? <span className="db-null">NULL</span> : v === '' ? <span className="db-empty">empty</span> : v.length > 30 ? <span className="fade-end">{v.slice(0, 300)}</span> : <>{v}</>
