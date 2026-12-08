import React, { forwardRef, useEffect, useRef } from 'react'
import { GlassScrollArea, type GlassScrollAreaHandle } from 'glass-scroll'
import { cx, useMergedRefs } from './core'

/**
 * Scroll shadows: a soft shade at each edge that still has content beyond it, so people can see there's more.
 * Sets data-scroll-top / -bottom / -left / -right on `host`; CSS draws the shades (.scroll-shadows).
 */
export function useScrollShadows(scroller: HTMLElement | null, host: HTMLElement | null = scroller?.parentElement ?? null) {
  useEffect(() => {
    if (!scroller || !host) return
    let frame = 0
    const measure = () => {
      frame = 0
      const { scrollTop, scrollHeight, clientHeight, scrollLeft, scrollWidth, clientWidth } = scroller
      host.dataset.scrollTop = String(scrollTop > 1)
      host.dataset.scrollBottom = String(scrollTop + clientHeight < scrollHeight - 1)
      host.dataset.scrollLeft = String(Math.abs(scrollLeft) > 1)
      host.dataset.scrollRight = String(Math.abs(scrollLeft) + clientWidth < scrollWidth - 1)
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure) }
    measure()
    scroller.addEventListener('scroll', schedule, { passive: true })
    const resize = new ResizeObserver(schedule)
    resize.observe(scroller)
    // Content changing height (a list loading) changes what's hidden too.
    const mutations = new MutationObserver(schedule)
    mutations.observe(scroller, { childList: true, subtree: true })
    for (const child of scroller.children) resize.observe(child)
    return () => { cancelAnimationFrame(frame); scroller.removeEventListener('scroll', schedule); resize.disconnect(); mutations.disconnect() }
  }, [scroller, host])
}

export interface ScrollAreaProps extends Omit<React.HTMLAttributes<HTMLElement>, 'className' | 'style'> {
  className?: string
  style?: React.CSSProperties
  /** Classes on the element that actually scrolls (padding, grid…). */
  innerClassName?: string
  axis?: 'x' | 'y' | 'both'
  /** Edge shades. On by default. */
  shadows?: boolean
  as?: React.ElementType
  /** Leave out of the Tab order (when the content has its own focusable items, like a list of links). */
  focusable?: boolean
  scrollerRef?: React.Ref<HTMLElement>
}

/**
 * A scrolling region with the glass overlay scrollbar (no layout gutter) and scroll shadows.
 * Size it from outside (flex: 1, a max-height, a grid row); it fills its box and scrolls inside it.
 */
export const ScrollArea = forwardRef<GlassScrollAreaHandle, ScrollAreaProps>(function ScrollArea(
  { className, style, innerClassName, axis = 'y', shadows = true, as, focusable = true, scrollerRef, children, ...rest }, ref) {
  const [scroller, setScroller] = React.useState<HTMLElement | null>(null)
  const mergedScrollerRef = useMergedRefs<HTMLElement>(setScroller, scrollerRef)
  const host = useRef<HTMLDivElement>(null)
  useScrollShadows(shadows ? scroller : null, host.current)
  return (
    <div ref={host} className={cx('scroll-area', shadows && 'scroll-shadows', className)} style={style} data-axis={axis}>
      <GlassScrollArea ref={ref} axis={axis} className="scroll-area-glass" as={as}
        scrollerRef={mergedScrollerRef}
        revealOnMount={false}
        scrollerProps={{ className: cx('scroll-area-inner', innerClassName), tabIndex: focusable ? 0 : -1, ...rest } as any}>
        {children}
      </GlassScrollArea>
    </div>
  )
})
