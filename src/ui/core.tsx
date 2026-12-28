import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** Join class names, skipping falsy ones. */
export const cx = (...names: unknown[]) => names.filter(Boolean).join(' ')

/** One callback ref that sets several refs (a forwarded one and our own). */
export function useMergedRefs<T>(...refs: (React.Ref<T> | undefined)[]) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useCallback((node: T | null) => {
    for (const ref of refs) {
      if (typeof ref === 'function') ref(node)
      else if (ref) (ref as React.MutableRefObject<T | null>).current = node
    }
  }, refs)
}

export const reducedMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

const marks: Record<string, number> = {}
/** A mark on <html> (data-<name>) while something is there, for styles elsewhere that make room for it. */
export function useMark(name: string, on: boolean) {
  useLayoutEffect(() => {
    if (!on) return
    marks[name] = (marks[name] ?? 0) + 1
    document.documentElement.dataset[name] = ''
    return () => { if (!--marks[name]) delete document.documentElement.dataset[name] }
  }, [name, on])
}

/**
 * Keeps something mounted while it animates out. `state` is 'open' once it has been painted closed for one
 * frame (so the enter transition runs), and 'closed' while leaving; `mounted` goes false after `exitMs`.
 */
export function usePresence(open: boolean, exitMs = 180) {
  const [mounted, setMounted] = useState(open)
  const [state, setState] = useState<'open' | 'closed'>(open ? 'open' : 'closed')
  useEffect(() => {
    if (open) {
      setMounted(true)
      const raf = requestAnimationFrame(() => requestAnimationFrame(() => setState('open')))
      return () => cancelAnimationFrame(raf)
    }
    setState('closed')
    const t = setTimeout(() => setMounted(false), reducedMotion() ? 0 : exitMs)
    return () => clearTimeout(t)
  }, [open, exitMs])
  return { mounted, state }
}

/**
 * Something floating that opens again while it is still leaving keeps its element, so nothing would place it anew
 * and it would stay hidden: ask for that here.
 */
export function usePlaceAgain(open: boolean, isPositioned: boolean, update: () => void) {
  useLayoutEffect(() => { if (open && !isPositioned) update() }, [open, isPositioned, update])
}

/**
 * Where floating things (menus, dropdowns, tooltips) are portalled. Inside a modal <dialog> they must live in
 * the dialog itself: everything outside an open modal is inert and drawn below the top layer.
 */
const PortalTarget = createContext<HTMLElement | null>(null)
export const PortalProvider = PortalTarget.Provider
/** Puts a part's own controls in a row its parent already has, so that they don't take a line of their own. The row gives its element once it is there. */
export const InRow = ({ row, children }: { row: HTMLElement | null; children: ReactNode }) => (row ? createPortal(children, row) : null)

export function Portal({ children }: { children: ReactNode }) {
  const target = useContext(PortalTarget)
  return createPortal(children, target ?? document.body)
}

/** Every element Tab can reach inside `root`, in order. */
export function tabbables(root: HTMLElement) {
  const selector = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]'
  return [...root.querySelectorAll<HTMLElement>(selector)].filter(el =>
    !el.hasAttribute('inert') && !el.closest('[inert]') && el.getClientRects().length > 0 && el.tabIndex >= 0)
}

/**
 * Floating things opened from inside a panel (a list under a field in a popover) are portalled elsewhere, but a
 * press on them is still inside that panel. The panel gives this set; what floats from inside it joins while open.
 */
const Inner = createContext<Set<HTMLElement> | null>(null)
export const InnerFloatingProvider = Inner.Provider
export function useInnerFloating(el: HTMLElement | null) {
  const set = useContext(Inner)
  useEffect(() => {
    if (!set || !el) return
    set.add(el)
    return () => { set.delete(el) }
  }, [set, el])
}

/** Close on a press outside every element in `refs` and in `inner` (pointerdown, so a drag that ends outside doesn't count as inside). */
export function useOutsidePress(active: boolean, refs: React.RefObject<HTMLElement | null>[], onOutside: () => void, inner?: Set<HTMLElement>) {
  const handler = useRef(onOutside)
  handler.current = onOutside
  useEffect(() => {
    if (!active) return
    const down = (e: PointerEvent) => {
      const path = e.composedPath()
      if (refs.some(r => r.current && path.includes(r.current))) return
      if (inner && [...inner].some(el => path.includes(el))) return
      handler.current()
    }
    document.addEventListener('pointerdown', down, true)
    return () => document.removeEventListener('pointerdown', down, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active])
}

/** Whether the focus ring is on this: focused with the keyboard, not given back quietly (below). */
export const ringOn = (el: Element | null) => !!el?.matches(':focus-visible') && !el.hasAttribute('data-quiet-focus')

/**
 * Gives the focus back to what opened a window. Browsers draw the ring after any typing, also on a button that was
 * clicked: `ring: false` leaves it out until the next key is pressed, so only who uses the keyboard sees it.
 */
export function returnFocus(el: HTMLElement, ring: boolean) {
  if (!ring) {
    el.setAttribute('data-quiet-focus', '')
    const end = () => {
      el.removeAttribute('data-quiet-focus')
      el.removeEventListener('blur', end)
      document.removeEventListener('keydown', end, true)
    }
    el.addEventListener('blur', end)
    document.addEventListener('keydown', end, true)
  }
  el.focus({ preventScroll: true })
}

/** A stable id for aria wiring, with an optional one from props winning. */
export function useStableId(given?: string) {
  const id = React.useId()
  return given ?? `df${id.replace(/:/g, '')}`
}
