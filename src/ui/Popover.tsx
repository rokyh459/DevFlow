import React, { useEffect, useRef, useState, type ReactNode } from 'react'
import { autoUpdate, flip, offset, shift, size, useFloating, type Placement } from '@floating-ui/react-dom'
import { InnerFloatingProvider, Portal, cx, useOutsidePress, usePlaceAgain, usePresence, useStableId } from './core'

/**
 * A panel anchored to a trigger, for settings that stay open while you change several of them (a table's
 * columns and density, a date range). Unlike a Menu it doesn't close on a click inside. Same placement and
 * motion as menus and dropdowns; Escape or a press outside closes it and focus returns to the trigger.
 * Don't put a Dropdown inside: its list is portalled and a press on it would count as outside (a TimeField's list
 * says it belongs here, so that one may).
 */
export function Popover({ trigger, children, label, placement = 'bottom-end', className, width, whole }: {
  trigger: (props: {
    ref: (el: HTMLElement | null) => void
    onClick: (e: React.MouseEvent) => void
    'aria-expanded': boolean
    'aria-haspopup': 'dialog'
    'aria-controls'?: string
  }) => ReactNode
  /** The panel's content, or a function given `close`. */
  children: ReactNode | ((close: () => void) => ReactNode)
  label: string
  placement?: Placement
  className?: string
  width?: string
  /** For content that can't shrink (a calendar): without room on either side it moves over the trigger instead of getting shorter. */
  whole?: boolean
}) {
  const [open, setOpen] = useState(false)
  const byPointer = useRef(false)
  const triggerEl = useRef<HTMLElement | null>(null)
  const panel = useRef<HTMLDivElement>(null)
  const id = useStableId()
  const { refs, floatingStyles, placement: final, isPositioned, update } = useFloating({
    placement, open, strategy: 'fixed', transform: false,
    middleware: [offset(6), flip({ padding: 8 }), shift({ padding: 8, crossAxis: whole }),
      // Never taller than the room on its side; content that can shrink (a scrolling list) gives way.
      size({ padding: 8, apply: ({ availableHeight, elements }) => { elements.floating.style.maxHeight = whole ? 'calc(100dvh - 16px)' : `${Math.max(160, Math.floor(availableHeight))}px` } })],
    whileElementsMounted: autoUpdate,
  })
  const { mounted } = usePresence(open, 140)
  usePlaceAgain(open, isPositioned, update)
  const close = (focus = true) => { setOpen(false); if (focus) triggerEl.current?.focus({ preventScroll: true }) }
  const [inner] = useState(() => new Set<HTMLElement>())
  useOutsidePress(open, [triggerEl, panel], () => close(false), inner)
  // Focus moves into the panel once it's placed (hidden until then, and a hidden element can't take focus).
  useEffect(() => {
    if (!open || !isPositioned) return
    // Opened with a click: focus the panel itself, so no ring jumps onto its first control. From the keyboard: that control.
    const first = panel.current?.querySelector<HTMLElement>('[data-autofocus]') ?? (byPointer.current ? panel.current : panel.current?.querySelector<HTMLElement>('input:not([type="hidden"]), button, [tabindex="0"]'))
    first?.focus({ preventScroll: true })
  }, [open, isPositioned])

  return (
    <>
      {trigger({
        ref: el => { triggerEl.current = el; refs.setReference(el) },
        onClick: e => { byPointer.current = e.detail > 0; if (open) close(false); else setOpen(true) },
        'aria-expanded': open,
        'aria-haspopup': 'dialog',
        'aria-controls': open ? id : undefined,
      })}
      {mounted && (
        <Portal>
          <div ref={el => { panel.current = el; refs.setFloating(el) }} id={id} role="dialog" aria-label={label} tabIndex={-1}
            className={cx('popover popover-panel', className)} data-state={open ? 'open' : 'closed'}
            data-side={final.split('-')[0]} data-align={final.split('-')[1]} data-placed={isPositioned || !open || undefined}
            style={{ ...floatingStyles, width }}
            onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close() } }}>
            <InnerFloatingProvider value={inner}>{typeof children === 'function' ? children(() => close()) : children}</InnerFloatingProvider>
          </div>
        </Portal>
      )}
    </>
  )
}
