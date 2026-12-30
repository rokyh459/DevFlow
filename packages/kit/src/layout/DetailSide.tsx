import { useLayoutEffect, useRef, type ReactNode } from 'react'

/** The facts beside a task's or milestone's work. In a wide window they stay in view while the work scrolls (detail.css). */
export function DetailSide({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const side = ref.current, view = side?.closest<HTMLElement>('.sheet-body')
    if (!side || !view) return
    // Taller than the window, they scroll until their end is in view, or the last facts couldn't be reached.
    const place = () => side.style.setProperty('--room', `${view.clientHeight - side.offsetHeight}px`)
    place()
    const ro = new ResizeObserver(place)
    ro.observe(side); ro.observe(view)
    return () => ro.disconnect()
  }, [])
  return <div ref={ref} className="detail-side">{children}</div>
}
