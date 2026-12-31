import React, { useCallback, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Download, Files } from 'lucide-react'
import { Checkbox } from './fields'
import { SelectAll, SelectionDock } from './table/selection'
import { type BulkAction } from './table/types'
import { saveRows, tableFormats } from './table-files'

/**
 * Tick boxes for a list a screen draws by itself: the same boxes, “Select all” and bar as a DataTable has, and the list
 * as a table to download. Put `box(item)` in each row or card, `all` first in the
 * bar or heading the list has (without one leave it out: the dock can select all too), and `dock` beside the list.
 */
export function useTicks<T>({ items, idOf, noun, actions, table, name, anchor, loading }: {
  /** Being read: `all` has its place already, but can't be pressed. */
  loading?: boolean
  /** What is shown: a tick on what isn't there any more doesn't count. */
  items: T[]; idOf: (item: T) => string; noun: readonly [string, string]; actions?: (rows: T[]) => BulkAction<T>[]
  /** Its columns, by name, for a table of what is ticked. */
  table?: Record<string, (item: T) => unknown>
  /** What that file is called. */
  name?: string
  /** What the bar is centred over; else what holds `dock`. */
  anchor?: RefObject<HTMLElement | null>
}) {
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const last = useRef<string | null>(null), shift = useRef(false), own = useRef<HTMLElement | null>(null)
  const mark = useCallback((el: HTMLElement | null) => { own.current = el?.parentElement ?? null }, [])
  const rows = useMemo(() => items.filter(i => ticked.has(idOf(i))), [items, ticked])
  const clear = () => { setTicked(new Set()); last.current = null }
  const tick = (id: string, on: boolean) => {
    const ids = items.map(idOf), from = shift.current && last.current ? ids.indexOf(last.current) : -1, to = ids.indexOf(id)
    const range = from < 0 ? [id] : ids.slice(Math.min(from, to), Math.max(from, to) + 1)
    setTicked(was => { const next = new Set(was); for (const r of range) on ? next.add(r) : next.delete(r); return next })
    last.current = id
  }
  const box = (item: T): ReactNode => {
    const id = idOf(item)
    return <span className="dt-pick" data-tick={id} onPointerDownCapture={e => { shift.current = e.shiftKey }} onKeyDownCapture={e => { shift.current = e.shiftKey }}>
      <Checkbox aria-label="Select" checked={ticked.has(id)} onChange={on => tick(id, on)} /></span>
  }
  const list = rows.length ? actions?.(rows) ?? [] : [], save = list.find(a => a.id === 'download')
  const all: BulkAction<T> | null = !table ? null : {
    id: 'download', label: 'Download', icon: <Download size={15} />, ...save,
    formats: [...(save ? save.formats?.length ? save.formats : [{ value: '', label: 'Files as they are', icon: <Files size={14} /> }] : []), ...tableFormats('The selected rows', save?.formats)],
    run: (r, done, format = '') => { if (format.startsWith('table:')) void saveRows(name ?? noun[1], [Object.keys(table), ...r.map(x => Object.values(table).map(v => v(x)))], format); else save?.run(r, done, format || undefined) },
  }
  return {
    box, clear, rows, isTicked: (item: T) => ticked.has(idOf(item)),
    all: <SelectAll count={rows.length} total={loading ? 0 : items.length} noun={noun} onChange={on => (on ? setTicked(new Set(items.map(idOf))) : clear())} />,
    dock: <><span hidden ref={mark} /><SelectionDock anchor={anchor ?? own} count={rows.length} total={items.length} noun={noun} rows={rows} onClear={clear}
      onSelectAll={rows.length < items.length ? () => setTicked(new Set(items.map(idOf))) : undefined} actions={!all ? list : save ? list.map(a => (a === save ? all : a)) : [...list, all]} /></>,
  }
}

/** A row with its box in front, for rows that are drawn by a component of their own. */
export const TickRow = ({ box, children }: { box: ReactNode; children: ReactNode }) => (box ? <div className="tick-row">{box}{children}</div> : <>{children}</>)
