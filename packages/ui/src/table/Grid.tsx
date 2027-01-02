import { cx } from '../core'
import { Checkbox } from '../fields'
import { ScrollArea } from '../ScrollArea'
import type { BodyProps } from './body'
import { GridHead } from './GridHead'
import { DetailRow, ExpandButton } from './rows'

/** The rows as a table, in groups, each opening its details under it. */
export function Grid<T>({ props, table, pick, handlers, detailId, expanded, onExpand }: BodyProps<T> & { expanded: ReadonlySet<string>; onExpand: (id: string) => void }) {
  const { getRowId, label, selectable = true, renderDetail, rowActions, onRowOpen, maxHeight, reloading } = props
  const { prefs, visible, lead, loading, groups } = table, { selected, tick, tickCell } = pick
  const colSpan = visible.length + (selectable ? 1 : 0) + (renderDetail ? 1 : 0) + (rowActions ? 1 : 0)
  return (
    <ScrollArea axis={maxHeight ? 'both' : 'x'} className="dt-scroll" style={maxHeight ? { maxHeight } : undefined} focusable={false}>
      <table className={cx('dt-table', reloading && 'dt-reloading')} data-density={prefs.density} aria-busy={loading || reloading || undefined}>
        <caption className="sr-only">{label}</caption>
        <colgroup>
          {selectable && <col className="dt-col-tick" />}
          {renderDetail && <col className="dt-col-tick" />}
          {visible.map(c => <col key={c.id} className={c.className} style={c.width ? { width: c.width } : undefined} />)}
          {rowActions && <col className="dt-col-actions" />}
        </colgroup>
        <GridHead props={props} table={table} pick={pick} />
        <tbody>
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
                      data-clickable={onRowOpen ? '' : undefined} {...handlers(row, id)}>
                      {selectable && (
                        <td className="dt-tick" {...tickCell(id)}>
                          <Checkbox aria-label="Select row" checked={selected.has(id)} onChange={on => tick(id, on)} tabIndex={-1} />
                        </td>
                      )}
                      {renderDetail && (
                        <td className="dt-tick">
                          <ExpandButton open={isOpen} controls={detailId(id)} onToggle={() => onExpand(id)} />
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
  )
}
