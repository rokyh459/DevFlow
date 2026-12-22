import React, { useRef, useState } from 'react'

const LEAST = 232, MOST = 900, KEY = 'devflow-diagram:side'
const kept = () => { const n = Number(localStorage.getItem(KEY)); return n >= LEAST && n <= MOST ? n : null }

/** How wide the panel beside the canvas is: `style` goes on the panel, `grip` in it. The same for every table and diagram. */
export function useSideWidth() {
  const [width, setWidth] = useState(kept), grab = useRef<{ x: number; from: number } | null>(null)
  const set = (n: number | null) => {
    const v = n === null ? null : Math.round(Math.min(MOST, Math.max(LEAST, n)))
    setWidth(v)
    try { if (v === null) localStorage.removeItem(KEY); else localStorage.setItem(KEY, String(v)) } catch { /* full: only for now */ }
  }
  // As it is on screen: never wider than the canvas has room for.
  const now = (el: HTMLElement) => el.parentElement!.getBoundingClientRect().width
  const grip = (
    <span className="resize-handle db-dia-grip" role="separator" tabIndex={0} aria-orientation="vertical" aria-label="Width of the panel" title="Drag to resize. Double-click for the usual width."
      aria-valuemin={LEAST} aria-valuemax={MOST} aria-valuenow={width ?? undefined}
      onPointerDown={e => { if (e.button) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); grab.current = { x: e.clientX, from: now(e.currentTarget) } }}
      onPointerMove={e => { if (grab.current) set(grab.current.from + grab.current.x - e.clientX) }}
      onPointerUp={() => { grab.current = null }} onPointerCancel={() => { grab.current = null }} onDoubleClick={() => set(null)}
      onKeyDown={e => { const by = e.key === 'ArrowLeft' ? 16 : e.key === 'ArrowRight' ? -16 : 0; if (by) { e.preventDefault(); set(now(e.currentTarget) + by) } }} />
  )
  return { grip, style: width === null ? undefined : { '--side-w': `${width}px` } as React.CSSProperties }
}
