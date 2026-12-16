import React, { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { cx, usePresence } from './core'
import { IconButton } from './Button'
import { ScrollArea } from './ScrollArea'
import './sheet.css'

export const CloseSheet = createContext<() => void>(() => {})

export interface SheetProps {
  open: boolean
  /** Called when the user asks to close: ✕, Escape, or a click outside the sheet. */
  onClose: () => void
  /** Names what the sheet shows right now. A click outside that changes it (another row) keeps the sheet open. */
  showing?: () => string
  /** One SheetContent. The last one stays while the sheet slides out. */
  children?: ReactNode
  /** Remembers the width under this name on this device. */
  name?: string
  defaultWidth?: number
  minWidth?: number
  maxWidth?: number
  className?: string
}

/**
 * A panel that floats over the right side of its parent, which has to be positioned. What's behind keeps its place and
 * stays usable: clicking another row there shows that one in the sheet, and any other click closes it. Drag the left edge to resize it, or focus the
 * edge and use ← →, Home and End; a double-click or Enter goes back to the default width. On a narrow window it
 * covers everything. Its contents can adapt to its width with `@container sheet (min-width: …)`.
 */
export function Sheet({ open, onClose, showing, children, name = 'sheet', defaultWidth = 448, minWidth = 352, maxWidth = 960, className }: SheetProps) {
  const { mounted, state } = usePresence(open, 220)
  const kept = useRef(children)
  if (open) kept.current = children
  const ref = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose
  const shows = useRef(showing)
  shows.current = showing

  const key = `devflow-sheet-${name}`
  const clamp = (w: number) => Math.round(Math.max(minWidth, Math.min(w, maxWidth, (ref.current?.parentElement?.clientWidth ?? Infinity) - 16)))
  const [width, setWidth] = useState(() => Math.min(maxWidth, Math.max(minWidth, Number(localStorage.getItem(key)) || defaultWidth)))
  const [resizing, setResizing] = useState(false)
  const resize = (w: number) => { const next = clamp(w); setWidth(next); localStorage.setItem(key, String(next)) }

  // Focus goes in when it opens (not on the first load) and back when it closes, unless it has moved on by then.
  const first = useRef(true)
  useEffect(() => {
    const initial = first.current
    first.current = false
    if (!open) return
    const from = document.activeElement as HTMLElement | null
    if (!initial && !ref.current?.contains(from)) ref.current?.focus({ preventScroll: true })
    return () => {
      const now = document.activeElement
      if (from?.isConnected && (!now || now === document.body || ref.current?.contains(now))) from.focus({ preventScroll: true })
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !(e.target as HTMLElement).closest('dialog, .menu, [role="listbox"], input, textarea')) close.current()
    }
    // A click outside closes it, also on a button, which still does its own thing. Not one that only closes a menu,
    // drags or selects, not one in a dialog or a toast, and not while a form in the sheet has something typed in it.
    let from: { x: number; y: number; showing?: string } | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    const down = (e: PointerEvent) => {
      const el = ref.current
      const target = e.target as HTMLElement
      const outside = el && e.button === 0 && !el.contains(target)
        && !target.closest('dialog, [role="dialog"], [role="separator"], .corner, .tooltip, [class*="scrollbar"]')
        && !document.querySelector('[role="listbox"], .menu, .popover')
        && !el.querySelector('form :is(input:not([type="checkbox"], [type="radio"]), textarea):not(:placeholder-shown)')
      from = outside ? { x: e.clientX, y: e.clientY, showing: shows.current?.() } : null
    }
    const click = (e: MouseEvent) => {
      const start = from
      from = null
      // The second click of a double-click on the row that opened it isn't a click away from it.
      if (!start || e.detail > 1 || Math.hypot(e.clientX - start.x, e.clientY - start.y) >= 4 || getSelection()?.isCollapsed === false) return
      // After the click has done its work, which may be to show something else here.
      timer = setTimeout(() => { if (shows.current?.() === start.showing) close.current() })
    }
    window.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', down, true)
    document.addEventListener('click', click, true)  // capture: menu buttons stop the click from bubbling
    return () => {
      window.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', down, true)
      document.removeEventListener('click', click, true)
      clearTimeout(timer)
    }
  }, [open])

  if (!mounted && !open) return null

  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.currentTarget.focus({ preventScroll: true })
    e.currentTarget.setPointerCapture(e.pointerId)
    setResizing(true)
  }
  const steer = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 64 : 16
    const to = { ArrowLeft: width + step, ArrowRight: width - step, Home: minWidth, End: maxWidth, Enter: defaultWidth }[e.key]
    if (to !== undefined) { e.preventDefault(); resize(to) }
  }
  return (
    <div ref={ref} className={cx('sheet', className)} data-state={state} data-resizing={resizing || undefined} style={{ width }} tabIndex={-1}>
      <div className="sheet-edge" role="separator" aria-orientation="vertical" aria-label="Resize the panel" tabIndex={0}
        aria-valuemin={minWidth} aria-valuemax={maxWidth} aria-valuenow={width} aria-valuetext={`${width} pixels wide`}
        onPointerDown={drag} onPointerMove={e => { if (resizing) resize(ref.current!.getBoundingClientRect().right - e.clientX) }}
        onLostPointerCapture={() => setResizing(false)} onDoubleClick={() => resize(defaultWidth)} onKeyDown={steer} />
      <CloseSheet.Provider value={onClose}>{open ? children : kept.current}</CloseSheet.Provider>
    </div>
  )
}

/** What a Sheet holds: a header that stays (with the close button at its end) over contents that scroll. */
export function SheetContent({ label, header, children }: { label: string; header?: ReactNode; children: ReactNode }) {
  const close = useContext(CloseSheet)
  return (
    <aside className="sheet-content" aria-label={label}>
      <header className="sheet-head"><div className="sheet-head-main">{header}</div><IconButton small label="Close details" onClick={close}><X size={16} /></IconButton></header>
      <ScrollArea className="sheet-scroll" innerClassName="sheet-body" focusable={false}>{children}</ScrollArea>
    </aside>
  )
}
