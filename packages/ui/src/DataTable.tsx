import React, { useState, type ReactNode } from 'react'
import { AlertTriangle, LayoutGrid, RefreshCw, RotateCcw, Rows3 } from 'lucide-react'
import { Button } from './Button'
import { cx, useStableId } from './core'
import { Checkbox } from './fields'
import { Ghost } from './Ghost'
import { isDefaultState, isSortable, PAGE_SIZES, type TableSort } from './table-model'
import { CardRows } from './table/CardRows'
import { actionsFor } from './table/downloads'
import { Grid } from './table/Grid'
import { Pager } from './table/Pager'
import { rowHandlersOf } from './table/rowHandlers'
import { Empty } from './table/rows'
import { SelectAll, SelectionDock } from './table/selection'
import { Toolbar } from './table/Toolbar'
import { plural, type DataTableProps } from './table/types'
import { useSelection } from './table/useSelection'
import { useTableState } from './table/useTableState'

export * from './table-model'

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
    renderDetail, selectable = true, downloadAll, actions, pageSizes = PAGE_SIZES, cards = true, persistKey, loading: firstLoad, error, onReload, reloading,
    empty, className, renderCard, cardsClassName, views, top, lead: leadSlot, remoteSearch, more, savable,
  } = props
  const uid = useStableId()

  const all = useTableState(props)
  const { state, update, prefs, setPref, offered, view, own, visible, rows, counts, total, page, pageCount, pageRows, pageIds, standIn, waited, loading, canReset, narrowed, reset } = all

  /* ── Selection ── */
  const pick = useSelection(props, rows, pageIds), { selected, sectionRef, selectedRows, tick, clearSelection, selectAll, tickCell } = pick

  /* ── Expanded rows ── */
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const toggleOpen = (id: string) => setExpanded(was => { const n = new Set(was); n.has(id) ? n.delete(id) : n.add(id); return n })

  /* ── Download ── */
  const downloads = selectable && !firstLoad && !error && total > 0 ? actionsFor(props, visible, rows, false).find(a => a.id === 'download') : undefined

  /* ── Saved searches ── */
  const saved = prefs.saved ?? []
  const savedNow = saved.find(v => isDefaultState({ ...state, ...v }, { ...state }))

  /* ── Row interaction ── */
  const handlers = rowHandlersOf(props, pick)
  /** For the screen's own rows and cards: their box. */
  const tickOf = (row: T): ReactNode => {
    if (!selectable) return null
    const id = getRowId(row)
    return <span className="dt-pick" data-tick={id} {...tickCell(id)}><Checkbox aria-label="Select" checked={selected.has(id)} onChange={on => tick(id, on)} /></span>
  }

  const detailId = (id: string) => `${uid}-d-${id}`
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
    body = <CardRows props={props} table={all} pick={pick} handlers={handlers} detailId={detailId} />
  } else {
    body = (
      <div className="dt-frame">
        <Grid props={props} table={all} pick={pick} handlers={handlers} detailId={detailId} expanded={expanded} onExpand={toggleOpen} />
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
        all={selectable && view !== 'table' && <SelectAll count={selectedRows.length} total={loading || standIn || error ? 0 : total} noun={noun} onChange={on => (on ? selectAll() : clearSelection())} />}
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
          onSelectAll={selectedRows.length < total ? selectAll : undefined}
          actions={selectedRows.length ? actionsFor(props, visible, selectedRows, true) : []} rows={selectedRows} onClear={clearSelection} />
      )}
    </section>
  )
}
