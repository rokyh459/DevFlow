import React, { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertTriangle, ArrowDown, ArrowUp, ArrowUpDown, Bookmark, CalendarRange, ChevronDown, ChevronLeft, ChevronRight, ChevronsDownUp, ChevronsLeft,
  ChevronsRight, ChevronsUpDown, Download, Files, LayoutGrid, Rows2, Rows4, RotateCcw, RefreshCw, Rows3, SlidersHorizontal, X,
} from 'lucide-react'
import { RangeCalendar } from './Calendar'
import { Art, type ArtName } from './Art'
import { Button, IconButton } from './Button'
import { cx, useMark, usePresence, useStableId } from './core'
import { Dropdown } from './Dropdown'
import { Menu, type MenuEntry } from './Menu'
import { saveRows, tableFormats } from './table-files'
import { Checkbox, SearchField, Segmented } from './fields'
import { WindowPanel, openWindow, refreshWindow } from './Windows'
import { Ghost, useGhosted } from './Ghost'
import { Popover } from './Popover'
import { ScrollArea } from './ScrollArea'
import { Tooltip } from './Tooltip'
import {
  applyFilters, applySearch, applySort, countOptions, EMPTY_STATE, isDateFilter, isDefaultState, isSortable, nextSort,
  PAGE_SIZES, pageCountOf, pageWindow, readPrefs, tableRows, writePrefs,
  type SavedView, type TableColumn, type TableDensity, type TableFilter, type TableOptionFilter, type TablePrefs, type TableSort, type TableState, type TableView,
} from './table-model'

export * from './table-model'

/**
 * Where a table under it puts its toolbar, so a screen with a heading of its own has one bar and not two.
 * Undefined: above its rows, as usual. Null: the heading isn't there yet.
 */
export const TableBar = createContext<HTMLElement | null | undefined>(undefined)

export interface BulkAction<T> {
  id: string
  label: string
  icon?: ReactNode
  danger?: boolean
  disabled?: boolean
  /** `clear` empties the selection, for an action that's done with it. */
  run: (rows: T[], clear: () => void, format?: string) => void
  /** What it can be made into: pressing it asks which, and `run` gets the value. */
  formats?: MenuEntry<string>[]
}

/** A way to show the rows that only one screen has (a board, a timeline). It gets what the search and filters leave. */
export interface TableCustomView<T> {
  id: string
  label: string
  icon: ReactNode
  /** Only the rows of the current page, with the pager under it. Without it: every row. */
  paged?: boolean
  /** False when it has an order of its own (a timeline), so none is offered. */
  sortable?: boolean
  /** `narrowed`: a search or filter is on, so this isn't everything there is. */
  render: (rows: T[], info: { narrowed: boolean; sorted: boolean; /** The box that ticks a row, while several are being selected; null otherwise. */ tick: (row: T) => ReactNode }) => ReactNode
}

export type CardTone = 'accent' | 'blue' | 'green' | 'amber' | 'red' | 'violet'

export interface DataTableProps<T> {
  data: T[]
  columns: TableColumn<T>[]
  getRowId: (row: T) => string
  /** The table's accessible name (and its caption). */
  label: string
  /** What a row is, singular and plural, for counts and empty states. */
  noun?: readonly [string, string]
  filters?: TableFilter<T>[]
  searchable?: boolean
  searchPlaceholder?: string
  /** The search is done elsewhere (a server): what is typed goes there, and the rows are shown as they come. */
  remoteSearch?: { value: string; onSearch: (text: string) => void }
  /**
   * The rows come from a server a part at a time, and how many there are isn't known. The pager offers one page past
   * what is here, and `load` is called when a page needs more. Null when everything is here.
   */
  more?: { load: () => void; loading: boolean; failed?: boolean } | null
  /** What the rows are of (a folder, a search): when it changes, the first page is shown. */
  pageKey?: string
  /** Makes rows expandable: the panel opens under the row (or at a card's foot). */
  renderDetail?: (row: T) => ReactNode
  /** Opens a row from a click anywhere on it, or Enter; its own links and buttons keep their clicks. */
  onRowOpen?: (row: T) => void
  /** Rows that can be dragged somewhere (onto a folder): what a drag carries, as a type and a value. */
  rowDrag?: (row: T) => { type: string; value: string } | undefined
  /** The row's own buttons or menu, at the row's end and a card's top. */
  rowActions?: (row: T) => ReactNode
  /** Tick rows (the default), in every view; a dock then offers the bulk actions and a download of them. */
  selectable?: boolean
  bulkActions?: (rows: T[]) => BulkAction<T>[]
  /**
   * Every list can be saved as a table; a 'download' among the bulk actions adds what it makes, and is offered for all
   * rows at once too. This does that instead when no filter is on, for a list that isn't all here: more pages, or
   * folders beside it. It says false for a format it leaves to the bulk action.
   */
  downloadAll?: (format?: string) => unknown
  /** The screen's own buttons, at the toolbar's end ("New issue"). */
  actions?: ReactNode
  /** Rows under headings, in the order each heading first appears on the page. */
  groupBy?: (row: T) => string
  pageSizes?: number[]
  defaultState?: Partial<TableState>
  onStateChange?: (state: TableState) => void
  defaultView?: TableView
  /** Offer the cards view (default true). */
  cards?: boolean
  /** Offer the table view (default true). With `cards` off too and one own view, there is no view switch. */
  table?: boolean
  /** The picture that leads a row's card: what kind of thing it is, in its colour. The title's own icon then steps aside. */
  cardIcon?: (row: T) => { icon: ReactNode; tone?: CardTone }
  /** The screen's own card, in place of the one made of the columns. */
  renderCard?: (row: T, tick: ReactNode) => ReactNode
  /** Class of the list those cards are in: its grid. */
  cardsClassName?: string
  /** The screen's own views, before the table and the cards. */
  views?: TableCustomView<T>[]
  /** Between the toolbar and the rows: the line that adds one. */
  top?: ReactNode
  /** First in the toolbar, before the search: a switch that picks what the table holds. */
  lead?: ReactNode
  /** Names the file of a table download; else the label does. */
  exportName?: string
  /** Remembers view, density and hidden columns in this browser under this key. */
  persistKey?: string
  /** Offer to keep a search with its filters under a name. Needs a persistKey. */
  savable?: boolean
  loading?: boolean
  error?: string | null
  onReload?: () => void
  reloading?: boolean
  /** When there are no rows at all (not "none match"). */
  empty?: { art?: ArtName; title?: string; body?: ReactNode; action?: ReactNode }
  /** Caps the table's height; it then scrolls inside with the header pinned. */
  maxHeight?: string
  className?: string
}

const plural = (n: number, noun: readonly [string, string]) => `${n.toLocaleString()} ${n === 1 ? noun[0] : noun[1]}`
const INTERACTIVE = 'a, button, input, select, textarea, label, [role="checkbox"], [role="combobox"], [role="menuitem"]'

/**
 * A table that searches, filters (with counts), sorts, pages, groups, expands rows, selects them (shift-click
 * for a range) with bulk actions, hides columns, switches density and between table and cards, downloads as Excel, CSV, JSON or
 * Markdown, and shows loading, error, empty and no-match states. Everything runs on the rows it's given.
 *
 * Keyboard: ↑ ↓ move between rows, Enter opens one, Space ticks it; Escape clears the selection.
 */
export function DataTable<T>(props: DataTableProps<T>) {
  // Another key is another table: it starts from its own remembered view, not the one that was here before it.
  return <KeyedTable key={props.persistKey} {...props} />
}

function KeyedTable<T>(props: DataTableProps<T>) {
  const {
    data, columns, getRowId, label, noun = ['row', 'rows'], filters = [], searchable = true, searchPlaceholder = 'Search…',
    renderDetail, onRowOpen, rowDrag, rowActions, selectable = true, bulkActions, downloadAll, actions, groupBy, pageSizes = PAGE_SIZES,
    defaultState, onStateChange, defaultView = 'table', cards = true, table = true, exportName, persistKey, loading: firstLoad, error, onReload, reloading,
    empty, maxHeight, className, renderCard, cardIcon, cardsClassName, views, top, lead: leadSlot, remoteSearch, more, pageKey, savable,
  } = props
  const uid = useStableId()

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


  /* ── Selection ── */
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const sectionRef = useRef<HTMLElement>(null)
  const lastTicked = useRef<string | null>(null)
  const shiftHeld = useRef(false)
  // In the order they are shown; those a search or filter hides come after.
  const selectedRows = useMemo(() => {
    const on = (r: T) => selected.has(getRowId(r)), shown = new Set(rows)
    return selected.size ? [...rows.filter(on), ...data.filter(r => on(r) && !shown.has(r))] : []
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

  /* ── Expanded rows ── */
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const toggleOpen = (id: string) => setExpanded(was => { const n = new Set(was); n.has(id) ? n.delete(id) : n.add(id); return n })

  /* ── Download ── */
  /** The bulk actions with a download that has the table's own formats too. */
  const actionsFor = (which: T[], some: boolean): BulkAction<T>[] => {
    const list = bulkActions?.(which) ?? [], own = list.find(a => a.id === 'download')
    const all: BulkAction<T> = {
      id: 'download', label: 'Download', icon: <Download size={15} />, ...own,
      formats: [...(own ? own.formats?.length ? own.formats : [{ value: '', label: 'Files as they are', icon: <Files size={14} /> }] : []), ...tableFormats(some ? 'The selected rows' : 'This list', own?.formats)],
      run: (r, clear, format = '') => { if (format.startsWith('table:')) void saveRows(`${exportName ?? label}${some ? ' (selected)' : ''}`, tableRows(r, visible), format); else own?.run(r, clear, format || undefined) },
    }
    return own ? list.map(a => (a === own ? all : a)) : [...list, all]
  }
  const downloads = selectable && !firstLoad && !error && total > 0 ? actionsFor(rows, false).find(a => a.id === 'download') : undefined

  /* ── Saved searches ── */
  const saved = prefs.saved ?? []
  const savedNow = saved.find(v => isDefaultState({ ...state, ...v }, { ...state }))

  /* ── Row interaction ── */
  const tbody = useRef<HTMLTableSectionElement>(null)
  const rowHandlers = (row: T, id: string) => ({
    tabIndex: onRowOpen || selectable ? 0 : undefined,
    ...(rowDrag?.(row) ? {
      draggable: true,
      onDragStart: (e: React.DragEvent<HTMLElement>) => {
        const d = rowDrag(row)
        if (!d) return
        e.dataTransfer.setData(d.type, d.value); e.dataTransfer.effectAllowed = 'move'
      },
    } : {}),
    onClick: (e: React.MouseEvent<HTMLElement>) => {
      if ((e.target as Element).closest(INTERACTIVE) || window.getSelection()?.toString()) return
      onRowOpen?.(row)
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
      if (e.target !== e.currentTarget) return
      if (e.key === 'Enter' && onRowOpen) { e.preventDefault(); onRowOpen(row) }
      else if (e.key === ' ' && selectable) { e.preventDefault(); shiftHeld.current = e.shiftKey; tick(id, !selected.has(id)) }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const all = [...(e.currentTarget.parentElement?.closest('.dt')?.querySelectorAll<HTMLElement>('[data-row]') ?? [])]
        all[all.indexOf(e.currentTarget) + (e.key === 'ArrowDown' ? 1 : -1)]?.focus()
      }
    },
  })
  const tickCell = (id: string) => ({
    onPointerDownCapture: (e: React.PointerEvent) => { shiftHeld.current = e.shiftKey },
    onKeyDownCapture: (e: React.KeyboardEvent) => { shiftHeld.current = e.shiftKey },
  })

  /** For the screen's own rows and cards: their box. */
  const tickOf = (row: T): ReactNode => {
    if (!selectable) return null
    const id = getRowId(row)
    return <span className="dt-pick" data-tick={id} {...tickCell(id)}><Checkbox aria-label="Select" checked={selected.has(id)} onChange={on => tick(id, on)} /></span>
  }

  const detailId = (id: string) => `${uid}-d-${id}`
  const colSpan = visible.length + (selectable ? 1 : 0) + (renderDetail ? 1 : 0) + (rowActions ? 1 : 0)
  const sort = (s: TableSort | null) => update({ sort: s, page: 1 })

  /* ── Body ── */
  let body: ReactNode
  if (error) {
    body = (
      <Empty icon={<AlertTriangle size={20} />} tone="red" title={`Couldn't load ${noun[1]}`} body={error}
        action={onReload && <Button size="s" icon={<RefreshCw size={14} />} onClick={onReload}>Try again</Button>} />
    )
  } else if (!loading && total === 0) {
    // There are rows, just none in this view: say so, and offer the way back (the default view can filter too).
    body = data.length && canReset
      ? <Empty art="search" title={`No ${noun[1]} match`} body="Try fewer filters."
          action={<Button size="s" icon={<RotateCcw size={14} />} onClick={reset}>Reset search and filters</Button>} />
      : data.length && narrowed
      ? <Empty art={empty?.art ?? 'tasks'} title={`No ${noun[1]} here`} body={`None of the ${plural(data.length, noun)} are in this view.`}
          action={<Button size="s" onClick={() => update({ search: '', filters: {}, page: 1 })}>Show all {noun[1]}</Button>} />
      : <Empty art={empty?.art ?? 'tasks'} title={empty?.title ?? `No ${noun[1]} yet`} body={empty?.body} action={empty?.action} />
  } else if (own && !loading) {
    body = <div className={cx('dt-own', reloading && 'dt-reloading')}>{own.render(own.paged ? pageRows : rows, { narrowed, sorted: !!state.sort, tick: tickOf })}</div>
  } else if (view === 'cards' && renderCard && !loading) {
    body = <div className={cx(cardsClassName ?? 'dt-cards', reloading && 'dt-reloading')}>{pageRows.map(r => <React.Fragment key={getRowId(r)}>{renderCard(r, tickOf(r))}</React.Fragment>)}</div>
  } else if (view === 'cards') {
    body = (
      <div className={cx('dt-cards-wrap', reloading && 'dt-reloading')}>
        {loading ? (
          <ul className="dt-cards">{[0, 1, 2].map(i => (
            <li key={i} className="dt-card-li" aria-hidden="true">
              <div className="item-card dt-card dt-card-loading">
                <div className="dt-card-head">
                  <span className="dt-card-tile" />
                  <div className="dt-card-titles">
                    <span className="dt-bar" style={{ width: `${[70, 55, 80][i]}%`, height: '0.875rem' }} />
                    <span className="dt-bar" style={{ width: `${[45, 60, 35][i]}%` }} />
                  </div>
                </div>
              </div>
            </li>
          ))}</ul>
        ) : groups.map(({ group, rows: gr }) => (
          <section key={group || '_'} className="dt-card-group">
            {group && <h3 className="dt-card-group-head">{group}<span>{gr.length}</span></h3>}
            <ul className="dt-cards">
              {gr.map(row => {
                const id = getRowId(row)
                return (
                  <li key={id} className="dt-card-li">
                    <RowCard row={row} id={id} columns={visible} selectable={selectable} selected={selected.has(id)}
                      onTick={on => tick(id, on)} tickProps={tickCell(id)} rowActions={rowActions} renderDetail={renderDetail} icon={cardIcon?.(row)}
                      windowId={detailId(id)} handlers={rowHandlers(row, id)}
                      clickable={!!onRowOpen} />
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </div>
    )
  } else {
    body = (
      <div className="dt-frame">
        <ScrollArea axis={maxHeight ? 'both' : 'x'} className="dt-scroll" style={maxHeight ? { maxHeight } : undefined} focusable={false}>
          <table className={cx('dt-table', reloading && 'dt-reloading')} data-density={prefs.density} aria-busy={loading || reloading || undefined}>
            <caption className="sr-only">{label}</caption>
            <colgroup>
              {selectable && <col className="dt-col-tick" />}
              {renderDetail && <col className="dt-col-tick" />}
              {visible.map(c => <col key={c.id} style={c.width ? { width: c.width } : undefined} />)}
              {rowActions && <col className="dt-col-actions" />}
            </colgroup>
            <thead className="sticky-head">
              <tr>
                {selectable && (
                  <th className="dt-tick" scope="col">
                    <Checkbox aria-label="Select all rows on this page" checked={pageTicked > 0 && pageTicked === pageIds.length}
                      indeterminate={pageTicked > 0 && pageTicked < pageIds.length} onChange={tickPage} disabled={loading || !pageIds.length} />
                  </th>
                )}
                {renderDetail && <th className="dt-tick" scope="col"><span className="sr-only">Details</span></th>}
                {visible.map(c => {
                  const active = state.sort?.id === c.id ? state.sort.direction : null
                  return (
                    <th key={c.id} scope="col" data-align={c.align} className={cx(c === lead && 'dt-lead', c.className)}
                      aria-sort={active ? (active === 'asc' ? 'ascending' : 'descending') : undefined}>
                      {isSortable(c) ? (
                        <button type="button" className="dt-sort" data-active={active || undefined} onClick={() => sort(nextSort(state.sort, c.id))}
                          aria-label={`${c.header}: ${active === 'asc' ? 'sorted ascending, sort descending' : active === 'desc' ? 'sorted descending, clear sort' : 'sort ascending'}`}>
                          <span>{c.header}</span>
                          {active === 'asc' ? <ArrowUp size={13} /> : active === 'desc' ? <ArrowDown size={13} /> : <ArrowUpDown size={13} className="dt-sort-idle" />}
                        </button>
                      ) : c.header}
                    </th>
                  )
                })}
                {rowActions && <th className="dt-actions" scope="col"><span className="sr-only">Actions</span></th>}
              </tr>
            </thead>
            <tbody ref={tbody}>
              {loading
                ? [0, 1, 2, 3].map(i => (
                    <tr key={i} aria-hidden="true" className="dt-loading-row">
                      {selectable && <td className="dt-tick"><span className="dt-box" /></td>}
                      {renderDetail && <td className="dt-tick" />}
                      {visible.map((c, j) => <td key={c.id} data-align={c.align}><span className="dt-bar" style={{ width: `${[70, 45, 55, 35][(i + j) % 4]}%` }} /></td>)}
                      {rowActions && <td className="dt-actions" />}
                    </tr>
                  ))
                : groups.flatMap(({ group, rows: gr }) => [
                    group ? (
                      <tr key={`g:${group}`} className="dt-group">
                        <th scope="colgroup" colSpan={colSpan}>{group}<span>{gr.length}</span></th>
                      </tr>
                    ) : null,
                    ...gr.flatMap(row => {
                      const id = getRowId(row)
                      const isOpen = expanded.has(id)
                      return [
                        <tr key={id} data-row={id} data-selected={selected.has(id) || undefined} data-open={isOpen || undefined}
                          data-clickable={onRowOpen ? '' : undefined} {...rowHandlers(row, id)}>
                          {selectable && (
                            <td className="dt-tick" {...tickCell(id)}>
                              <Checkbox aria-label="Select row" checked={selected.has(id)} onChange={on => tick(id, on)} tabIndex={-1} />
                            </td>
                          )}
                          {renderDetail && (
                            <td className="dt-tick">
                              <ExpandButton open={isOpen} controls={detailId(id)} onToggle={() => toggleOpen(id)} />
                            </td>
                          )}
                          {visible.map(c => <td key={c.id} data-column={c.id} data-align={c.align} className={cx(c === lead && 'dt-lead', c.className)}>{c.cell(row)}</td>)}
                          {rowActions && <td className="dt-actions">{rowActions(row)}</td>}
                        </tr>,
                        renderDetail ? <DetailRow key={`${id}:d`} id={detailId(id)} open={isOpen} colSpan={colSpan} lead={selectable ? 2 : 1}>{() => renderDetail(row)}</DetailRow> : null,
                      ]
                    }),
                  ])}
            </tbody>
          </table>
        </ScrollArea>
        {!firstLoad && total > 0 && (
          <Pager page={page} open={!!more} pageCount={pageCount} pageSize={state.pageSize} pageSizes={pageSizes} total={total} noun={noun}
            onPage={p => update({ page: p })} onPageSize={s => update({ pageSize: s, page: 1 })} />
        )}
      </div>
    )
  }

  return (
    <section ref={sectionRef} className={cx('dt', className)} aria-label={label} data-view={view}>
      <Toolbar
        search={remoteSearch ? remoteSearch.value : state.search} onSearch={remoteSearch ? remoteSearch.onSearch : s => update({ search: s, page: 1 })} wait={remoteSearch ? 400 : 120} searchable={searchable} searchPlaceholder={searchPlaceholder}
        filters={filters} active={state.filters} counts={counts}
        onFilter={(id, values) => update({ filters: { ...state.filters, [id]: values }, page: 1 })}
        onClearFilters={() => update({ filters: {}, page: 1 })}
        canReset={canReset} onReset={reset} onReload={onReload} reloading={reloading}
        saved={savable && persistKey ? { list: saved, now: savedNow, canSave: canReset && !savedNow,
          open: v => update({ search: v.search, filters: v.filters, sort: v.sort, page: 1 }),
          save: name => setPref({ saved: [...saved.filter(v => v.name !== name), { name, search: state.search, filters: Object.fromEntries(Object.entries(state.filters).filter(([, v]) => v.some(Boolean))), sort: state.sort }] }),
          remove: name => setPref({ saved: saved.filter(v => v.name !== name) }) } : undefined}
        view={view} onView={offered.length > 1 ? v => setPref({ view: v }) : undefined}
        views={[...(views ?? []), { id: 'table', label: 'Table', icon: <Rows3 size={14} /> }, ...(cards ? [{ id: 'cards', label: 'Cards', icon: <LayoutGrid size={14} /> }] : [])]}
        options={view === 'table' || (view === 'cards' && !renderCard)} canSort={own?.sortable !== false}
        columns={columns} hidden={prefs.hidden} onHidden={hidden => setPref({ hidden })}
        density={prefs.density} onDensity={density => setPref({ density })}
        expand={renderDetail && view === 'table' ? { all: () => setExpanded(new Set(pageIds)), none: () => setExpanded(new Set()), any: expanded.size > 0 } : undefined}
        actions={actions} lead={leadSlot}
        all={selectable && view !== 'table' && <SelectAll count={selectedRows.length} total={loading || standIn || error ? 0 : total} noun={noun} onChange={on => (on ? setSelected(new Set(rows.map(getRowId))) : clearSelection())} />}
        sortable={columns.filter(isSortable)} sort={state.sort} onSort={sort}
        download={downloads && { label: narrowed ? `Download ${total.toLocaleString()}` : 'Download all', title: narrowed ? `Download the ${plural(total, noun)} shown` : `Download all ${noun[1]}`, formats: downloads.formats!,
          run: f => { if (!downloadAll || narrowed || f.startsWith('table:') || downloadAll(f || undefined) === false) downloads.run(rows, () => {}, f) } }}
      />
      {top}
      {waited.current ? <Ghost on={standIn}>{body}</Ghost> : body}
      {(view === 'cards' || own?.paged) && !firstLoad && !error && total > 0 && (
        <Pager page={page} open={!!more} pageCount={pageCount} pageSize={state.pageSize} pageSizes={pageSizes} total={total} noun={noun} detached
          onPage={p => update({ page: p })} onPageSize={s => update({ pageSize: s, page: 1 })} />
      )}
      {selectable && (
        <SelectionDock anchor={sectionRef} count={selectedRows.length} total={total} noun={noun}
          onSelectAll={selectedRows.length < total ? () => setSelected(new Set(rows.map(getRowId))) : undefined}
          actions={selectedRows.length ? actionsFor(selectedRows, true) : []} rows={selectedRows} onClear={clearSelection} />
      )}
    </section>
  )
}

/* ════════════════════════════ Toolbar ════════════════════════════ */

function Toolbar<T>(p: {
  search: string; onSearch: (s: string) => void; wait: number; searchable: boolean; searchPlaceholder: string
  filters: TableFilter<T>[]; active: Record<string, string[]>; counts: Record<string, Map<string, number>>
  onFilter: (id: string, values: string[]) => void; onClearFilters: () => void
  canReset: boolean; onReset: () => void; onReload?: () => void; reloading?: boolean
  view: TableView; onView?: (v: TableView) => void; views: { id: string; label: string; icon: ReactNode }[]
  /** Columns and density mean something in this view; and so does an order. */
  options: boolean; canSort: boolean
  columns: TableColumn<T>[]; hidden: string[]; onHidden: (hidden: string[]) => void
  density: TableDensity; onDensity: (d: TableDensity) => void
  expand?: { all: () => void; none: () => void; any: boolean }
  actions?: ReactNode; lead?: ReactNode
  /** The box that ticks everything, in a view with no heading to hold it. */
  all?: ReactNode
  sortable: TableColumn<T>[]; sort: TableSort | null; onSort: (s: TableSort | null) => void
  download?: { label: string; title: string; formats: MenuEntry<string>[]; run: (format: string) => void }
  saved?: SavedProps
}) {
  // A typed search is applied a beat later, so a long list doesn't re-filter on every keystroke.
  const [text, setText] = useState(p.search)
  useEffect(() => setText(p.search), [p.search])
  useEffect(() => {
    if (text === p.search) return
    const t = setTimeout(() => p.onSearch(text), p.wait)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text])

  const chips = p.filters.flatMap(f => {
    const picked = p.active[f.id] ?? []
    if (isDateFilter(f)) {
      const [from, to] = picked
      if (!from && !to) return []
      return [{ key: f.id, label: f.label, value: from && to ? `${short(from)} – ${short(to)}` : from ? `from ${short(from)}` : `until ${short(to)}`, remove: () => p.onFilter(f.id, []) }]
    }
    return f.options.filter(o => picked.includes(o.value)).map(o => ({
      key: `${f.id}:${o.value}`, label: f.label, value: o.label, remove: () => p.onFilter(f.id, picked.filter(v => v !== o.value)),
    }))
  })

  const bar = useContext(TableBar)
  const head = (
      <div className="dt-head">
        {p.lead && <div className="dt-lead">{p.lead}</div>}
        {p.all}
        {p.searchable && (
          <SearchField wrapperClassName="dt-search" value={text} onChange={setText} placeholder={p.searchPlaceholder} aria-label="Search" size="s" />
        )}
        {(p.filters.length > 0 || p.canReset) && (
        <ScrollArea axis="x" className="dt-filters" innerClassName="dt-filters-inner" focusable={false}>
        {p.filters.map(f => isDateFilter(f)
          ? <DateFilter key={f.id} label={f.label} value={p.active[f.id] ?? []} onChange={v => p.onFilter(f.id, v)} />
          : (
            <Dropdown key={f.id} multiple size="s" variant="ghost" className="dt-filter" prefix={f.label} label={`Filter by ${f.label}`}
              value={p.active[f.id] ?? []} onChange={v => p.onFilter(f.id, v)}
              options={f.options.map(o => ({ value: o.value, label: o.label, icon: o.icon, count: p.counts[f.id]?.get(o.value) ?? 0 }))} />
          ))}
        {p.canReset && (
          <button type="button" className="dt-reset" onClick={p.onReset}><RotateCcw size={13} />Reset</button>
        )}
        </ScrollArea>
        )}
        <div className="dt-tools">
        {p.canSort && p.sortable.length > 0 && (
          <Dropdown size="s" variant="ghost" className="dt-filter" prefix="Sort" label="Sort by" allowEmpty="Usual order"
            value={p.sort ? `${p.sort.id}:${p.sort.direction}` : null}
            onChange={v => { if (!v) return p.onSort(null); const [id, direction] = v.split(':'); p.onSort({ id, direction: direction as 'asc' | 'desc' }) }}
            options={p.sortable.flatMap(c => [{ value: `${c.id}:asc`, label: `${c.header} ↑` }, { value: `${c.id}:desc`, label: `${c.header} ↓` }])} />
        )}
        {p.saved && (p.saved.canSave || p.saved.list.length > 0) && <SavedViews {...p.saved} />}
        {p.download && <Menu label={p.download.title} placement="bottom-end" items={p.download.formats} onPick={p.download.run}
          trigger={t => <Button size="s" variant="ghost" className="dt-download" icon={<Download size={15} />} aria-label={p.download!.title} title={p.download!.title} {...t}><span>{p.download!.label}</span></Button>} />}
        {p.onReload && (
          <IconButton small variant="ghost" label="Reload" onClick={p.onReload} aria-busy={p.reloading || undefined}>
            <RefreshCw size={15} className={cx(p.reloading && 'dt-spin')} />
          </IconButton>
        )}
        {p.onView && (
          <Segmented size="s" label="View" value={p.view} onChange={v => p.onView!(v)}
            options={p.views.map(v => ({ value: v.id, label: <span className="sr-only">{v.label}</span>, icon: <span className="dt-view-icon" title={v.label}>{v.icon}</span> }))} />
        )}
        {p.options && <ViewOptions {...p} />}
        </div>
        {p.actions && <div className="dt-actions-slot">{p.actions}</div>}
      </div>
  )
  return (
    <div className="dt-toolbar">
      {bar === undefined ? head : bar && createPortal(head, bar)}
      {chips.length > 0 && (
        <ul className="dt-chips" aria-label="Active filters">
          {chips.map(c => (
            <li key={c.key} className="dt-chip">
              <span className="muted">{c.label}:</span> {c.value}
              <button type="button" aria-label={`Remove ${c.label}: ${c.value}`} onClick={c.remove}><X size={11} /></button>
            </li>
          ))}
          <li><button type="button" className="link-btn dt-clear" onClick={p.onClearFilters}>Clear all</button></li>
        </ul>
      )}
    </div>
  )
}

interface SavedProps { list: SavedView[]; now?: SavedView; canSave: boolean; open: (v: SavedView) => void; save: (name: string) => void; remove: (name: string) => void }
/** Searches kept under a name: a click brings one back, and what is on now can be kept too. */
function SavedViews({ list, now, canSave, open, save, remove }: SavedProps) {
  const [name, setName] = useState('')
  return (
    <Popover label="Saved filters" placement="bottom-end" width="16.5rem" trigger={t => (
      <Tooltip content="Saved filters" labelOnly>
        <button type="button" {...t} className="btn ghost small icon dt-saved" aria-label="Saved filters" data-on={now ? '' : undefined}><Bookmark size={15} /></button>
      </Tooltip>
    )}>
      {close => (
        <div className="dt-pop">
          <div className="dt-pop-head">Saved filters</div>
          {list.length > 0 && <ul className="dt-saved-list">{list.map(v => (
            <li key={v.name}>
              <button type="button" className="dt-opt" aria-pressed={v === now} onClick={() => { open(v); close() }}><Bookmark size={14} /><span>{v.name}</span></button>
              <IconButton small variant="ghost" label={`Remove “${v.name}”`} onClick={() => remove(v.name)}><X size={13} /></IconButton>
            </li>
          ))}</ul>}
          {canSave ? (
            <form className="dt-saved-new" data-clean onSubmit={e => { e.preventDefault(); if (!name.trim()) return; save(name.trim()); setName(''); close() }}>
              <input className="input" value={name} onChange={e => setName(e.target.value)} placeholder="Name what is on now" aria-label="Name for these filters" maxLength={40} />
              <Button size="s" type="submit" variant="primary" disabled={!name.trim()}>Save</Button>
            </form>
          ) : !now && <p className="muted">Search or filter first.</p>}
        </div>
      )}
    </Popover>
  )
}

const short = (day: string) => new Date(`${day}T00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

function DateFilter({ label, value, onChange }: { label: string; value: string[]; onChange: (v: string[]) => void }) {
  const [from = '', to = ''] = value
  const on = !!(from || to)
  return (
    <Popover label={`${label} range`} placement="bottom-start" whole width="17.5rem" trigger={t => (
      <button type="button" {...t} className="dropdown-trigger dropdown-ghost small dt-filter" data-prefix="" data-placeholder={on ? undefined : 'true'}>
        <CalendarRange size={14} aria-hidden="true" />
        <span className="dropdown-value">{label}{on && <span className="dropdown-prefixed">: {from ? short(from) : '…'} – {to ? short(to) : '…'}</span>}</span>
        <ChevronDown size={14} className="dropdown-chevron" aria-hidden="true" />
      </button>
    )}>
      <div className="dt-pop">
        <div className="dt-pop-head">{label}</div>
        <RangeCalendar label={`${label} range`} value={[from, to]} onChange={onChange} />
        {on && <button type="button" className="link-btn" onClick={() => onChange([])}>Clear dates</button>}
      </div>
    </Popover>
  )
}

function ViewOptions<T>(p: {
  columns: TableColumn<T>[]; hidden: string[]; onHidden: (h: string[]) => void
  density: TableDensity; onDensity: (d: TableDensity) => void
  expand?: { all: () => void; none: () => void; any: boolean }
}) {
  const hideable = p.columns.filter(c => c.hideable !== false)
  const shownCount = p.columns.length - p.hidden.length
  const hiddenHere = hideable.filter(c => p.hidden.includes(c.id)).length
  return (
    <Popover label="Table options" width="15.5rem" className="dt-opts-pop" trigger={t => (
      <Tooltip content="Table options" labelOnly>
        <button type="button" {...t} className="btn ghost small icon" aria-label="Table options"><SlidersHorizontal size={15} /></button>
      </Tooltip>
    )}>
      <div className="dt-opts">
        <section className="dt-opts-sec">
          <h4 className="dt-pop-head">Density</h4>
          <Segmented size="s" label="Density" value={p.density} onChange={p.onDensity}
            options={[{ value: 'comfortable', label: 'Comfortable', icon: <Rows2 size={14} /> }, { value: 'compact', label: 'Compact', icon: <Rows4 size={14} /> }]} />
        </section>
        {hideable.length > 0 && (
          <section className="dt-opts-sec">
            <h4 className="dt-pop-head">
              Columns<span className="dt-pop-count">{hideable.length - hiddenHere}/{hideable.length}</span>
              {hiddenHere > 0 && <button type="button" className="dt-pop-link" onClick={() => p.onHidden(p.hidden.filter(h => !hideable.some(c => c.id === h)))}>Show all</button>}
            </h4>
            <ScrollArea className="dt-opts-cols" innerClassName="dt-opts-cols-inner" focusable={false}>
              {hideable.map(c => {
                const shown = !p.hidden.includes(c.id)
                return (
                  <Checkbox key={c.id} label={c.header} checked={shown} disabled={shown && shownCount === 1}
                    onChange={on => p.onHidden(on ? p.hidden.filter(h => h !== c.id) : [...p.hidden, c.id])} />
                )
              })}
            </ScrollArea>
          </section>
        )}
        {p.expand && (
          <section className="dt-opts-sec dt-opts-actions">
            <button type="button" className="dt-opt" onClick={p.expand.all}><ChevronsUpDown size={15} />Expand all on page</button>
            <button type="button" className="dt-opt" onClick={p.expand.none} disabled={!p.expand.any}><ChevronsDownUp size={15} />Collapse all</button>
          </section>
        )}
      </div>
    </Popover>
  )
}

/* ════════════════════════════ Rows ════════════════════════════ */

function ExpandButton({ open, controls, onToggle }: { open: boolean; controls: string; onToggle: () => void }) {
  return (
    <button type="button" className="dt-expand" aria-expanded={open} aria-controls={controls} aria-label={open ? 'Collapse row' : 'Expand row'} onClick={onToggle}>
      <ChevronRight size={14} />
    </button>
  )
}

/** The panel under an expanded row: it unfolds (height animates via grid rows) and folds before unmounting. */
function DetailRow({ id, open, colSpan, lead, children }: { id: string; open: boolean; colSpan: number; lead: number; children: () => ReactNode }) {
  const { mounted, state } = usePresence(open, 280)
  if (!mounted) return null
  return (
    <tr className="dt-detail-row" data-state={state}>
      <td colSpan={colSpan} style={{ '--dt-lead': lead } as React.CSSProperties}>
        <div className="dt-detail" id={id} data-state={state}><div className="dt-detail-inner"><div className="dt-sheet">{children()}</div></div></div>
      </td>
    </tr>
  )
}

function RowCard<T>({ row, id, columns, selectable, selected, onTick, tickProps, rowActions, renderDetail, windowId, handlers, clickable, icon }: {
  row: T; id: string; columns: TableColumn<T>[]; selectable: boolean; selected: boolean; onTick: (on: boolean) => void
  tickProps: Record<string, unknown>; rowActions?: (row: T) => ReactNode; renderDetail?: (row: T) => ReactNode
  windowId: string; handlers: Record<string, unknown>; clickable: boolean
  icon?: { icon: ReactNode; tone?: CardTone }
}) {
  const title = columns.find(c => c.card === 'title') ?? columns[0]
  const badge = columns.find(c => c.card === 'badge' && c !== title)
  const subtitle = columns.find(c => c.card === 'subtitle' && c !== title)
  const show = (c: TableColumn<T>) => (c.cardCell ?? c.cell)(row)
  // Only what there is to say: a column with nothing for this row isn't on its card.
  const filled = (cols: TableColumn<T>[]) => cols.map(c => ({ c, value: show(c) })).filter(x => x.value !== null && x.value !== undefined && x.value !== '' && x.value !== false)
  const meta = filled([...(subtitle ? [subtitle] : []), ...columns.filter(c => c.card === 'meta')])
  const when = meta.length > 1 && meta[meta.length - 1].c.align === 'end' ? meta.pop() : undefined
  const plain = filled(columns.filter(c => c.card === 'plain'))
  const fields = filled(columns.filter(c => c !== title && (!c.card || c.card === 'field')))
  const named = title?.sortValue?.(row)
  const details = renderDetail && <WindowPanel label="Details" name={typeof named === 'string' ? named : undefined} width={640} header={<span className="fade-end">{title?.cell(row)}</span>}>
    {subtitle && <div className="muted">{subtitle.cell(row)}</div>}
    <div className="dt-modal-detail">{renderDetail(row)}</div>
  </WindowPanel>
  useEffect(() => { if (details) refreshWindow(windowId, details) }, [row])
  return (
    <article className="item-card dt-card" data-row={id} data-selected={selected || undefined} data-clickable={clickable ? '' : undefined} data-icon={icon ? '' : undefined} {...handlers}>
      <div className="dt-card-head">
        {/* The box first, then what kind of thing it is. */}
        {(icon || selectable) && <span className="dt-card-lead">
          {selectable && <span className="dt-card-tick" {...tickProps}><Checkbox aria-label="Select" checked={selected} onChange={onTick} tabIndex={-1} /></span>}
          {icon && <span className={cx('dt-card-tile', icon.tone)} aria-hidden="true">{icon.icon}</span>}
        </span>}
        <div className="dt-card-titles">
          <h3 className="dt-card-title fade-end">{title?.cell(row)}</h3>
          {meta.length > 0 && <div className="dt-card-meta">
            <div className="dt-card-facts fade-end">{meta.map(({ c, value }) => <span key={c.id}>{value}</span>)}</div>
            {when && <span className="dt-card-when">{when.value}</span>}
          </div>}
        </div>
        {badge && <span className="dt-card-badge">{show(badge)}</span>}
        {rowActions && <span className="dt-card-actions">{rowActions(row)}</span>}
      </div>
      {fields.length > 0 && <dl className="dt-card-fields">
        {fields.map(({ c, value }) => <div key={c.id} className="dt-card-field"><dt>{c.header}</dt><dd>{value}</dd></div>)}
      </dl>}
      {plain.length > 0 && <div className="dt-card-plain">{plain.map(({ c, value }) => <React.Fragment key={c.id}>{value}</React.Fragment>)}</div>}
      {renderDetail && <div className="dt-card-foot">
        {/* Details open in a window: unfolding inside the grid would stretch or shove the neighbouring cards. */}
        <button type="button" className="dt-card-more" aria-haspopup="dialog" onClick={() => openWindow(details!, { id: windowId })}>
          Details<ChevronRight size={14} />
        </button>
      </div>}
    </article>
  )
}

function Empty({ icon, art, title, body, action, tone }: { icon?: ReactNode; art?: ArtName; title: string; body?: ReactNode; action?: ReactNode; tone?: 'red' }) {
  return (
    <div className="dt-empty" data-tone={tone} role={tone === 'red' ? 'alert' : undefined}>
      {art ? <Art name={art} /> : <span className="dt-empty-icon">{icon}</span>}
      <h3>{title}</h3>
      {body && <p>{body}</p>}
      {action && <div className="dt-empty-action">{action}</div>}
    </div>
  )
}

/* ════════════════════════════ Pager ════════════════════════════ */

export function Pager({ page, pageCount, pageSize, pageSizes, total, noun, onPage, onPageSize, detached, open, label = 'Pages' }: {
  page: number; pageCount: number; pageSize: number; pageSizes: number[]; total: number; noun: readonly [string, string]
  onPage: (p: number) => void; onPageSize?: (s: number) => void; detached?: boolean
  /** There are more than `total`, and nobody knows how many: "of 50+", and no way to the last page. */
  open?: boolean
  /** Its name for screen readers, where a page has more than one. */
  label?: string
}) {
  const from = (page - 1) * pageSize + 1
  const to = Math.min(total, page * pageSize)
  const list = useRef<HTMLOListElement>(null)
  const [thumb, setThumb] = useState<{ x: number; w: number } | null>(null)
  const [glide, setGlide] = useState(false)
  // The current page wears a pill that slides between numbers; the first placement doesn't slide.
  useLayoutEffect(() => {
    const ol = list.current
    if (!ol) return
    const place = () => {
      const el = ol.querySelector<HTMLElement>('[aria-current="page"]')
      setThumb(el ? { x: el.offsetLeft, w: el.offsetWidth } : null)
    }
    place()
    const ro = new ResizeObserver(place)
    ro.observe(ol)
    return () => ro.disconnect()
  }, [page, pageCount])
  useEffect(() => { if (thumb && !glide) { const r = requestAnimationFrame(() => setGlide(true)); return () => cancelAnimationFrame(r) } }, [thumb, glide])

  return (
    <nav className={cx('dt-pager', detached && 'detached')} aria-label={label}>
      <span className="dt-range-text" aria-live="polite">
        {from > to ? `Loading page ${page}…` : <><strong>{from.toLocaleString()}–{to.toLocaleString()}</strong> of {open ? `${total.toLocaleString()}+ ${noun[1]}` : plural(total, noun)}</>}
      </span>
      {pageSizes.length > 1 && (
        <label className="dt-size">
          <span className="muted">Rows</span>
          <Dropdown size="s" variant="ghost" label="Rows per page" value={String(pageSize)} onChange={v => v && onPageSize?.(Number(v))}
            options={pageSizes.map(n => ({ value: String(n), label: String(n) }))} />
        </label>
      )}
      {pageCount > 1 && (
        <div className="dt-steps">
          <Step label="First page" disabled={page === 1} onClick={() => onPage(1)}><ChevronsLeft size={15} /></Step>
          <Step label="Previous page" disabled={page === 1} onClick={() => onPage(page - 1)}><ChevronLeft size={15} /></Step>
          <ol ref={list} className="dt-pages">
            {thumb && <span className="dt-thumb" data-glide={glide || undefined} style={{ transform: `translateX(${thumb.x}px)`, width: thumb.w }} aria-hidden="true" />}
            {pageWindow(page, pageCount).map((n, i) => (
              <li key={n ?? `gap${i}`}>
                {n === null ? <span className="dt-gap" aria-hidden="true">…</span> : (
                  <button type="button" className="dt-page" aria-current={n === page ? 'page' : undefined} aria-label={`Page ${n}`} onClick={() => onPage(n)}>{n}</button>
                )}
              </li>
            ))}
          </ol>
          <Step label="Next page" disabled={page === pageCount} onClick={() => onPage(page + 1)}><ChevronRight size={15} /></Step>
          {!open && <Step label="Last page" disabled={page === pageCount} onClick={() => onPage(pageCount)}><ChevronsRight size={15} /></Step>}
        </div>
      )}
    </nav>
  )
}

const Step = ({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: ReactNode }) => (
  <button type="button" className="dt-page dt-step" aria-label={label} disabled={disabled} onClick={onClick}>{children}</button>
)

/* ════════════════════════════ Selection dock ════════════════════════════ */

const somethingOpen = () => !!document.querySelector('[role="menu"], [role="dialog"]:not(.dt-dock), [role="listbox"], dialog[open]')

/** Ticks every row or card there is, or none. It stands in the list's own bar, before the search, or in the heading; its words are in its tooltip. */
export function SelectAll({ count, total, noun, onChange }: { count: number; total: number; noun: readonly [string, string]; onChange: (on: boolean) => void }) {
  const name = !total ? 'Select all' : total === 1 ? `Select the ${noun[0]}` : `Select all ${plural(total, noun)}`
  return (
    <Tooltip content={name} side="bottom" labelOnly>
      <div className="dt-all"><Checkbox aria-label={name} label="Select all" disabled={!total} checked={total > 0 && count === total} indeterminate={count > 0 && count < total} onChange={() => onChange(count < total)} /></div>
    </Tooltip>
  )
}

/** While rows are ticked: a bar at the bottom of the screen, centred over the list, with the count and what to do. A screen with a list of its own can show it too. */
export function SelectionDock<T>({ anchor, count, total, noun, onSelectAll, actions, rows, onClear }: {
  anchor: React.RefObject<HTMLElement | null>; count: number; total: number; noun: readonly [string, string]; onSelectAll?: () => void
  actions: BulkAction<T>[]; rows: T[]; onClear: () => void
}) {
  const open = count > 0
  const { mounted, state } = usePresence(open, 200)
  // What it last showed stays while it slides away, so nothing changes under the pointer.
  const last = useRef({ count, actions, rows })
  if (open) last.current = { count, actions, rows }
  const shown = last.current
  const [box, setBox] = useState<{ left: number; width: number } | null>(null)
  useLayoutEffect(() => {
    if (!mounted) return
    const measure = () => {
      const el = anchor.current
      if (!el) return setBox(null)
      const r = el.getBoundingClientRect()
      setBox(was => (was && was.left === r.left && was.width === r.width ? was : { left: r.left, width: r.width }))
    }
    measure()
    const ro = new ResizeObserver(measure)
    if (anchor.current) ro.observe(anchor.current)
    addEventListener('resize', measure)
    return () => { ro.disconnect(); removeEventListener('resize', measure) }
  }, [mounted, anchor])
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !somethingOpen()) onClear() }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [open, onClear])
  useMark('rowsTicked', open && state === 'open')
  if (!mounted) return null
  const plain = shown.actions.filter(a => !a.danger)
  const danger = shown.actions.filter(a => a.danger)
  const button = (a: BulkAction<T>) => a.formats?.length ? (
    <Menu key={a.id} label={`${a.label} as`} placement="top" items={a.formats} onPick={f => a.run(shown.rows, onClear, f)}
      trigger={t => <button type="button" className="dt-dock-btn" disabled={a.disabled} {...t}>{a.icon}<span>{a.label}</span></button>} />
  ) : (
    <button key={a.id} type="button" className={cx('dt-dock-btn', a.danger && 'danger')} disabled={a.disabled} onClick={() => a.run(shown.rows, onClear)}>
      {a.icon}<span>{a.label}</span>
    </button>
  )
  return createPortal(
    <div className="dt-dock-wrap" style={box ? { left: box.left, width: box.width } : undefined}>
      <div className="dt-dock" role="toolbar" aria-label="Selected rows" data-state={open ? state : 'closed'}
        ref={el => { if (el) el.inert = !open }}>  {/* set directly: React 18 doesn't know the attribute */}
        <span className="dt-dock-count" aria-live="polite">
          <span className="dt-dock-num" key={shown.count}>{shown.count}</span>
          <span>of {plural(total, noun)} selected</span>
        </span>
        {onSelectAll && <button type="button" className="dt-dock-btn subtle" onClick={onSelectAll}>Select all {total.toLocaleString()}</button>}
        <span className="dt-dock-rule" aria-hidden="true" />
        {plain.map(button)}
        {danger.length > 0 && <span className="dt-dock-rule" aria-hidden="true" />}
        {danger.map(button)}
        <Tooltip content="Clear selection" shortcut="Esc" labelOnly>
          <button type="button" className="dt-dock-btn icon" aria-label="Clear selection" onClick={onClear}><X size={15} /></button>
        </Tooltip>
      </div>
    </div>,
    document.body,
  )
}

/** A long list a page at a time, with the table's pager under it. A list that fits on one page shows no pager. */
export function Paged<T>({ items, size = 20, noun, label, idOf, children }: {
  items: T[]; size?: number; noun: readonly [string, string]; label?: string; children: (page: T[]) => ReactNode
  /** For a list with a line to add to it: what was just added is shown, also when it lands on another page. */
  idOf?: (item: T) => string
}) {
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(size)
  const top = useRef<HTMLDivElement>(null)
  const count = Math.max(1, Math.ceil(items.length / pageSize))
  const at = Math.min(page, count)
  const known = useRef<Set<string> | null>(null)
  useEffect(() => {
    if (!idOf) return
    const ids = items.map(idOf), before = known.current
    known.current = new Set(ids)
    const added = before ? ids.filter(id => !before.has(id)) : []
    // Only what the person typed here: what an agent or a sync adds must not turn the page they read.
    if (added.length === 1 && document.activeElement?.closest('form')) setPage(Math.floor(ids.indexOf(added[0]) / pageSize) + 1)
  }, [items, idOf, pageSize])
  const go = (p: number) => { setPage(p); top.current?.scrollIntoView({ block: 'nearest' }) }
  return (
    <div ref={top} className="paged">
      {children(items.slice((at - 1) * pageSize, at * pageSize))}
      {items.length > size && <Pager page={at} pageCount={count} pageSize={pageSize} pageSizes={[size, size * 2, size * 5]} total={items.length} noun={noun} label={label}
        onPage={go} onPageSize={s => { setPageSize(s); setPage(1) }} detached />}
    </div>
  )
}
