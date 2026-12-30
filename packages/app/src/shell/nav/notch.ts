import React, { useLayoutEffect, useState } from 'react'
import { translateY } from '@devflow/ui/drag'

/**
 * The notch: the active item takes the stage's colour and joins it with two inverted curves, so the page reads
 * as coming out of the selected item. It slides between items (measured from the DOM, animated by CSS).
 */
export function useNotch(list: React.RefObject<HTMLElement | null>, deps: unknown[], revealKey: string) {
  const [box, setBox] = useState<{ top: number; height: number; follow: boolean } | null>(null)
  // Only links that are laid out count (edit mode has none).
  const activeLink = (root: HTMLElement) => {
    const a = root.querySelector<HTMLElement>('a.nav-link[aria-current="page"]')
    return a && a.offsetParent ? a : null
  }
  // Scroll the active page into view only when the page or the mode changes, never because the list was edited.
  useLayoutEffect(() => {
    const root = list.current
    const active = root && activeLink(root)
    const scroller = root?.closest<HTMLElement>('.scroll-area-inner')
    if (!active || !scroller) return
    const room = 20
    const a = active.getBoundingClientRect(), v = scroller.getBoundingClientRect()
    if (a.top - room < v.top) scroller.scrollBy({ top: a.top - room - v.top })
    else if (a.bottom + room > v.bottom) scroller.scrollBy({ top: a.bottom + room - v.bottom })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealKey])
  useLayoutEffect(() => {
    const root = list.current
    if (!root) return
    // `follow`: the link itself is moving (a group folding), so stay on it instead of sliding after it.
    const measure = (follow: boolean) => {
      const active = activeLink(root)
      // Where it will be, not where it is while it slides there.
      const sliding = active?.closest<HTMLElement>('[data-flip]')
      const top = active ? active.getBoundingClientRect().top - root.getBoundingClientRect().top - (sliding ? translateY(sliding) : 0) : 0
      const height = active?.offsetHeight ?? 0
      setBox(prev => (!active ? null : prev && Math.abs(prev.top - top) < 0.25 && prev.height === height ? prev : { top, height, follow }))
    }
    measure(false)
    // Re-measure whenever anything above the active link changes size: counts arriving, the web font loading,
    // a group folding. Observing the list alone misses moves that don't change its height.
    const ro = new ResizeObserver(() => measure(true))
    ro.observe(root)
    root.querySelectorAll('a, .nav-group, .nav-items').forEach(el => ro.observe(el))
    document.fonts?.ready.then(() => measure(true))
    return () => ro.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return box
}
