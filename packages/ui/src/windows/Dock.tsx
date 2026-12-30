import React, { useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { GripVertical, X } from 'lucide-react'
import { useMark } from '../core'
import { type Win, restoreWindow } from './store'
import { askToClose } from './ask'

/* Where the dock was put: its top left corner, kept in this browser. Without it, it sits at the bottom middle. */
const DOCK_KEY = 'dock-place'
type Spot = { x: number; y: number }
const readSpot = (): Spot | null => { try { const v = JSON.parse(localStorage.getItem(DOCK_KEY) ?? 'null'); return v && Number.isFinite(v.x) && Number.isFinite(v.y) ? v : null } catch { return null } }
const wide = () => matchMedia('(min-width: 56.01rem)').matches
const MARGIN = 8
/** Inside the window, whatever its size now. */
const within = (s: Spot, el: HTMLElement): Spot => {
  const r = el.getBoundingClientRect()
  return { x: Math.round(Math.max(MARGIN, Math.min(innerWidth - r.width - MARGIN, s.x))), y: Math.round(Math.max(MARGIN, Math.min(innerHeight - r.height - MARGIN, s.y))) }
}

/** Every minimized window, at the bottom of the page, or wherever it was dragged to. It's only there while something is in it. */
export function Dock({ list }: { list: Win[] }) {
  const ref = useRef<HTMLElement>(null)
  const [spot, setSpot] = useState<Spot | null>(readSpot)
  const [dragging, setDragging] = useState(false)
  const dragged = useRef(false)
  // The middle of its first place (it moves with the sidebar), measured while it's there.
  const home = useRef<number | null>(null)
  useLayoutEffect(() => { const el = ref.current; if (!spot && el && list.length && !dragging) { const r = el.getBoundingClientRect(); home.current = r.left + r.width / 2 } })
  const put = (s: Spot | null) => {
    setSpot(s)
    try { if (s) localStorage.setItem(DOCK_KEY, JSON.stringify(s)); else localStorage.removeItem(DOCK_KEY) } catch { /* not kept */ }
  }

  useMark('docked', list.length > 0)

  // Kept on screen when the window gets smaller or the dock gets longer: it slides back in.
  useLayoutEffect(() => {
    const fit = () => setSpot(s => { const el = ref.current; if (!s || !el) return s; const t = within(s, el); return t.x === s.x && t.y === s.y ? s : t })
    fit()
    addEventListener('resize', fit)
    return () => removeEventListener('resize', fit)
  }, [list.length])

  // Dragged by any part of it. A press that doesn't move is still a click on what's under it.
  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || !wide()) return
    const el = ref.current!
    const start = el.getBoundingClientRect()
    const from = { x: e.clientX, y: e.clientY }
    let moved = false
    let frame = 0
    let at = { x: start.left, y: start.top }
    dragged.current = false
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - from.x, dy = ev.clientY - from.y
      if (!moved) {
        if (Math.hypot(dx, dy) < 5) return
        moved = true
        dragged.current = true
        el.setPointerCapture(e.pointerId)
        setDragging(true)
      }
      // Soft at the edges: it follows the pointer, but pulls against going off the screen.
      const raw = { x: start.left + dx, y: start.top + dy }
      const hard = within(raw, el)
      at = { x: hard.x + (raw.x - hard.x) * 0.25, y: hard.y + (raw.y - hard.y) * 0.25 }
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => { el.style.transform = `translate3d(${at.x - start.left}px, ${at.y - start.top}px, 0)` })
    }
    const end = () => {
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', end)
      removeEventListener('pointercancel', end)
      cancelAnimationFrame(frame)
      if (!moved) return
      // Its place becomes where it was let go, with no jump (still dragging, so nothing glides); then it settles inside the screen.
      const next = { x: Math.round(at.x), y: Math.round(at.y) }
      el.style.transform = ''
      flushSync(() => setSpot(next))
      // Let go near its first place, at the bottom middle: it glides back there and stays at home.
      const homeX = home.current ?? innerWidth / 2
      const homeSpot = { x: Math.round(homeX - start.width / 2), y: Math.round(innerHeight - 18 - start.height) }
      const nearHome = Math.abs(next.x - homeSpot.x) < 48 && Math.abs(next.y - homeSpot.y) < 36
      requestAnimationFrame(() => {
        setDragging(false)
        if (!nearHome) return put(within(next, el))
        setSpot(homeSpot)
        setTimeout(() => put(null), 450)
      })
    }
    addEventListener('pointermove', move)
    addEventListener('pointerup', end)
    addEventListener('pointercancel', end)
  }

  const moved = spot && wide()
  return (
    <nav ref={ref} className="dock" aria-label="Minimized windows" data-empty={!list.length || undefined} data-moved={moved || undefined} data-dragging={dragging || undefined}
      style={moved ? { left: spot.x, top: spot.y, bottom: 'auto' } : undefined}
      onPointerDown={onPointerDown}
      onClickCapture={e => { if (dragged.current) { e.preventDefault(); e.stopPropagation(); dragged.current = false } }}
      onDoubleClick={e => { if (e.target === e.currentTarget || (e.target as HTMLElement).closest('.dock-grip')) put(null) }}>
      <span className="dock-grip" aria-hidden="true" title="Drag to move. Double-click to put it back."><GripVertical size={14} /></span>
      <ul>
        {list.map(w => (
          <li key={w.id} data-dock={w.id} data-private={w.private || undefined}>
            <button type="button" className="dock-open" onClick={() => restoreWindow(w.id)} title={w.name}>
              <span aria-hidden="true">{w.icon}</span><span className="dock-name">{w.name}</span>
              {w.touched && <span className="dock-draft"><span className="visually-hidden">Not saved yet</span></span>}
            </button>
            <button type="button" className="dock-close" aria-label={`Close ${w.name}`} onClick={() => askToClose(w.id)}><X size={13} /></button>
          </li>
        ))}
      </ul>
    </nav>
  )
}
