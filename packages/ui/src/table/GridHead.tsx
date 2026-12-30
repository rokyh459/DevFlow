import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'
import { cx } from '../core'
import { Checkbox } from '../fields'
import { isSortable, nextSort } from '../table-model'
import type { BodyProps } from './body'

/** The column names: each sorts, and the box ticks the page. */
export function GridHead<T>({ props, table, pick }: Pick<BodyProps<T>, 'props' | 'table' | 'pick'>) {
  const { selectable = true, renderDetail, rowActions } = props
  const { state, update, visible, lead, loading, pageIds } = table, { pageTicked, tickPage } = pick
  return (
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
                <button type="button" className="dt-sort" data-active={active || undefined} onClick={() => update({ sort: nextSort(state.sort, c.id), page: 1 })}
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
  )
}
