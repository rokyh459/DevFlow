import { useLayoutEffect, useState } from 'react'

/**
 * Reload without anything moving. On pagehide the page's markup and scroll positions are saved to
 * sessionStorage; public/snapshot.js paints them before any script runs. The app renders underneath, and once
 * its DOM has been quiet for a moment (the database answered, counts and lists filled in) it takes the saved
 * scroll positions and the snapshot is removed in one frame. If anything doesn't match (another page, theme or
 * window size) there's no snapshot, and the startup frame (index.html's .boot) shows instead.
 */
const KEY = 'devflow-snapshot'
/**
 * The popup's: kept in localStorage (its sessionStorage goes with it each time it closes) and saved whenever the page
 * settles too, since Chrome may close it without time for more. public/snapshot.js paints it when the popup opens.
 */
const POPUP_KEY = 'devflow-popup-snapshot'
const POPUP_SAVE_MS = 900
const MAX = 3_000_000 // characters; a very large page just isn't saved
const QUIET_MS = 160
const GIVE_UP_MS = 2500
const SETTLE_MS = 1400 // > glass-scroll's 1100ms hide delay
const USER_EVENTS = ['wheel', 'pointerdown', 'keydown', 'touchstart'] as const

/** css: the stylesheets the page had (a page's own come with its code, later than the first paint). */
interface Snapshot { css?: string[]; hash: string; theme?: string; sidebar?: string; w: number; h: number; at: number; html: string; scroll: number[]; frame?: boolean }
/** The sidebar and an empty page, kept for good: what a reload without a snapshot (a new tab, a resized window) shows. */
const FRAME_KEY = 'devflow-frame'

/**
 * What is still being read for the page (database queries, mostly). The snapshot stays until none is left, so a list
 * that is empty for a moment after a reload is never shown empty. See useHoldSnapshot.
 */
const reading = new Set<object>()
let changed = () => {}
export function holdSnapshot(token: object, busy: boolean) {
  if (busy) reading.add(token); else if (reading.delete(token)) changed()
}
/** A component that is still reading what it shows keeps the pre-reload snapshot up until it has it. */
export function useHoldSnapshot(busy: boolean) {
  const [token] = useState(() => ({}))
  useLayoutEffect(() => { holdSnapshot(token, busy) }, [busy])
  useLayoutEffect(() => () => holdSnapshot(token, false), [])
}

let forgotten = false
/** The page leaves for another workspace: what it shows now must not paint over that one. */
export function forgetSnapshots() {
  forgotten = true
  try { sessionStorage.removeItem(KEY); localStorage.removeItem(FRAME_KEY); localStorage.removeItem(POPUP_KEY) } catch { /* not there */ }
}

export function saveSnapshotOnLeave(popup = false) {
  const save = () => {
    const root = document.getElementById('root')
    if (!root || forgotten) return
    // Reloaded again before the last snapshot was let go: that one still shows the page best.
    const before = (window as unknown as { __devflowSnapshot?: Snapshot }).__devflowSnapshot
    if (document.documentElement.classList.contains('restoring')) {
      if (before && !before.frame && !popup) try { sessionStorage.setItem(KEY, JSON.stringify({ ...before, at: Date.now() })) } catch { /* full: skip */ }
      return
    }
    // Open dialogs and anything in the top layer can't be painted statically: leave them out.
    const copy = root.cloneNode(true) as HTMLElement
    copy.querySelectorAll('dialog, .boot').forEach(el => el.remove())
    // Windows and their dock are portalled to <body>, outside #root: the picture has them too, after the page, so the
    // page's scroll boxes keep their order (scroll below).
    const layers = [...document.querySelectorAll<HTMLElement>('.windows, .dock')].filter(el => !root.contains(el) && !el.closest('#snapshot'))
    const html = copy.innerHTML + layers.map(el => el.outerHTML).join('')
    if (!html || html.length > MAX) return
    const scroll = [...root.querySelectorAll<HTMLElement>('.scroll-area-inner')].map(el => el.scrollTop)
    const s: Snapshot = {
      hash: location.hash, theme: document.documentElement.dataset.theme, sidebar: document.documentElement.dataset.sidebar,
      w: innerWidth, h: innerHeight, at: Date.now(), html, scroll,
      css: [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map(l => l.href),
    }
    if (popup) { try { localStorage.setItem(POPUP_KEY, JSON.stringify(s)) } catch { /* full: skip */ } return }
    try { sessionStorage.setItem(KEY, JSON.stringify(s)) } catch { /* full: skip */ }
    // The frame: the same, with the page itself left empty and no page marked as the current one.
    const shell = copy.querySelector('.shell')
    if (shell) {
      shell.querySelectorAll('.main-inner').forEach(el => { el.innerHTML = '' })
      shell.querySelectorAll('[aria-current]').forEach(el => el.removeAttribute('aria-current'))
      try { localStorage.setItem(FRAME_KEY, JSON.stringify({ ...s, hash: '', html: copy.innerHTML, scroll: [...root.querySelectorAll<HTMLElement>('.scroll-area-inner')].map(el => (el.closest('.stage') ? 0 : el.scrollTop)), frame: true })) } catch { /* full: skip */ }
    }
  }
  addEventListener('pagehide', save)
  if (!popup) return
  addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') save() })
  // The popup can be gone before pagehide gets its turn: save once the page has been still for a moment, and after a scroll.
  let timer: ReturnType<typeof setTimeout> | undefined
  const later = () => { clearTimeout(timer); timer = setTimeout(() => { if (!document.documentElement.classList.contains('restoring') && reading.size === 0) save() }, POPUP_SAVE_MS) }
  const start = () => {
    const root = document.getElementById('root')
    if (!root) return
    new MutationObserver(later).observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'hidden', 'aria-current', 'data-state', 'value'] })
    addEventListener('scroll', later, { capture: true, passive: true })
    addEventListener('input', later, { capture: true, passive: true })
  }
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', start, { once: true }); else start()
}

/** Call once the app is rendering for real: removes the snapshot when the DOM under #root has settled. */
export function releaseSnapshotWhenSettled() {
  const shot = document.getElementById('snapshot')
  const saved = (window as unknown as { __devflowSnapshot?: Snapshot }).__devflowSnapshot
  const root = document.getElementById('root')
  if (!shot || !root) return
  let quiet: ReturnType<typeof setTimeout>
  const done = () => {
    mo.disconnect()
    changed = () => {}
    removeEventListener('hashchange', done)
    clearTimeout(quiet)
    clearTimeout(giveUp)
    // Same scroll positions as before the reload, then swap in one frame.
    if (saved) root.querySelectorAll<HTMLElement>('.scroll-area-inner').forEach((el, i) => { if (saved.scroll[i]) el.scrollTop = saved.scroll[i] })
    // Restoring the scroll (and the sidebar revealing its active page) shows the overlay scrollbars and animates
    // the edge fades, which would move over the restored page: hide those scrollbars and make the fades instant
    // until the scrollbars' own hide delay has passed, or until the user scrolls, clicks or types.
    const html = document.documentElement
    html.classList.add('settling')
    const settled = () => {
      html.classList.remove('settling')
      clearTimeout(t)
      for (const e of USER_EVENTS) removeEventListener(e, settled, true)
    }
    const t = setTimeout(settled, SETTLE_MS)
    for (const e of USER_EVENTS) addEventListener(e, settled, { capture: true, passive: true })
    // Two frames: the scroll events from the restore run first and set the edge fades (instantly, see .settling).
    requestAnimationFrame(() => requestAnimationFrame(() => {
      shot.remove()
      html.classList.remove('restoring')
    }))
  }
  // Quiet means nothing changed for a moment, nothing is still being read and no skeleton is waiting for its answer.
  const busy = () => reading.size > 0 || !!root.querySelector('.load.skel')
  const wait = () => { clearTimeout(quiet); quiet = setTimeout(() => (busy() ? wait() : done()), QUIET_MS) }
  changed = wait
  const mo = new MutationObserver(wait)
  // Content and state only: style attributes change on every scrollbar or animation frame and would never settle.
  mo.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'hidden', 'aria-current', 'data-on', 'data-state'] })
  wait()
  const giveUp = setTimeout(done, GIVE_UP_MS)
  // Going to another page right after a reload: the old picture mustn't cover it.
  addEventListener('hashchange', done)
  if (saved && !saved.frame && saved.hash !== location.hash) done()
}
