import type { Board } from './board'
import { cardAt, rowOf, rowNear, onFold } from './boardHits'
import { mapView } from './boardMap'
import { clamp } from './boardTypes'

export function listenTo(board: Board) {
  const { canvas, map } = board
  const on = <K extends keyof HTMLElementEventMap>(el: HTMLElement, type: K, f: (e: HTMLElementEventMap[K]) => void) => { el.addEventListener(type, f, { passive: false }); board.off.push(() => el.removeEventListener(type, f)) }
  const spot = (e: MouseEvent, el: HTMLElement = canvas) => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] as const }
  const fingers = new Map<number, readonly [number, number]>()
  let grip: { card: number; x: number; y: number; ox: number; oy: number; moved: boolean } | null = null, apart = 0

  on(canvas, 'pointerdown', e => {
    if (e.button > 1) return
    const p = spot(e)
    canvas.setPointerCapture(e.pointerId)
    fingers.set(e.pointerId, p)
    board.flight = null
    if (fingers.size === 2) { const [a, b] = [...fingers.values()]; apart = Math.hypot(a[0] - b[0], a[1] - b[1]); grip = null; return }
    const end = board.hooks.edit && e.button === 0 ? rowNear(board, ...p, e.pointerType === 'touch' ? 16 : 9) : null
    if (end?.end) { board.pull = { card: end.card, row: end.row, x: (p[0] - board.view.x) / board.view.k, y: (p[1] - board.view.y) / board.view.k }; board.next(); return }
    const card = e.button === 1 ? -1 : cardAt(board, ...p)
    grip = { card, x: p[0], y: p[1], ox: card < 0 ? board.view.x : board.xs[card], oy: card < 0 ? board.view.y : board.ys[card], moved: false }
  })
  on(canvas, 'pointermove', e => {
    const p = spot(e)
    if (fingers.size === 2 && fingers.has(e.pointerId)) {
      const before = [...fingers.values()]
      fingers.set(e.pointerId, p)
      const [a, b] = [...fingers.values()], now = Math.hypot(a[0] - b[0], a[1] - b[1])
      board.pan((a[0] + b[0] - before[0][0] - before[1][0]) / 2, (a[1] + b[1] - before[0][1] - before[1][1]) / 2)
      if (apart) board.zoomBy(now / apart, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, true)
      apart = now
      return
    }
    if (board.pull) { board.pull.x = (p[0] - board.view.x) / board.view.k; board.pull.y = (p[1] - board.view.y) / board.view.k; board.next(); return }
    if (!grip && board.hooks.edit) {
      const near = rowNear(board, ...p, 9), was = board.row
      if (near?.card !== was?.card || near?.row !== was?.row || !!near?.end !== board.onEnd) { board.row = near; board.onEnd = !!near?.end; canvas.style.cursor = board.onEnd ? 'crosshair' : cardAt(board, ...p) < 0 ? '' : 'pointer'; board.next() }
    }
    if (!grip) {
      const over = cardAt(board, ...p)
      if (over !== board.hover) { board.hover = over; canvas.style.cursor = board.onEnd ? 'crosshair' : over < 0 ? '' : 'pointer'; board.next() }
      return
    }
    const dx = p[0] - grip.x, dy = p[1] - grip.y
    if (!grip.moved && Math.hypot(dx, dy) < 4) return
    if (!grip.moved && grip.card >= 0) void holdCard(board, grip.card)
    grip.moved = true
    canvas.style.cursor = 'grabbing'
    if (grip.card < 0) board.fitted = false
    if (grip.card < 0) board.view = { ...board.view, x: grip.ox + dx, y: grip.oy + dy }
    else { board.xs[grip.card] = grip.ox + dx / board.view.k; board.ys[grip.card] = grip.oy + dy / board.view.k }
    board.stir()
  })
  const release = (e: PointerEvent) => {
    fingers.delete(e.pointerId)
    apart = 0
    if (board.pull) {
      const { card, row, x, y } = board.pull, to = cardAt(board, x * board.view.k + board.view.x, y * board.view.k + board.view.y), { cards } = board.model
      board.pull = board.row = null
      board.onEnd = false
      const target = to < 0 ? null : rowOf(board, to, y)
      if (e.type === 'pointerup' && to >= 0 && to !== card) board.hooks.edit?.relate({ id: cards[card].id, column: cards[card].shown[row].name }, { id: cards[to].id, column: target === null ? null : cards[to].shown[target].name })
      board.next()
      board.catchUp()
      return
    }
    if (!grip) return
    if (grip.moved && grip.card >= 0) { board.held = -1; board.bounds(); board.landing = { card: grip.card, version: board.version + 1 }; board.changed(); board.hooks.moved(board.places()) }
    else if (!grip.moved && e.type === 'pointerup') {
      const card = board.model.cards[grip.card], row = card ? rowOf(board, grip.card, (spot(e)[1] - board.view.y) / board.view.k) : null
      if (onFold(board, grip.card, ...spot(e))) board.hooks.open(card.id)
      else board.hooks.select(card?.id ?? null, row === null ? null : card.shown[row].name)
    }
    grip = null
    canvas.style.cursor = board.hover < 0 ? '' : 'pointer'
    board.catchUp()
  }
  on(canvas, 'pointerup', release)
  on(canvas, 'pointercancel', release)
  on(canvas, 'pointerleave', () => { if (!grip && !board.pull && (board.hover >= 0 || board.row)) { board.hover = -1; board.row = null; board.onEnd = false; board.next() } })
  on(canvas, 'dblclick', e => { const i = cardAt(board, ...spot(e)); if (onFold(board, i, ...spot(e))) return; if (i >= 0) board.hooks.open(board.model.cards[i].id); else { const p = spot(e); board.hooks.edit?.add((p[0] - board.view.x) / board.view.k, (p[1] - board.view.y) / board.view.k) } })
  on(canvas, 'wheel', e => {
    e.preventDefault()
    const unit = e.deltaMode === 1 ? 16 : 1
    // A pinch on a touchpad comes as a wheel with Ctrl.
    if (e.ctrlKey || e.metaKey) board.zoomBy(Math.exp(-clamp(e.deltaY * unit, -120, 120) * (Math.abs(e.deltaY) < 40 ? 0.01 : 0.0025)), ...spot(e), true)
    else board.pan(-(e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * unit, e.shiftKey && !e.deltaX ? 0 : -e.deltaY * unit)
  })
  on(canvas, 'keydown', e => {
    const step = ({ ArrowLeft: [80, 0], ArrowRight: [-80, 0], ArrowUp: [0, 80], ArrowDown: [0, -80] } as Record<string, [number, number]>)[e.key]
    if (e.ctrlKey || e.metaKey || e.altKey) return
    if (step) board.pan(...step)
    else if (e.key === '+' || e.key === '=') board.zoomBy(1.3)
    else if (e.key === '-') board.zoomBy(1 / 1.3)
    else if (e.key === '0') board.fit()
    else if (e.key === 'Escape' && (board.active >= 0 || board.glow)) board.hooks.select(null)
    else return
    e.preventDefault()
  })
  const jump = (e: PointerEvent) => { if (!(e.buttons & 1)) return; const [mx, my] = spot(e, map), m = mapView(board), { k } = board.view; board.go({ k, x: board.w / 2 - ((mx - m.x) / m.k) * k, y: board.h / 2 - ((my - m.y) / m.k) * k }, true) }
  on(map, 'pointerdown', e => { map.setPointerCapture(e.pointerId); jump(e) })
  on(map, 'pointermove', jump)
}

export async function holdCard(board: Board, i: number) {
  // Its picture first, while the worker still draws it; then the tiles without it.
  const c = board.model.cards[i], s = clamp(board.view.k * board.dpr, 0.12, 2)
  board.held = i
  board.landing = null
  board.heldImage?.close()
  board.heldImage = null
  const picture = board.ask<{ image?: ImageBitmap }>({ type: 'piece', x: board.xs[i], y: board.ys[i], s, w: Math.max(1, Math.round(c.w * s)), h: Math.max(1, Math.round(c.h * s)) }).catch(() => ({ image: undefined }))
  board.changed()
  const { image } = await picture
  board.heldImage = image ?? null
  board.next()
}
