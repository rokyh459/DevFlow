/**
 * Reload without anything moving. On pagehide the page's markup and scroll positions are saved to
 * sessionStorage; public/snapshot.js paints them before any script runs. The app renders underneath, and once
 * its DOM has been quiet for a moment (the database answered, counts and lists filled in) it takes the saved
 * scroll positions and the snapshot is removed in one frame. If anything doesn't match (another page, theme or
 * window size) there's no snapshot, and the startup frame (index.html's .boot) shows instead.
 */
const KEY = 'devflow-snapshot'
const MAX = 3_000_000 // characters; a very large page just isn't saved
const QUIET_MS = 160
const GIVE_UP_MS = 2500
const SETTLE_MS = 1400 // > glass-scroll's 1100ms hide delay
const USER_EVENTS = ['wheel', 'pointerdown', 'keydown', 'touchstart'] as const

interface Snapshot { hash: string; theme?: string; sidebar?: string; w: number; h: number; at: number; html: string; scroll: number[] }

export function saveSnapshotOnLeave() {
  addEventListener('pagehide', () => {
    const root = document.getElementById('root')
    if (!root || document.documentElement.classList.contains('restoring')) return
    // Open dialogs and anything in the top layer can't be painted statically: leave them out.
    const copy = root.cloneNode(true) as HTMLElement
    copy.querySelectorAll('dialog, .boot').forEach(el => el.remove())
    const html = copy.innerHTML
    if (!html || html.length > MAX) return
    const scroll = [...root.querySelectorAll<HTMLElement>('.scroll-area-inner')].map(el => el.scrollTop)
    const s: Snapshot = {
      hash: location.hash, theme: document.documentElement.dataset.theme, sidebar: document.documentElement.dataset.sidebar,
      w: innerWidth, h: innerHeight, at: Date.now(), html, scroll,
    }
    try { sessionStorage.setItem(KEY, JSON.stringify(s)) } catch { /* full: skip */ }
  })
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
  const mo = new MutationObserver(() => { clearTimeout(quiet); quiet = setTimeout(done, QUIET_MS) })
  // Content and state only: style attributes change on every scrollbar or animation frame and would never settle.
  mo.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'hidden', 'aria-current', 'data-on', 'data-state'] })
  quiet = setTimeout(done, QUIET_MS)
  const giveUp = setTimeout(done, GIVE_UP_MS)
  // Going to another page right after a reload: the old picture mustn't cover it.
  addEventListener('hashchange', done)
  if (saved && saved.hash !== location.hash) done()
}
