import React, { cloneElement, isValidElement, useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { autoUpdate, flip, offset, shift, useFloating, type Placement } from '@floating-ui/react-dom'
import { Portal, cx, useMergedRefs, usePlaceAgain, usePresence, useStableId } from './core'

export type TooltipSide = 'top' | 'bottom' | 'left' | 'right'

/** After one tooltip closes, the next opens at once while the pointer moves along a toolbar. */
let warmUntil = 0
const OPEN_DELAY = 450
const CLOSE_DELAY = 90

/**
 * A short label shown on hover (after a pause) and on keyboard focus. No arrow: it sits 6px from its trigger,
 * on a dark chip in both themes, and wraps past 17rem instead of running off the screen.
 * Accessible by the WCAG 1.4.13 rules: it can be dismissed with Escape without moving focus, the pointer can
 * move onto it without it vanishing, and it stays until the pointer or focus leaves. Never on touch.
 *
 * `labelOnly`: the tooltip repeats the trigger's accessible name (icon buttons), so it is hidden from
 * screen readers instead of being read twice. Otherwise the trigger is described by it (aria-describedby).
 */
export function Tooltip({ content, side = 'top', children, labelOnly, shortcut, disabled, delay = OPEN_DELAY, openOnPress }: {
  content: ReactNode
  side?: TooltipSide
  children: ReactElement
  labelOnly?: boolean
  shortcut?: string
  disabled?: boolean
  delay?: number
  /** A press (or a tap) opens it instead of hiding it: for an info icon, whose only job is the tooltip. */
  openOnPress?: boolean
}) {
  const id = useStableId()
  const [open, setOpen] = useState(false)
  const openTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const { refs, floatingStyles, placement, isPositioned, update } = useFloating({
    placement: side as Placement,
    open,
    strategy: 'fixed', transform: false,  // left/top, so the open animation's scale can't move it
    middleware: [offset(6), flip({ padding: 8 }), shift({ padding: 8 })],
    whileElementsMounted: autoUpdate,
  })
  const { mounted, state } = usePresence(open && !disabled, 120)
  usePlaceAgain(open && !disabled, isPositioned, update)

  const clear = () => { clearTimeout(openTimer.current); clearTimeout(closeTimer.current) }
  const show = (now = false) => {
    clear()
    if (disabled) return
    if (now || Date.now() < warmUntil) setOpen(true)
    else openTimer.current = setTimeout(() => setOpen(true), delay)
  }
  const hide = (now = false) => {
    clear()
    const close = () => { setOpen(false); warmUntil = Date.now() + 400 }
    if (now) close()
    else closeTimer.current = setTimeout(close, CLOSE_DELAY)
  }
  useEffect(() => clear, [])
  useEffect(() => { if (disabled) setOpen(false) }, [disabled])

  // Escape hides it without closing whatever it sits in (a dialog, a menu).
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      hide(true)
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [open])

  const ref = useMergedRefs(refs.setReference, isValidElement(children) ? (children as any).ref : undefined)
  if (!isValidElement(children)) return children
  const child = children as ReactElement<any>
  const p = child.props
  const trigger = cloneElement(child, {
    ref,
    'aria-describedby': !labelOnly && open ? cx(p['aria-describedby'], id) : p['aria-describedby'],
    onPointerEnter: (e: React.PointerEvent) => { p.onPointerEnter?.(e); if (e.pointerType !== 'touch') show() },
    onPointerLeave: (e: React.PointerEvent) => { p.onPointerLeave?.(e); if (!(openOnPress && e.pointerType === 'touch')) hide() },
    onPointerDown: (e: React.PointerEvent) => { p.onPointerDown?.(e); if (openOnPress) show(true); else hide(true) },
    onFocus: (e: React.FocusEvent) => { p.onFocus?.(e); if ((e.target as HTMLElement).matches?.(':focus-visible')) show(true) },
    onBlur: (e: React.FocusEvent) => { p.onBlur?.(e); hide(true) },
  })

  const finalSide = placement.split('-')[0] as TooltipSide

  return (
    <>
      {trigger}
      {mounted && (
        <Portal>
          <div ref={refs.setFloating} id={id} role="tooltip" aria-hidden={labelOnly || undefined}
            className="tooltip" data-state={open && !disabled ? 'open' : 'closed'} data-side={finalSide} data-align={placement.split('-')[1]} data-placed={isPositioned || !open || undefined} style={floatingStyles}
            onPointerEnter={() => clear()} onPointerLeave={() => hide()}>
            <div className="tooltip-body">
              {content}
              {shortcut && <kbd className="kbd">{shortcut}</kbd>}
            </div>
          </div>
        </Portal>
      )}
    </>
  )
}
