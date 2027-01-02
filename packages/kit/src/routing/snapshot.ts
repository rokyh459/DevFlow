import { useLayoutEffect, useState } from 'react'

/**
 * Reload without anything moving. On pagehide the page's markup and scroll positions are saved to
 * sessionStorage; packages/app/public/snapshot.js paints them before any script runs. The app renders underneath, and once
 * its DOM has been quiet for a moment (the database answered, counts and lists filled in) it takes the saved
 * scroll positions and the snapshot is removed in one frame. If anything doesn't match (another page, theme or
 * window size) there's no snapshot, and the startup frame (index.html's .boot) shows instead.
 */
const KEY = 'devflow-snapshot'
/**
 * The popup's: kept in localStorage (its sessionStorage goes with it each time it closes) and saved whenever the page
 * settles too, since Chrome may close it without time for more. packages/app/public/snapshot.js paints it when the popup opens.
 */
const POPUP_KEY = 'devflow-popup-snapshot'
const POPUP_SAVE_MS = 900
const MAX = 3_000_000 // characters; a very large page just isn't saved
const MAX_DRAWN = 1_500_000 // the same, for all its canvases
const QUIET_MS = 160
const GIVE_UP_MS = 2500
/** The frame has an empty page in it: better the page's own skeletons than nothing, when its answers take longer than this. */
const FRAME_MS = 350
const SETTLE_MS = 1400 // > glass-scroll's 1100ms hide delay
const USER_EVENTS = ['wheel', 'pointerdown', 'keydown', 'touchstart'] as const

/** css: the stylesheets the page had (a page's own come with its code, later than the first paint). */
interface Snapshot { css?: string[]; hash: string; theme?: string; palette?: string; sidebar?: string; w: number; h: number; at: number; html: string; scroll: number[]; /** What the canvases showed: markup has only their size. */ drawn?: string[]; frame?: boolean }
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

/** The canvases of `from` as pictures in `drawn`, each marked in the copy with its number. packages/app/public/snapshot.js draws them. */
function copyDrawings(from: HTMLElement, copy: HTMLElement, drawn: string[]) {
  const copies = copy.querySelectorAll('canvas')
  from.querySelectorAll('canvas').forEach((canvas, i) => {
    if (!canvas.clientWidth || !canvas.width || canvas.closest('dialog, [data-private]')) return
    try {
      const picture = canvas.toDataURL()
      if (picture.length + drawn.reduce((n, d) => n + d.length, 0) > MAX_DRAWN) return
      copies[i].dataset.drawn = String(drawn.push(picture) - 1)
    } catch { /* it shows a picture from elsewhere, which can't be read: left empty */ }
  })
}

/** A field that takes the focus by itself has its ring in the picture too, which can't be focused. */
function keepFocusRing(from: HTMLElement, copy: HTMLElement) {
  const el = document.activeElement
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) || !from.contains(el)) return
  const all = 'input, textarea', at = [...from.querySelectorAll(all)].indexOf(el), box = (e?: Element | null) => e?.closest<HTMLElement>('.control') ?? e as HTMLElement | undefined
  const twin = box(copy.querySelectorAll(all)[at]), now = getComputedStyle(box(el)!)
  if (twin) Object.assign(twin.style, { outline: now.outline, outlineOffset: now.outlineOffset, boxShadow: now.boxShadow, borderColor: now.borderColor })
}

/** A password or credentials on screen aren't written to disk with the picture of the page. */
function dropSecrets(copy: HTMLElement) {
  copy.querySelectorAll('[data-secret], input[type="password"]').forEach(el => { if (el instanceof HTMLInputElement) { el.removeAttribute('value'); el.value = '' } else el.textContent = '••••••••' })
}

/** Where even a name says too much (what is in Passwords): nothing in it is kept, nor what its box is called. Only how tall it is, or what is around it would jump. */
function dropPrivate(from: HTMLElement, copy: HTMLElement) {
  const own = [from, ...from.querySelectorAll<HTMLElement>('[data-private]')], copies = [copy, ...copy.querySelectorAll<HTMLElement>('[data-private]')]
  for (const [i, el] of copies.entries()) {
    if (!el.hasAttribute('data-private')) continue
    if (own[i].offsetHeight) el.style.minHeight = `${own[i].offsetHeight}px`
    el.replaceChildren()
    for (const name of ['aria-label', 'title']) el.removeAttribute(name)
  }
}
/** The scroll boxes the picture has too, in its order. */
const scrollBoxes = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('.scroll-area-inner')].filter(el => !el.closest('[data-private]'))

/** The button that closed the popup is still being pressed: standing still, its ripple would be a solid block over the icon. */
function dropPresses(copy: HTMLElement) {
  copy.querySelectorAll('.ripple').forEach(el => el.remove())
  copy.querySelectorAll('[data-pressed]').forEach(el => el.removeAttribute('data-pressed'))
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
    const drawn: string[] = []
    // Copied into a document that isn't shown: in this one every picture would be fetched again on the way out.
    const still = document.implementation.createHTMLDocument('')
    const copyOf = (el: HTMLElement) => { const copy = still.importNode(el, true); if (!popup) { copyDrawings(el, copy, drawn); keepFocusRing(el, copy) } dropPresses(copy); dropPrivate(el, copy); dropSecrets(copy); return copy }
    const copy = copyOf(root)
    copy.querySelectorAll('dialog, .boot').forEach(el => el.remove())
    // Windows and their dock are portalled to <body>, outside #root: the picture has them too, after the page, so the
    // page's scroll boxes keep their order (scroll below).
    const layers = [...document.querySelectorAll<HTMLElement>('.windows, .dock, .db-diagram.full')].filter(el => !root.contains(el) && !el.closest('#snapshot'))
    const html = copy.innerHTML + layers.map(el => copyOf(el).outerHTML).join('')
    if (!html || html.length > MAX) return
    // What scripts style themselves (the SQL editor) isn't in any file: it goes with the picture.
    const own = [...document.adoptedStyleSheets, ...[...document.querySelectorAll('style')].filter(el => !el.closest('#snapshot')).map(el => el.sheet)].flatMap(sheet => [...sheet?.cssRules ?? []].map(r => r.cssText)).join('\n')
    const scroll = scrollBoxes(root).map(el => el.scrollTop)
    const s: Snapshot = {
      hash: location.hash, theme: document.documentElement.dataset.theme, palette: document.documentElement.dataset.palette, sidebar: document.documentElement.dataset.sidebar,
      w: innerWidth, h: innerHeight, at: Date.now(), html: own ? `<style>${own.replace(/<\//g, '<\\/')}</style>${html}` : html, scroll, drawn,
      css: [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map(l => l.href),
    }
    if (popup) { try { localStorage.setItem(POPUP_KEY, JSON.stringify(s)) } catch { /* full: skip */ } return }
    try { sessionStorage.setItem(KEY, JSON.stringify(s)) } catch { /* full: skip */ }
    // The frame: the same, with the page itself left empty and no page marked as the current one.
    const shell = copy.querySelector('.shell')
    if (shell) {
      shell.querySelectorAll('.main-inner').forEach(el => { el.innerHTML = '' })
      shell.querySelectorAll('[aria-current]').forEach(el => el.removeAttribute('aria-current'))
      try { localStorage.setItem(FRAME_KEY, JSON.stringify({ ...s, drawn: undefined, hash: '', html: copy.innerHTML, scroll: scrollBoxes(root).map(el => (el.closest('.stage') ? 0 : el.scrollTop)), frame: true })) } catch { /* full: skip */ }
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
    if (saved) scrollBoxes(root).forEach((el, i) => { if (saved.scroll[i]) el.scrollTop = saved.scroll[i] })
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
      // What was arriving underneath has arrived: a fade that still runs would show as a blink.
      if (saved && !saved.frame) for (const a of root.getAnimations({ subtree: true })) if (a.timeline === document.timeline && Number.isFinite(a.effect?.getComputedTiming().endTime)) a.finish()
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
  const giveUp = setTimeout(done, saved?.frame ? FRAME_MS : GIVE_UP_MS)
  // Going to another page right after a reload: the old picture mustn't cover it.
  addEventListener('hashchange', done)
  if (saved && !saved.frame && saved.hash !== location.hash) done()
}
