import React, { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowRight } from 'lucide-react'
import { cx } from './core'

/** How far back it is scrolled, how far it can go, and how much shows at once, in pixels. */
export interface SideView { back: number; room: number; width: number }

/** When the page's last wheel move was, and whether a SideScroll took it: a page scrolled past a chart must not get stuck in it. */
let lastWheel = 0, taken: Element | null = null

/**
 * A timeline that starts at its newest end and goes back in time: by wheel, trackpad, drag, touch or arrow keys.
 * It lays out from the right, so older content added on the left leaves what is being looked at in place.
 */
export function SideScroll({ label, className, children, onView, ...rest }: { label: string; children: ReactNode; onView?: (view: SideView) => void } & Omit<React.HTMLAttributes<HTMLDivElement>, 'children'>) {
  const ref = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState({ can: false, more: false, away: false })
  const measure = () => {
    const el = ref.current
    if (!el) return
    const view = { back: Math.max(0, -el.scrollLeft), room: el.scrollWidth - el.clientWidth, width: el.clientWidth }
    const next = { can: view.room > 1, more: view.room - view.back > 4, away: view.back > 4 }
    setAt(was => (was.can === next.can && was.more === next.more && was.away === next.away ? was : next))
    onView?.(view)
  }
  const latest = useRef(measure)
  latest.current = measure
  // The first time it is read before the paint, though that lays the page out: what shows the view (the dates under a chart) would
  // else be painted empty, and the page would move when it fills.
  useLayoutEffect(() => { latest.current() }, [])
  const sizes = useRef<ResizeObserver | null>(null)
  // Later, observed anew after each render: it then answers once the browser has laid the page out, before the paint. Reading the sizes here would
  // make it lay out one time more.
  useEffect(() => { const el = ref.current!; sizes.current?.unobserve(el); sizes.current?.observe(el) })
  useEffect(() => {
    const el = ref.current!
    const seen = sizes.current = new ResizeObserver(() => latest.current())
    seen.observe(el)
    const page = (e: WheelEvent) => {
      const fresh = e.timeStamp - lastWheel > 250
      lastWheel = e.timeStamp
      if (fresh) taken = (e.target as Element | null)?.closest?.('.side-scroll-view') ?? null
    }
    // Only a wheel move that began on the chart turns it, and at either end the page scrolls on.
    const wheel = (e: WheelEvent) => {
      if (taken !== el || e.ctrlKey || e.shiftKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return
      const by = e.deltaY * (e.deltaMode ? 40 : 1), room = el.scrollWidth - el.clientWidth
      if (by < 0 ? room + el.scrollLeft <= 1 : el.scrollLeft >= -1) return
      e.preventDefault()
      el.scrollLeft += by
    }
    window.addEventListener('wheel', page, { capture: true, passive: true })
    el.addEventListener('wheel', wheel, { passive: false })
    return () => { seen.disconnect(); window.removeEventListener('wheel', page, { capture: true }); el.removeEventListener('wheel', wheel) }
  }, [])
  // Touch pans by itself; a mouse drags.
  const drag = useRef<{ x: number; left: number } | null>(null)
  const drop = () => { drag.current = null }
  return (
    <div className={cx('side-scroll', className)} data-more={at.more || undefined} data-away={at.away || undefined}>
      <div {...rest} ref={ref} className="side-scroll-view" data-can={at.can || undefined} role="group" aria-label={label} tabIndex={at.can ? 0 : undefined}
        onScroll={e => { measure(); rest.onScroll?.(e) }}
        onPointerDown={e => { if (at.can && e.pointerType === 'mouse' && e.button === 0) { e.preventDefault(); drag.current = { x: e.clientX, left: ref.current!.scrollLeft }; e.currentTarget.setPointerCapture(e.pointerId) } }}
        onPointerMove={e => { if (drag.current) ref.current!.scrollLeft = drag.current.left - (e.clientX - drag.current.x); rest.onPointerMove?.(e) }}
        onPointerUp={drop} onPointerCancel={drop}>
        {children}
      </div>
      {at.away && <button type="button" className="side-scroll-now" onClick={() => ref.current?.scrollTo({ left: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}>Today<ArrowRight size={12} aria-hidden="true" /></button>}
    </div>
  )
}
