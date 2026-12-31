import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react'
import { cx } from '../core'
import { Dropdown } from '../Dropdown'
import { pageWindow } from '../table-model'
import { plural } from './types'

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
