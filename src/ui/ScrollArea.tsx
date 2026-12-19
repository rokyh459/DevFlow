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
      // Written only when it changes: every write makes the page work out its styles again.
      const put = (key: 'scrollTop' | 'scrollBottom' | 'scrollLeft' | 'scrollRight', on: boolean) => { if (host.dataset[key] !== String(on)) host.dataset[key] = String(on) }
      put('scrollTop', scrollTop > 1)
      put('scrollBottom', scrollTop + clientHeight < scrollHeight - 1)
      put('scrollLeft', Math.abs(scrollLeft) > 1)
      put('scrollRight', Math.abs(scrollLeft) + clientWidth < scrollWidth - 1)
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

/**
 * Take hold of the content with the mouse and slide it. Links, buttons, fields and anything in [data-no-drag] keep
 * their own clicks, and a double-click still selects (drag on from it to select more).
 */
function useDragScroll(scroller: HTMLElement | null) {
  useEffect(() => {
    if (!scroller) return
    let stop: (() => void) | null = null
    const down = (e: MouseEvent) => {
      if (e.button !== 0 || e.detail > 1 || e.shiftKey || (e.target as Element).closest('a, button, input, textarea, select, [contenteditable], [data-no-drag]')) return
      if (scroller.scrollHeight <= scroller.clientHeight + 1 && scroller.scrollWidth <= scroller.clientWidth + 1) return
      e.preventDefault() // no text selection while sliding
      getSelection()?.removeAllRanges()
      scroller.focus({ preventScroll: true })
      const from = { x: e.clientX, y: e.clientY, left: scroller.scrollLeft, top: scroller.scrollTop }
      const move = (m: MouseEvent) => {
        if (!(m.buttons & 1)) return stop?.() // let go outside the window
        scroller.dataset.dragging = ''
        scroller.scrollTo({ left: from.left - (m.clientX - from.x), top: from.top - (m.clientY - from.y), behavior: 'instant' })
      }
      stop?.()
      stop = () => { delete scroller.dataset.dragging; window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', stop!); stop = null }
      window.addEventListener('mousemove', move)
      window.addEventListener('mouseup', stop)
    }
    scroller.addEventListener('mousedown', down)
    return () => { scroller.removeEventListener('mousedown', down); stop?.() }
  }, [scroller])
}

export interface ScrollAreaProps extends Omit<React.HTMLAttributes<HTMLElement>, 'className' | 'style' | 'draggable'> {
  className?: string
  style?: React.CSSProperties
  /** Classes on the element that actually scrolls (padding, grid…). */
  innerClassName?: string
  axis?: 'x' | 'y' | 'both'
  /** Edge shades. On by default. */
  shadows?: boolean
  /** The mouse can drag the content, and a click beside the scrollbar's thumb goes there. */
  draggable?: boolean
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
  { className, style, innerClassName, axis = 'y', shadows = true, draggable = false, as, focusable = true, scrollerRef, children, ...rest }, ref) {
  const [scroller, setScroller] = React.useState<HTMLElement | null>(null)
  const mergedScrollerRef = useMergedRefs<HTMLElement>(setScroller, scrollerRef)
  const host = useRef<HTMLDivElement>(null)
  useScrollShadows(shadows ? scroller : null, host.current)
  useDragScroll(draggable ? scroller : null)
  return (
    <div ref={host} className={cx('scroll-area', shadows && 'scroll-shadows', className)} style={style} data-axis={axis} data-draggable={draggable || undefined}>
      <GlassScrollArea ref={ref} axis={axis} className="scroll-area-glass" as={as}
        scrollerRef={mergedScrollerRef}
        revealOnMount={false} trackClick={draggable ? 'jump' : 'none'}
        scrollerProps={{ className: cx('scroll-area-inner', innerClassName), tabIndex: focusable ? 0 : -1, ...rest } as any}>
        {children}
      </GlassScrollArea>
    </div>
  )
})
