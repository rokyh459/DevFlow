import { useEffect, useRef, useState } from 'react'

/* Something small that floats over the page and is dragged to where it is out of the way. */

/** How far across and down the room that is left, from 0 to 1: so it stays inside whatever the window's size. */
export interface Spot { x: number; y: number }
/** Kept free at the window's edges; the same in focus-pill.css. */
const EDGE = 12
const share = (n: number) => Math.min(1, Math.max(0, n))

const read = (key: string): Spot | null => {
  try {
    const s = JSON.parse(localStorage.getItem(key) ?? 'null') as Spot | null
    return s && Number.isFinite(s.x) && Number.isFinite(s.y) ? { x: share(s.x), y: share(s.y) } : null
  } catch { return null }
}
const write = (key: string, spot: Spot | null) => {
  try { if (spot) localStorage.setItem(key, JSON.stringify(spot)); else localStorage.removeItem(key) } catch { /* storage is a convenience */ }
}
/** Where something of this size is when its corner is at `left`, `top`. */
const spotAt = (left: number, top: number, { width, height }: DOMRect): Spot =>
  ({ x: share((left - EDGE) / Math.max(1, innerWidth - width - 2 * EDGE)), y: share((top - EDGE) / Math.max(1, innerHeight - height - 2 * EDGE)) })

/** `spot` is null while it is in its usual place. Kept in this browser. */
export function useFloat<T extends HTMLElement>(key: string) {
  const el = useRef<T>(null), stop = useRef<(() => void) | null>(null), refocus = useRef(false)
  const [spot, setSpot] = useState(() => read(key)), [held, setHeld] = useState(false)
  useEffect(() => () => stop.current?.(), [])
  // Leaving its usual place draws it anew elsewhere on the page.
  useEffect(() => { if (refocus.current) { refocus.current = false; el.current?.querySelector<HTMLElement>('[data-grip]')?.focus() } }, [spot])
  const put = (next: Spot | null) => { setSpot(next); write(key, next) }
  const grip = (t: EventTarget) => { const b = (t as HTMLElement).closest('button'); return !b || b.hasAttribute('data-grip') }

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || !grip(e.target)) return
    const box = el.current!.getBoundingClientRect(), dx = e.clientX - box.left, dy = e.clientY - box.top, from = { x: e.clientX, y: e.clientY }, id = e.pointerId
    let last: Spot | null = null
    const move = (m: PointerEvent) => {
      if (m.pointerId !== id || (!last && Math.hypot(m.clientX - from.x, m.clientY - from.y) < 4)) return
      last = spotAt(m.clientX - dx, m.clientY - dy, box)
      setHeld(true); setSpot(last)
    }
    const end = (m: PointerEvent) => { if (m.pointerId !== id) return; stop.current?.(); setHeld(false); if (last) write(key, last) }
    // On the window: it is drawn anew when it leaves its usual place, and the drag goes on.
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end)
    stop.current = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end); stop.current = null }
  }
  const onDoubleClick = (e: React.MouseEvent) => { if (grip(e.target)) put(null) }
  /** The arrows move it, Home puts it back. */
  const onKeyDown = (e: React.KeyboardEvent) => {
    const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
    if (!by && e.key !== 'Home') return
    e.preventDefault(); e.stopPropagation()
    refocus.current = true
    if (!by) return put(null)
    const box = el.current!.getBoundingClientRect(), step = e.shiftKey ? 80 : 20
    put(spotAt(box.left + by[0] * step, box.top + by[1] * step, box))
  }
  return { el, spot, held, drag: { onPointerDown, onDoubleClick }, onKeyDown }
}
