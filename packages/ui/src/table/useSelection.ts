import { useEffect, useMemo, useRef, useState } from 'react'
import type { DataTableProps } from './types'

/** The rows that are ticked: one by one, a range with Shift, a page, or all. */
export function useSelection<T>({ data, getRowId }: Pick<DataTableProps<T>, 'data' | 'getRowId'>, rows: T[], pageIds: string[]) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const sectionRef = useRef<HTMLElement>(null)
  const lastTicked = useRef<string | null>(null)
  const shiftHeld = useRef(false)
  // In the order they are shown; those a search or filter hides come after.
  const selectedRows = useMemo(() => {
    if (!selected.size) return []
    const on = (r: T) => selected.has(getRowId(r)), shown = new Set(rows)
    return [...rows.filter(on), ...data.filter(r => on(r) && !shown.has(r))]
  }, [rows, data, selected, getRowId])
  // Ticks for rows that no longer exist fall away.
  useEffect(() => {
    if (!selected.size) return
    const ids = new Set(data.map(getRowId))
    if ([...selected].some(id => !ids.has(id))) setSelected(new Set([...selected].filter(id => ids.has(id))))
  }, [data])
  const tick = (id: string, on: boolean) => {
    const next = new Set(selected)
    // Shift-click ticks (or unticks) every row between this one and the last one ticked on this page.
    // In a view of the screen's own, they go in the order they are on the page.
    const own = [...(sectionRef.current?.querySelectorAll<HTMLElement>('[data-tick]') ?? [])].map(el => el.dataset.tick!)
    const order = own.length ? own : pageIds
    const from = lastTicked.current ? order.indexOf(lastTicked.current) : -1
    const to = order.indexOf(id)
    const range = shiftHeld.current && from >= 0 && to >= 0 ? order.slice(Math.min(from, to), Math.max(from, to) + 1) : [id]
    for (const r of range) on ? next.add(r) : next.delete(r)
    lastTicked.current = id
    setSelected(next)
  }
  const pageTicked = pageIds.filter(id => selected.has(id)).length
  const tickPage = (on: boolean) => {
    const next = new Set(selected)
    for (const id of pageIds) on ? next.add(id) : next.delete(id)
    setSelected(next)
  }
  const clearSelection = () => { setSelected(new Set()); lastTicked.current = null }
  const selectAll = () => setSelected(new Set(rows.map(getRowId)))
  const tickCell = (id: string) => ({
    onPointerDownCapture: (e: React.PointerEvent) => { shiftHeld.current = e.shiftKey },
    onKeyDownCapture: (e: React.KeyboardEvent) => { shiftHeld.current = e.shiftKey },
  })
  return { selected, sectionRef, shiftHeld, selectedRows, tick, pageTicked, tickPage, clearSelection, selectAll, tickCell }
}
export type Selection<T> = ReturnType<typeof useSelection<T>>
