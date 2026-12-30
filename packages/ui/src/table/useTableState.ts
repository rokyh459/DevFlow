import { useEffect, useMemo, useRef, useState } from 'react'
import { useGhosted } from '../Ghost'
import { applyFilters, applySearch, applySort, countOptions, EMPTY_STATE, isDateFilter, isDefaultState, PAGE_SIZES, pageCountOf, readPrefs, writePrefs, type TableOptionFilter, type TablePrefs, type TableState, type TableView } from '../table-model'
import type { DataTableProps } from './types'

/** What is asked of a table and what comes of it: search, filters, order and page, the view the person chose, and the rows to show. */
export function useTableState<T>(props: DataTableProps<T>) {
  const {
    data, columns, getRowId, filters = [], groupBy, pageSizes = PAGE_SIZES, defaultState, onStateChange, defaultView = 'table',
    cards = true, table = true, persistKey, loading: firstLoad, views, more, pageKey,
  } = props

  /* ── Query state ── */
  const [initial] = useState<TableState>(() => ({ ...EMPTY_STATE, pageSize: pageSizes.includes(10) ? 10 : pageSizes[0], ...defaultState }))
  const [state, setState] = useState(initial)
  const update = (patch: Partial<TableState>) => setState(was => {
    const next = { ...was, ...patch }
    onStateChange?.(next)
    return next
  })

  const [shownKey, setShownKey] = useState(pageKey)
  if (shownKey !== pageKey) { setShownKey(pageKey); setState(was => ({ ...was, page: 1 })) }

  /* ── Remembered preferences ── */
  const [prefs, setPrefs] = useState<TablePrefs>(() => ({
    view: defaultView, density: 'comfortable', hidden: columns.filter(c => c.hiddenByDefault).map(c => c.id),
    ...(persistKey ? readPrefs(persistKey) : {}),
  }))
  const setPref = (patch: Partial<TablePrefs>) => setPrefs(was => {
    const next = { ...was, ...patch }
    if (persistKey) writePrefs(persistKey, next)
    return next
  })
  const offered = [...(views ?? []).map(v => v.id), ...(table ? ['table'] : []), ...(cards ? ['cards'] : [])]
  const view: TableView = offered.includes(prefs.view) ? prefs.view : offered.includes(defaultView) ? defaultView : (offered[0] as TableView) ?? 'table'
  const own = views?.find(v => v.id === view)
  const visible = columns.filter(c => !prefs.hidden.includes(c.id))
  // The leading column (the card title, else the first) keeps a readable width; the table scrolls rather than crush it.
  const lead = visible.find(c => c.card === 'title') ?? visible[0]

  /* ── Rows ── */
  const optionFilters = filters.filter((f): f is TableOptionFilter<T> => !isDateFilter(f))
  const { rows, counts } = useMemo(() => {
    const searched = applySearch(data, columns, state.search)
    // Each filter's options are counted against every other filter, so an option never reads 0 just for being unpicked.
    const counts = Object.fromEntries(optionFilters.map(f => [f.id, countOptions(applyFilters(searched, filters.filter(o => o.id !== f.id), state.filters), f)]))
    return { rows: applySort(applyFilters(searched, filters, state.filters), columns, state.sort), counts }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, columns, filters, state.search, state.filters, state.sort])
  const total = rows.length
  // With more to come there is at least one row past these, so a page for it; not while that page can't be fetched.
  const pageCount = pageCountOf(total + (more && !more.failed ? 1 : 0), state.pageSize)
  const page = Math.min(Math.max(1, state.page), pageCount)
  const pageRows = rows.slice((page - 1) * state.pageSize, page * state.pageSize)
  const pageIds = pageRows.map(getRowId)
  const short = !!more && !more.failed && !firstLoad && total < page * state.pageSize
  const ghosted = useGhosted()
  useEffect(() => { if (short && !more!.loading && !ghosted) more!.load() }, [short, more?.loading, total])
  // With rows while it is still loading, those are stand-ins: they are drawn as the skeleton.
  const standIn = !!firstLoad && data.length > 0, waited = useRef(standIn)
  if (standIn) waited.current = true
  const loading = (firstLoad && !standIn) || (short && !pageRows.length)
  const groups = groupBy
    ? [...new Set(pageRows.map(groupBy))].map(g => ({ group: g, rows: pageRows.filter(r => groupBy(r) === g) }))
    : [{ group: '', rows: pageRows }]
  const canReset = !isDefaultState(state, initial)
  const narrowed = !!state.search || Object.values(state.filters).some(v => v.some(Boolean))
  const reset = () => update({ ...initial, pageSize: state.pageSize, page: 1 })

  return { state, update, prefs, setPref, offered, view, own, visible, lead, rows, counts, total, page, pageCount, pageRows, pageIds, standIn, waited, loading, groups, canReset, narrowed, reset }
}
export type TableData<T> = ReturnType<typeof useTableState<T>>
