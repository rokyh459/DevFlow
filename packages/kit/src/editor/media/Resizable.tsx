import { useRef, useState, type ReactNode } from 'react'

/** A block's width, dragged from either side; an embed's height from the bottom. Centred, in steps of 5%. */
export function Resizable({ width, height, onSize, children, selected }: { width: number | null; height?: number | null; onSize: (s: { width?: number | null; height?: number }) => void; children: ReactNode; selected?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const [live, setLive] = useState<{ width: number | null; height?: number } | null>(null)
  const drag = (axis: 'x' | 'y') => (e: React.PointerEvent) => {
    e.preventDefault(); e.stopPropagation()
    const el = box.current!, column = el.parentElement!.getBoundingClientRect(), start = el.getBoundingClientRect()
    const centre = start.left + start.width / 2
    // An embed's height is its page's, without the bar above it.
    const page = (el.querySelector('iframe, .ed-yt') ?? el).getBoundingClientRect().height
    let next: { width: number | null; height?: number } = { width }
    const move = (ev: PointerEvent) => {
      if (axis === 'x') {
        const pct = Math.round(((Math.abs(ev.clientX - centre) * 2) / column.width) * 20) * 5
        next = { width: pct >= 100 ? null : Math.max(20, pct) }
      } else next = { width, height: Math.max(160, Math.min(1200, Math.round(page + ev.clientY - e.clientY))) }
      setLive(next)
    }
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); setLive(null); onSize(next) }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  const w = live ? live.width : width, h = live?.height ?? height
  return (
    <div ref={box} className="ed-resize" data-resizing={live ? '' : undefined} data-selected={selected || undefined} style={{ width: w ? `${w}%` : undefined, ['--h' as string]: h ? `${h}px` : undefined }}>
      {children}
      <span className="ed-grab left" contentEditable={false} onPointerDown={drag('x')} aria-hidden />
      <span className="ed-grab right" contentEditable={false} onPointerDown={drag('x')} aria-hidden />
      {height !== undefined && <span className="ed-grab bottom" contentEditable={false} onPointerDown={drag('y')} aria-hidden />}
      {live && <span className="ed-size" contentEditable={false}>{live.height && axisY(live) ? `${live.height}px` : `${live.width ?? 100}%`}</span>}
    </div>
  )
}
const axisY = (s: { height?: number }) => s.height !== undefined
