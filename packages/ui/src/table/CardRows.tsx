import { cx } from '../core'
import type { BodyProps } from './body'
import { RowCard } from './rows'

/** The rows as cards made from the columns. */
export function CardRows<T>({ props, table, pick, handlers, detailId }: BodyProps<T>) {
  const { getRowId, selectable = true, rowActions, renderDetail, cardIcon, onRowOpen, reloading } = props
  const { loading, groups, visible } = table, { selected, tick, tickCell } = pick
  return (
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
                    windowId={detailId(id)} handlers={handlers(row, id)}
                    clickable={!!onRowOpen} />
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}
