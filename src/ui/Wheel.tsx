import React, { forwardRef, useEffect, useRef, useState } from 'react'
import { useMergedRefs } from './core'

const mod = (n: number, by: number) => ((n % by) + by) % by
const ROWS = 5

/** Where a wheel standing at `at` (which counts on past its last value) goes to show `index`: the short way round. */
export function nearest(at: number, index: number, count: number, loop: boolean) {
  if (!loop) return index
  const ahead = mod(index - at, count)
  return at + (ahead > count / 2 ? ahead - count : ahead)
}

/**
 * A column of values that turns, the chosen one in the middle on a pill. Scroll it, drag it, or click a value.
 * Keyboard: ↑ ↓ one value, Page Up/Down five, Home/End the ends, ← → the next column, and typing a value goes to it.
 */
export const Wheel = forwardRef<HTMLDivElement, {
  label: string; values: string[]; index: number; onChange: (index: number) => void
  /** After the last value comes the first again. */
  loop?: boolean
  /** Go to the column beside this one: -1 or 1. */
  onSide?: (by: -1 | 1) => void
}>(function Wheel({ label, values, index, onChange, loop = true, onSide }, forwarded) {
  const count = values.length
  const root = useRef<HTMLDivElement>(null)
  const ref = useMergedRefs(root, forwarded)
  const [at, setAt] = useState(index)
  const [pull, setPull] = useState<number | null>(null) // how far it is being dragged, in rows
  const typed = useRef({ text: '', at: 0 })
  const drag = useRef<{ y: number; moved: boolean; lastY: number; lastAt: number; speed: number } | null>(null)
  // The value was changed from outside (typed in the box).
  if (mod(at, count) !== index) setAt(nearest(at, index, count, loop))

  const go = (to: number) => {
    const next = loop ? to : Math.max(0, Math.min(count - 1, to))
    setAt(next)
    onChange(mod(next, count))
  }
  const step = useRef(go)
  step.current = by => go(at + by)

  useEffect(() => {
    const el = root.current!
    let moved = 0
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey) return
      e.preventDefault() // not the page behind
      const by = e.deltaY * (e.deltaMode ? 40 : 1)
      if (Math.sign(by) !== Math.sign(moved)) moved = 0
      moved += Math.max(-32, Math.min(32, by)) // a notch of a mouse wheel is one value; a trackpad adds up to one
      if (Math.abs(moved) < 32) return
      step.current(Math.sign(moved))
      moved = 0
    }
    el.addEventListener('wheel', onWheel, { passive: false }) // React's own is passive
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const rowHeight = () => root.current!.clientHeight / ROWS
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { y: e.clientY, moved: false, lastY: e.clientY, lastAt: e.timeStamp, speed: 0 }
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d || (!d.moved && Math.abs(e.clientY - d.y) < 4)) return
    d.moved = true
    d.speed = (d.lastY - e.clientY) / Math.max(1, e.timeStamp - d.lastAt)
    d.lastY = e.clientY; d.lastAt = e.timeStamp
    setPull((d.y - e.clientY) / rowHeight())
  }
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current
    drag.current = null
    setPull(null)
    if (!d) return
    if (!d.moved) {
      // A click: the value under the pointer comes to the middle.
      const box = root.current!.getBoundingClientRect()
      return go(at + Math.round((e.clientY - box.top - box.height / 2) / rowHeight()))
    }
    // Let go while moving: it runs on a little.
    const run = e.timeStamp - d.lastAt < 60 ? Math.max(-8, Math.min(8, (d.speed * 120) / rowHeight())) : 0
    go(Math.round(at + (d.y - e.clientY) / rowHeight() + run))
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const by = { ArrowUp: -1, ArrowDown: 1, PageUp: -5, PageDown: 5 }[e.key]
    if (by) { e.preventDefault(); return go(at + by) }
    if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); return go(at - index + (e.key === 'End' ? count - 1 : 0)) }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); return onSide?.(e.key === 'ArrowLeft' ? -1 : 1) }
    if (e.key.length !== 1 || e.key === ' ') return
    e.preventDefault()
    const t = typed.current
    t.text = (e.timeStamp - t.at < 900 ? t.text : '') + e.key.toLowerCase()
    t.at = e.timeStamp
    const digits = /^\d+$/.test(t.text)
    const find = () => values.findIndex(v => (digits ? /^\d+$/.test(v) && Number(v) === Number(t.text) : v.toLowerCase().startsWith(t.text)))
    let to = find()
    if (to < 0 && t.text.length > 1) { t.text = e.key.toLowerCase(); to = find() }
    if (to >= 0) go(nearest(at, to, count, loop))
    // Nothing longer can follow ("9" of the hours, "30"): on to the next column.
    if (digits && to >= 0 && (t.text.length > 1 || Number(t.text) * 10 > Math.max(...values.map(Number)))) { t.text = ''; onSide?.(1) }
  }

  const place = at + (pull ?? 0)
  const middle = Math.round(place)
  const numbers = values.every(v => /^\d+$/.test(v))
  return (
    <div ref={ref} className="wheel" data-dragging={pull !== null || undefined} role="spinbutton" tabIndex={0} aria-label={label}
      aria-valuenow={numbers ? Number(values[index]) : index} aria-valuetext={values[index]}
      aria-valuemin={numbers ? Math.min(...values.map(Number)) : 0} aria-valuemax={numbers ? Math.max(...values.map(Number)) : count - 1}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={() => { drag.current = null; setPull(null) }} onKeyDown={onKeyDown}>
      <span className="wheel-pill" aria-hidden="true" />
      {[-3, -2, -1, 0, 1, 2, 3].map(i => middle + i).filter(n => loop || (n >= 0 && n < count)).map(n => (
        <span key={n} className="wheel-value" aria-hidden="true" data-on={n === middle || undefined}
          style={{ transform: `translateY(${(n - place) * 100}%)`, opacity: Math.max(0, Math.min(1, 1 - (Math.abs(n - place) - 1) * 0.5)) }}>{values[mod(n, count)]}</span>
      ))}
    </div>
  )
})
