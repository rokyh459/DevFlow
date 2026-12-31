import { useEffect } from 'react'

/** Every row that scrolls sideways when it has no room: tabs, view switches, filters, toolbars, minimized windows. A new kind of row is added here. */
const ROWS = '.tabs, .gh-views, .g-sheet-tabs, .set-nav, .dt-filters-inner, .dt-dock, .pdf-bar, .dock ul'
/** The pointer moves this far before a press becomes a slide, so a click with an unsteady hand stays a click. */
const SLOP = 5

const rowOf = (target: EventTarget | null) => {
  const row = (target as Element | null)?.closest?.<HTMLElement>(ROWS)
  return row && row.scrollWidth > row.clientWidth + 1 ? row : null
}

/**
 * Lets the mouse take hold of such a row anywhere, on its links and buttons too, and slide it. Letting go after a slide
 * opens nothing. Touch and trackpads already scroll by themselves. Rendered once, next to the app.
 */
export function SlideRows() {
  useEffect(() => {
    let stop: (() => void) | null = null
    const down = (e: MouseEvent) => {
      stop?.()
      const row = e.button === 0 && !(e.target as Element).closest('input, textarea, select, [contenteditable]') ? rowOf(e.target) : null
      if (!row) return
      const from = { x: e.clientX, left: row.scrollLeft }
      let sliding = false
      const move = (m: MouseEvent) => {
        if (!(m.buttons & 1)) return stop?.() // let go outside the window
        const by = m.clientX - from.x
        if (!sliding && Math.abs(by) < SLOP) return
        sliding = true
        row.dataset.sliding = ''
        row.scrollTo({ left: from.left - by, behavior: 'instant' })
      }
      // A link would otherwise be picked up as something to drop elsewhere.
      const still = (d: DragEvent) => d.preventDefault()
      const up = () => {
        stop?.()
        if (!sliding) return
        const swallow = (c: MouseEvent) => { c.preventDefault(); c.stopPropagation() }
        window.addEventListener('click', swallow, { capture: true, once: true })
        setTimeout(() => window.removeEventListener('click', swallow, { capture: true }))
      }
      stop = () => {
        delete row.dataset.sliding
        window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up, true); window.removeEventListener('dragstart', still, true)
        stop = null
      }
      window.addEventListener('mousemove', move); window.addEventListener('mouseup', up, true); window.addEventListener('dragstart', still, true)
    }
    // The open hand shows only on a row that has more to show.
    const over = (e: PointerEvent) => {
      const row = (e.target as Element | null)?.closest?.<HTMLElement>(ROWS)
      if (row) row.toggleAttribute('data-slides', !!rowOf(row))
    }
    window.addEventListener('mousedown', down, true)
    window.addEventListener('pointerover', over, { passive: true })
    return () => { stop?.(); window.removeEventListener('mousedown', down, true); window.removeEventListener('pointerover', over) }
  }, [])
  return null
}
