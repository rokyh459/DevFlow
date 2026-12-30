import React, { useEffect, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { Art, type ArtName } from '../Art'
import { cx, usePresence } from '../core'
import { Checkbox } from '../fields'
import { WindowPanel } from '../windows/form'
import { openWindow, refreshWindow } from '../windows/store'
import type { TableColumn } from '../table-model'
import type { CardTone } from './types'

/* ════════════════════════════ Rows ════════════════════════════ */

export function ExpandButton({ open, controls, onToggle }: { open: boolean; controls: string; onToggle: () => void }) {
  return (
    <button type="button" className="dt-expand" aria-expanded={open} aria-controls={controls} aria-label={open ? 'Collapse row' : 'Expand row'} onClick={onToggle}>
      <ChevronRight size={14} />
    </button>
  )
}

/** The panel under an expanded row: it unfolds (height animates via grid rows) and folds before unmounting. */
export function DetailRow({ id, open, colSpan, lead, children }: { id: string; open: boolean; colSpan: number; lead: number; children: () => ReactNode }) {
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

export function RowCard<T>({ row, id, columns, selectable, selected, onTick, tickProps, rowActions, renderDetail, windowId, handlers, clickable, icon }: {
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

export function Empty({ icon, art, title, body, action, tone }: { icon?: ReactNode; art?: ArtName; title: string; body?: ReactNode; action?: ReactNode; tone?: 'red' }) {
  return (
    <div className="dt-empty" data-tone={tone} role={tone === 'red' ? 'alert' : undefined}>
      {art ? <Art name={art} /> : <span className="dt-empty-icon">{icon}</span>}
      <h3>{title}</h3>
      {body && <p>{body}</p>}
      {action && <div className="dt-empty-action">{action}</div>}
    </div>
  )
}
