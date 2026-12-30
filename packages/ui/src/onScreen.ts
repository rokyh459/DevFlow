import { useLayoutEffect, type RefObject } from 'react'

/**
 * Keeps a popup that places itself (a toolbar over a table, a menu by the caret) all in sight: moved sideways back inside
 * the window (and the app's window it belongs to), and inside what clips it when it isn't fixed to the window, and made narrower, to wrap, when it is wider
 * than the room there is. Measured as drawn, so its real width counts, not a guess.
 */
export function keepOnScreen(el: HTMLElement, margin = 8, within?: Element | null) {
  el.style.translate = ''
  el.style.maxWidth = ''
  let left = margin, right = document.documentElement.clientWidth - margin
  // Inside the window (of the app's own) that what it is for stands in, wrapped when it is wider: unless that is tiny.
  const area = within && closestWin(within)?.getBoundingClientRect()
  if (area && area.width - 2 * margin >= 200) { left = Math.max(left, area.left + margin); right = Math.min(right, area.right - margin) }
  // Fixed to the window, only the window's edges count; otherwise every box above it that cuts off what overflows it.
  if (getComputedStyle(el).position !== 'fixed') {
    for (let up = parentOf(el); up; up = parentOf(up)) {
      if (getComputedStyle(up).overflowX === 'visible') continue
      const r = up.getBoundingClientRect()
      left = Math.max(left, r.left + margin); right = Math.min(right, r.right - margin)
    }
  }
  const room = Math.max(0, right - left)
  if (el.getBoundingClientRect().width > room) el.style.maxWidth = `${room}px`
  const r = el.getBoundingClientRect()
  const dx = r.left < left ? left - r.left : r.right > right ? right - r.right : 0
  if (dx) el.style.translate = `${Math.round(dx)}px 0`
}

/** The app's window it stands in, also from inside a doc's shadow root. */
function closestWin(el: Element): Element | null {
  for (let at: Element | null = el; at; at = (at.getRootNode() as ShadowRoot).host ?? null) {
    const win = at.closest('.win')
    if (win) return win
    if (!(at.getRootNode() instanceof ShadowRoot)) return null
  }
  return null
}

/** Up the page, through a shadow root to its host. */
function parentOf(el: Element): HTMLElement | null {
  const up: Node | null = el.assignedSlot ?? el.parentNode
  return up instanceof ShadowRoot ? up.host as HTMLElement : up instanceof HTMLElement && up !== document.body ? up : null
}

/** `keepOnScreen` after each time it is drawn. `within`: what it belongs to, whose window it keeps inside when it can. */
export function useOnScreen(ref: RefObject<HTMLElement | null>, within?: () => Element | null | undefined) {
  useLayoutEffect(() => { if (ref.current) keepOnScreen(ref.current, 8, within?.()) })
}
