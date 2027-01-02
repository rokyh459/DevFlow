import React, { cloneElement, isValidElement, useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { autoUpdate, flip, offset, shift, useFloating, type Placement } from '@floating-ui/react-dom'
import { ringOn, Portal, cx, useMergedRefs, usePlaceAgain, usePresence, useStableId } from './core'

type TriggerProps = React.HTMLAttributes<HTMLElement> & { ref?: React.Ref<HTMLElement>; 'data-tip'?: string }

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

  const ref = useMergedRefs(refs.setReference, isValidElement(children) ? (children as { ref?: React.Ref<HTMLElement> }).ref : undefined)
  if (!isValidElement(children)) return children
  const child = children as ReactElement<TriggerProps>
  const p = child.props
  const trigger = cloneElement(child, {
    ref,
    'data-tip': '',  // the overflow tooltip leaves it to this one
    'aria-describedby': !labelOnly && open ? cx(p['aria-describedby'], id) : p['aria-describedby'],
    onPointerEnter: (e: React.PointerEvent<HTMLElement>) => { p.onPointerEnter?.(e); if (e.pointerType !== 'touch') show() },
    onPointerLeave: (e: React.PointerEvent<HTMLElement>) => { p.onPointerLeave?.(e); if (!(openOnPress && e.pointerType === 'touch')) hide() },
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => { p.onPointerDown?.(e); if (openOnPress) show(true); else hide(true) },
    onFocus: (e: React.FocusEvent<HTMLElement>) => { p.onFocus?.(e); if (ringOn(e.target as HTMLElement)) show(true) },
    onBlur: (e: React.FocusEvent<HTMLElement>) => { p.onBlur?.(e); hide(true) },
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

/** Cut off on one line, or after its last line (--lines in ui.css). */
function isClipped(el: HTMLElement) {
  const st = getComputedStyle(el)
  const oneLine = /nowrap|pre/.test(st.whiteSpace) && /hidden|clip/.test(st.overflowX) && el.scrollWidth > el.clientWidth + 1
  const lines = Number(st.getPropertyValue('--lines')) > 0 && el.scrollHeight > el.clientHeight + 1
  return oneLine || lines
}

/** The text as it reads on screen, with what CSS draws between pieces (a "·" between facts). */
function readText(el: HTMLElement): string {
  const pseudo = (node: Element, which: '::before' | '::after') => {
    const c = getComputedStyle(node, which).content
    return c && c !== 'none' && c !== 'normal' && /^["']/.test(c) ? c.slice(1, -1).replace(/\\"/g, '"') : ''
  }
  const walk = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? ''
    if (!(node instanceof HTMLElement)) return ''
    if (node.getAttribute('aria-hidden') === 'true' || getComputedStyle(node).display === 'none') return ''
    const sep = pseudo(node, '::after')
    return pseudo(node, '::before') + [...node.childNodes].map(walk).join('') + (sep && sep.trim() ? ` ${sep.trim()} ` : sep)
  }
  return walk(el).replace(/\s+/g, ' ').trim()
}

/** Where no tooltip of this kind belongs: in a <Tooltip>'s trigger, in a tooltip, or where text is typed. */
// An iframe's title names it for screen readers; as a hover chip it would lie over whatever sits above the page.
const OFF_LIMITS = '[data-tip], .tooltip, iframe, [contenteditable="true"], input, textarea, select'
/** A table cell cut off in a doc or a note being written is still read in full by pointing at it. */
const offLimits = (el: Element) => !!el.closest(OFF_LIMITS) && !el.closest('[contenteditable="true"] :is(td, th)')

/** The clipped text nearest the pointer: the element under it, or one a few levels up. */
function clippedFrom(start: Element | null): HTMLElement | null {
  let el: Element | null = start
  for (let i = 0; el && i < 6; i++, el = el.parentElement) {
    if (offLimits(el)) return null
    if (el instanceof HTMLElement && isClipped(el)) return el
  }
  return null
}

/** The element whose native title applies here (one taken over while its tooltip is open counts too). */
const titledFrom = (start: Element | null) => start?.closest<HTMLElement | SVGElement>('[title], [data-auto-title]') ?? null
const titleOf = (el: Element) => (el.getAttribute('title') ?? (el as HTMLElement).dataset.autoTitle ?? '').trim()

type Tip = { el: Element; text: string; clipped: boolean }

/**
 * What to show for the element at `start`: the title of the nearest titled element, or the whole of text cut off
 * at its edge when that text sits deeper (a clipped name inside a titled button shows the name).
 */
function tipFrom(start: Element | null): Tip | null {
  if (!start || offLimits(start)) return null
  const titled = titledFrom(start)
  const clipped = clippedFrom(start)
  if (clipped && (!titled || (titled !== clipped && titled.contains(clipped)) || !titleOf(titled))) {
    const text = (clipped === titled ? titleOf(clipped) : '') || readText(clipped)
    return text ? { el: clipped, text, clipped: true } : null
  }
  if (titled && titleOf(titled)) return { el: titled, text: titleOf(titled), clipped: false }
  return null
}

/**
 * The page's tooltips that nobody wrote a <Tooltip> for, on the same dark chip:
 * - every native `title` is shown as this tooltip instead of the browser's own (taken off the element while the
 *   pointer is on it, so both never show, and put back after);
 * - any text cut off at its edge shows all of it; text that fits shows none.
 * On hover after a pause, at once when keyboard focus lands on (or in) it; Escape hides it. Never on touch.
 * Mount once per document.
 */
export function AutoTooltips() {
  const [tip, setTip] = useState<Tip | null>(null)
  const [shown, setShown] = useState<Tip | null>(null)
  if (tip && tip !== shown) setShown(tip)
  const openTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const { refs, floatingStyles, placement, isPositioned, update } = useFloating({
    placement: shown?.clipped ? 'top-start' : 'top',
    open: !!tip,
    strategy: 'fixed', transform: false,
    middleware: [offset(6), flip({ padding: 8 }), shift({ padding: 8 })],
    whileElementsMounted: autoUpdate,
  })
  const { mounted } = usePresence(!!tip, 120)
  usePlaceAgain(!!tip, isPositioned, update)

  useEffect(() => {
    let current: Element | null = null      // what the open tooltip is for
    let held: Element | null = null         // the element whose title is taken off for now
    const clear = () => { clearTimeout(openTimer.current); clearTimeout(closeTimer.current) }
    const giveBack = () => {
      const el = held as HTMLElement | null
      held = null
      if (!el || el.dataset.autoTitle === undefined) return
      if (!el.hasAttribute('title')) el.setAttribute('title', el.dataset.autoTitle)
      delete el.dataset.autoTitle
    }
    const hold = (el: Element | null) => {
      if (el === held) return
      giveBack()
      if (!el?.hasAttribute('title')) return
      ;(el as HTMLElement).dataset.autoTitle = el.getAttribute('title')!
      el.removeAttribute('title')
      held = el
    }
    const open = (next: Tip, now: boolean) => {
      clear()
      if (current === next.el) return
      const go = () => {
        if (!next.el.isConnected || (next.clipped && !isClipped(next.el as HTMLElement))) return
        // Its panel is open: a tooltip over that would only take the Escape meant for the panel.
        if (next.el.matches('[aria-haspopup][aria-expanded="true"]')) return
        current = next.el
        refs.setReference(next.el)
        setTip(next)
      }
      if (now || Date.now() < warmUntil) go()
      else openTimer.current = setTimeout(go, OPEN_DELAY)
    }
    const close = (now = false) => {
      clear()
      const done = () => {
        if (current) warmUntil = Date.now() + 400
        current = null
        giveBack()
        setTip(null)
      }
      if (now) done()
      else closeTimer.current = setTimeout(done, CLOSE_DELAY)
    }
    const onOver = (e: PointerEvent) => {
      const t = e.target instanceof Element ? e.target : null
      if (t?.closest('.auto-tip')) { clear(); return }
      // The browser's own tooltip never shows, a <Tooltip>'s trigger included: its title is held from the start.
      hold(titledFrom(t))
      if (e.pointerType === 'touch') return
      const next = tipFrom(t)
      if (next) open(next, false)
      else close()
    }
    const onFocus = (e: FocusEvent) => {
      const t = e.target as HTMLElement
      if (!(t instanceof Element) || !ringOn(t)) return
      const inside = [...t.querySelectorAll<HTMLElement>('*')].slice(0, 40).find(n => !n.closest(OFF_LIMITS) && isClipped(n))
      const next = tipFrom(t) ?? (inside ? { el: inside, text: readText(inside), clipped: true } : null)
      if (next?.text) open(next, true)
      else close(true)
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && current) { e.stopPropagation(); close(true) } }
    const now = () => close(true)
    document.addEventListener('pointerover', onOver)
    document.addEventListener('pointerdown', now, true)
    document.addEventListener('focusin', onFocus)
    document.addEventListener('focusout', now)
    document.addEventListener('keydown', onKey, true)
    window.addEventListener('scroll', now, true)
    return () => {
      clear(); giveBack()
      document.removeEventListener('pointerover', onOver)
      document.removeEventListener('pointerdown', now, true)
      document.removeEventListener('focusin', onFocus)
      document.removeEventListener('focusout', now)
      document.removeEventListener('keydown', onKey, true)
      window.removeEventListener('scroll', now, true)
    }
  }, [refs])

  if (!mounted || !shown) return null
  const [side, align] = placement.split('-')
  // Inside an open modal <dialog> it must live in the dialog: everything outside is drawn below it.
  const host = shown.el.closest('dialog[open]') ?? document.body
  return createPortal(
    <div ref={refs.setFloating} role="tooltip" aria-hidden="true" className="tooltip auto-tip"
      data-state={tip ? 'open' : 'closed'} data-side={side} data-align={align} data-placed={isPositioned || !tip || undefined} style={floatingStyles}>
      <div className="tooltip-body">{shown.text}</div>
    </div>,
    host,
  )
}
