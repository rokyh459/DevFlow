import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { edgeSpeed, offsetIn } from '@devflow/ui/drag'
import { placeItem, placeSection } from '@devflow/kit/routing/navLayout'
import { useNavLayout } from '@devflow/kit/routing/useNavLayout'
import { type NavSection } from '@devflow/kit/routing/navGroups'

export type NavDrag = { kind: 'item' | 'section'; key: string }
/** What the held thing would come after (null: first), and for a page or project, in which group. */
type Target = { section?: string; after: string | null }

const FLIP = 'nav-flip'
const flipOf = (el: HTMLElement) => el.dataset.flip!
/** Where everything that can move is drawn now, also halfway through a move. */
function positions(root: HTMLElement) {
  const top = root.getBoundingClientRect().top
  return new Map([...root.querySelectorAll<HTMLElement>('[data-flip]')].map(el => [flipOf(el), el.getBoundingClientRect().top - top]))
}

/**
 * Dragging in the sidebar, the same in and outside its edit mode: what is held follows the pointer, the rest slides
 * aside, and the move is saved on release (Esc cancels). It works from the markup: a group is `[data-section]`, a page
 * or project in it `[data-flip="i:<path>"]`, and whatever else should slide along has a `data-flip` of its own.
 * `data-limit` on a group says how many rows it shows: a drop always lands on one of those.
 */
export function useNavDrag(root: React.RefObject<HTMLElement | null>, on = true) {
  const layout = useNavLayout()
  const [drag, setDrag] = useState<NavDrag | null>(null)
  const [target, setTarget] = useState<Target | null>(null)
  const held = useRef<NavDrag | null>(null)
  const aim = useRef<Target | null>(null)
  const pointer = useRef({ y: 0, clientY: 0, grab: 0 })
  const stop = useRef<() => void>(() => {})

  /** The groups as they are, or while something is held, as they'd be if it were let go now. */
  const shown: NavSection[] = !drag || !target ? layout.sections
    : drag.kind === 'section' ? placeSection(layout.sections, drag.key, target.after)
      : placeItem(layout.sections, drag.key, target.section!, target.after, layout.pins)

  const element = (d: NavDrag | null) => (d && root.current?.querySelector<HTMLElement>(d.kind === 'item' ? `[data-flip="${CSS.escape(`i:${d.key}`)}"]` : `[data-section="${CSS.escape(d.key)}"]`)) || null
  /** Puts what is held under the pointer, wherever its slot is now. */
  const follow = () => {
    const el = element(held.current)
    if (el && root.current) el.style.transform = `translateY(${pointer.current.y - pointer.current.grab - offsetIn(el, root.current)}px)`
  }

  /* After a change of order, everything slides from where it was drawn to its new slot. Where it was is read while
     rendering, just before the DOM changes: read any earlier, a group folded since then would count as a move. */
  const signature = JSON.stringify([shown.map(s => [s.id, s.items]), drag])
  const last = useRef(signature), before = useRef<Map<string, number> | null>(null), dropped = useRef<{ drag: NavDrag; el: HTMLElement | null } | null>(null)
  if (on && signature !== last.current && root.current) before.current = positions(root.current)
  useLayoutEffect(() => {
    const box = root.current, from = before.current, changed = signature !== last.current
    last.current = signature
    before.current = null
    const letGo = drag ? null : dropped.current
    if (letGo) { if (letGo.el) letGo.el.style.transform = ''; dropped.current = null }
    if (!box || !on) return
    if (changed && from && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const rows = [...box.querySelectorAll<HTMLElement>('[data-flip]')].filter(el => !el.closest('[data-lifted]'))
      rows.forEach(el => el.getAnimations().forEach(a => { if (a.id === FLIP) a.cancel() }))
      const now = positions(box)
      for (const el of rows) {
        const was = from.get(flipOf(el)), by = was === undefined ? 0 : was - now.get(flipOf(el))!
        if (Math.abs(by) < 0.5) continue
        // What was let go glides into its slot above the others.
        const top = letGo && (letGo.drag.kind === 'item' ? flipOf(el) === `i:${letGo.drag.key}` : el.closest<HTMLElement>('[data-section]')?.dataset.section === letGo.drag.key)
        const over = top ? { zIndex: 5 } : {}
        el.animate([{ transform: `translateY(${by}px)`, ...over }, { transform: 'translateY(0)', ...over }], { id: FLIP, duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' })
      }
    }
    follow()
  })

  const where = (): Target | null => {
    const box = root.current, d = held.current
    if (!box || !d) return null
    const y = pointer.current.y
    const groups = [...box.querySelectorAll<HTMLElement>('[data-section]')]
    if (d.kind === 'section') {
      const others = groups.filter(g => g.dataset.section !== d.key)
      const i = others.findIndex(g => y < offsetIn(g, box) + g.offsetHeight / 2)
      return { after: others[(i < 0 ? others.length : i) - 1]?.dataset.section ?? null }
    }
    const el = element(d)
    if (!el) return null
    // It goes by where the held row is, not by where in it the pointer is: the others part once it is halfway to the next place.
    const height = el.offsetHeight, top = y - pointer.current.grab, middle = top + height / 2
    const group = groups.find(g => middle < offsetIn(g, box) + g.offsetHeight + 6) ?? groups[groups.length - 1]
    if (!group) return null
    /** The top of a row as it would be without the gap for what is held. */
    const closed = (r: HTMLElement) => offsetIn(r, box) - (group.contains(el) && el.compareDocumentPosition(r) & Node.DOCUMENT_POSITION_FOLLOWING ? height : 0)
    const rows = [...group.querySelectorAll<HTMLElement>('[data-flip^="i:"]:not([data-folded])')].filter(r => flipOf(r) !== `i:${d.key}`)
    let i = rows.findIndex(r => top < closed(r) + r.offsetHeight / 2)
    if (i < 0) i = rows.length
    if (group.dataset.limit) i = Math.min(i, Number(group.dataset.limit) - 1)
    return { section: group.dataset.section!, after: i ? flipOf(rows[i - 1]).slice(2) : null }
  }
  const retarget = () => {
    const t = where(), cur = aim.current
    if (t && (!cur || cur.after !== t.after || cur.section !== t.section)) { aim.current = t; setTarget(t) }
    follow()
  }

  const finish = (save: boolean) => {
    stop.current()
    const d = held.current, t = aim.current
    if (!d) return
    if (save && t) { if (d.kind === 'item') layout.dropItem(d.key, t.section!, t.after); else layout.dropSection(d.key, t.after) }
    dropped.current = { drag: d, el: element(d) }
    held.current = aim.current = null
    document.documentElement.classList.remove('nav-dragging')
    setDrag(null)
    setTarget(null)
  }

  /** For `onPointerDown` of whatever something is dragged by. A press that doesn't move stays a click. */
  const grab = (d: NavDrag) => (e: React.PointerEvent<HTMLElement>) => {
    const box = root.current, row = element(d)
    if (e.button !== 0 || !box || !row || held.current) return
    stop.current()
    // Where in the row it was pressed, measured now: the list may scroll before the pointer moves.
    const startY = e.clientY, inRow = startY - row.getBoundingClientRect().top, scroller = box.closest<HTMLElement>('.scroll-area-inner')
    let raf = 0
    const at = (clientY: number) => { pointer.current.clientY = clientY; pointer.current.y = clientY - box.getBoundingClientRect().top }
    // Near the top or bottom edge, the list scrolls by itself so a page can travel anywhere.
    const autoscroll = () => {
      raf = requestAnimationFrame(autoscroll)
      const speed = scroller ? edgeSpeed(scroller, pointer.current.clientY) : 0
      if (speed) scroller!.scrollBy({ top: speed })
    }
    // Scrolled by itself or with the wheel, what is held stays under the pointer.
    const scrolled = () => { if (held.current) { at(pointer.current.clientY); retarget() } }
    const lift = () => {
      pointer.current.grab = inRow
      held.current = d
      // A link pressed by mouse has the focus, and any key (Esc) would draw its ring around the held row.
      const focused = document.activeElement
      if (focused instanceof HTMLElement && focused.matches('a, .nav-label') && row.contains(focused)) focused.blur()
      document.documentElement.classList.add('nav-dragging')
      setDrag(d)
      raf = requestAnimationFrame(autoscroll)
      // Letting go of a link after dragging it must not open it, also when Esc ended the drag first.
      const swallow = (ev: Event) => { ev.preventDefault(); ev.stopPropagation() }
      const end = () => { window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end); setTimeout(() => window.removeEventListener('click', swallow, true)) }
      window.addEventListener('click', swallow, true)
      window.addEventListener('pointerup', end)
      window.addEventListener('pointercancel', end)
    }
    const move = (ev: PointerEvent) => {
      if (!ev.buttons) return finish(true) // let go outside the window
      at(ev.clientY)
      if (!held.current) {
        if (Math.abs(ev.clientY - startY) < 4) return
        lift()
      }
      retarget()
    }
    const up = () => finish(true), cancel = () => finish(false)
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape' || !held.current) return
      ev.preventDefault()
      ev.stopPropagation()
      cancel()
    }
    scroller?.addEventListener('scroll', scrolled, { passive: true })
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('keydown', key, true)
    stop.current = () => {
      cancelAnimationFrame(raf)
      scroller?.removeEventListener('scroll', scrolled)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('keydown', key, true)
      stop.current = () => {}
    }
  }
  useEffect(() => () => {
    stop.current()
    if (held.current) document.documentElement.classList.remove('nav-dragging')
  }, [])

  return { drag, shown, grab }
}
