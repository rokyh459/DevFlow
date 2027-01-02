import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { placeAfter } from './drag'

const FLIP = 'tab-flip', MS = 240
const tabsOf = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('a[data-tab]')]
const nameOf = (el: HTMLElement) => el.dataset.tab!
/** Where each tab that shows is drawn now, also halfway through a move. */
const positions = (root: HTMLElement) => {
  const left = root.getBoundingClientRect().left
  return new Map(tabsOf(root).filter(el => !el.dataset.away).map(el => [nameOf(el), el.getBoundingClientRect().left - left]))
}
/** Only another order: a tab that came or went moves nothing. */
const sameTabs = (a: string[], b: string[]) => a.length === b.length && a.every(x => b.includes(x))

/** `slot`: how many of the tabs that show come before it. `after`: null is first. */
interface Aim { slot: number; after: string | null }

/**
 * Tabs put in order by dragging them, as in the sidebar (useNavDrag): the held one follows the mouse, the others slide aside,
 * and it is saved on release (Esc cancels). The underline of the open tab goes with its tab.
 */
export function useTabDrag(nav: React.RefObject<HTMLElement | null>, names: string[], onMove?: (name: string, after: string | null) => void) {
  const [drag, setDrag] = useState<{ name: string; after: string | null } | null>(null)
  const held = useRef<{ name: string; grab: number; x: number; start: Aim; aim: Aim } | null>(null)
  const stop = useRef<() => void>(() => {})
  const shown = drag && names.includes(drag.name) ? placeAfter(names, drag.name, drag.after) : names

  const find = (name: string) => (nav.current && tabsOf(nav.current).find(el => nameOf(el) === name)) || null
  const barOf = () => nav.current?.querySelector<HTMLElement>('.tab-bar') ?? null
  const isOpen = (el: HTMLElement) => el.getAttribute('aria-current') === 'page'

  /** The others it can go between. Past those that fit are the ones under More, where it would be out of sight. */
  const others = (name: string) => {
    const all = nav.current ? tabsOf(nav.current) : [], cut = all.findIndex(el => el.dataset.away)
    return (cut < 0 ? all : all.slice(0, cut)).filter(el => nameOf(el) !== name)
  }
  const gapOf = () => parseFloat(getComputedStyle(nav.current!).columnGap) || 0
  /** The left edge of the held tab in the row, never outside it. */
  const leftOf = (el: HTMLElement) => {
    const last = Math.max(...tabsOf(nav.current!).filter(t => !t.dataset.away).map(t => t.offsetLeft + t.offsetWidth))
    return Math.max(0, Math.min(held.current!.x - held.current!.grab, last - el.offsetWidth))
  }
  /** Puts the held tab under the mouse, wherever its slot is now. */
  const follow = () => {
    const el = held.current && find(held.current.name)
    if (!el) return
    const by = `${leftOf(el) - el.offsetLeft}px`, bar = barOf()
    el.style.translate = by
    if (bar && isOpen(el)) bar.style.translate = by
  }

  /* After a change of order, each tab slides from where it was drawn to its new place. That is read while rendering, just before the DOM changes. */
  const signature = JSON.stringify([shown, drag?.name])
  const last = useRef({ signature, shown }), before = useRef<Map<string, number> | null>(null), letGo = useRef<HTMLElement | null>(null)
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined)
  if (onMove && signature !== last.current.signature && nav.current && sameTabs(shown, last.current.shown)) before.current = positions(nav.current)
  useLayoutEffect(() => {
    const root = nav.current, from = before.current, bar = barOf(), dropped = drag ? null : letGo.current
    last.current = { signature, shown }
    before.current = null
    if (dropped) {
      dropped.style.translate = ''
      if (bar) bar.style.translate = ''
      letGo.current = null
    }
    if (root && from) {
      // The underline has a slide of its own, for when another tab opens: here it goes with its tab.
      if (bar) bar.style.transition = 'none'
      clearTimeout(settle.current)
      if (!drag) settle.current = setTimeout(() => { const b = barOf(); if (b) b.style.transition = '' }, MS + 60)
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const tabs = tabsOf(root).filter(el => nameOf(el) !== drag?.name)
        for (const el of bar ? [...tabs, bar] : tabs) el.getAnimations().forEach(a => { if (a.id === FLIP) a.cancel() })
        const now = positions(root)
        for (const el of tabs) {
          const was = from.get(nameOf(el)), is = now.get(nameOf(el)), by = was === undefined || is === undefined ? 0 : was - is
          if (Math.abs(by) < 0.5) continue
          const how = { id: FLIP, duration: MS, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }, over = el === dropped ? { zIndex: 2 } : {}
          el.animate([{ translate: `${by}px`, ...over }, { translate: '0px', ...over }], how)
          if (isOpen(el)) bar?.animate([{ translate: `${by}px` }, { translate: '0px' }], how)
        }
      }
    }
    follow()
  })

  const retarget = () => {
    const h = held.current, el = h && find(h.name)
    if (!h || !el) return
    const gap = gapOf(), left = leftOf(el), list = others(h.name)
    // Each of the others where it would be without the held one: they part once it is halfway over the next.
    let x = 0, slot = 0
    for (const o of list) { if (left < x + o.offsetWidth / 2) break; x += o.offsetWidth + gap; slot++ }
    if (slot !== h.aim.slot) {
      h.aim = slot === h.start.slot ? h.start : { slot, after: slot ? nameOf(list[slot - 1]) : null }
      setDrag({ name: h.name, after: h.aim.after })
    }
    follow()
  }
  const finish = (save: boolean) => {
    stop.current()
    const h = held.current
    if (!h) return
    letGo.current = find(h.name)
    held.current = null
    delete document.documentElement.dataset.holding
    if (save && h.aim.after !== h.start.after) onMove?.(h.name, h.aim.after)
    setDrag(null)
  }

  /** A press that doesn't move stays a click. On touch the row isn't dragged: a swipe there is rarely meant to change it. */
  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    const root = nav.current, el = (e.target as Element).closest<HTMLElement>('a[data-tab]')
    // A row that slides sideways is slid by the mouse instead (SlideRows).
    if (!onMove || !root || !el || e.button !== 0 || e.pointerType === 'touch' || getComputedStyle(root).overflowX !== 'visible') return
    stop.current()
    const name = nameOf(el), startX = e.clientX, grab = startX - el.getBoundingClientRect().left
    const at = (x: number) => x - root.getBoundingClientRect().left
    const lift = () => {
      const i = names.indexOf(name), start = { slot: others(name).filter(o => names.indexOf(nameOf(o)) < i).length, after: names[i - 1] ?? null }
      held.current = { name, grab, x: at(startX), start, aim: start }
      // A pressed link has the focus, and any key (Esc) would draw its ring.
      el.blur()
      document.documentElement.dataset.holding = ''
      setDrag({ name, after: start.after })
      // Letting go of it must not open it, also when Esc ended the drag first.
      const swallow = (ev: Event) => { ev.preventDefault(); ev.stopPropagation() }
      const end = () => { window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end); setTimeout(() => window.removeEventListener('click', swallow, true)) }
      window.addEventListener('click', swallow, true)
      window.addEventListener('pointerup', end)
      window.addEventListener('pointercancel', end)
    }
    const move = (ev: PointerEvent) => {
      if (!ev.buttons) return finish(true) // let go outside the window
      if (!held.current) { if (Math.abs(ev.clientX - startX) < 5) return; lift() }
      held.current!.x = at(ev.clientX)
      retarget()
    }
    const up = () => finish(true), cancel = () => finish(false)
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape' || !held.current) return
      ev.preventDefault()
      ev.stopPropagation()
      cancel()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('keydown', key, true)
    stop.current = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('keydown', key, true)
      stop.current = () => {}
    }
  }
  useEffect(() => () => {
    stop.current()
    clearTimeout(settle.current)
    if (held.current) delete document.documentElement.dataset.holding
  }, [])

  /** Shift with ← or → moves the tab that has the focus. */
  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    const el = (e.target as Element).closest<HTMLElement>('a[data-tab]'), by = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
    if (!onMove || !el || !by || !e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return
    e.preventDefault()
    const name = nameOf(el), list = others(name).map(nameOf), slot = list.filter(n => names.indexOf(n) < names.indexOf(name)).length + by
    if (slot < 0 || slot > list.length) return
    onMove(name, slot ? list[slot - 1] : null)
    // Its element may have moved, which takes the focus away.
    requestAnimationFrame(() => find(name)?.focus())
  }

  return { shown, held: drag?.name, on: onMove && { onPointerDown, onKeyDown, onDragStart: (e: React.DragEvent) => e.preventDefault() } }
}
