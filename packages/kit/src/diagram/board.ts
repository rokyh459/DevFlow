import { readColors } from './boardColors'
import { drawFrame, sharpen } from './boardFrame'
import { listenTo } from './boardHands'
import { drawMap } from './boardMap'
import { type View, type Hooks, type Row, type Tile, MIN, MAX, clamp } from './boardTypes'
import { toFit, showsAll } from './boardView'
import type { Colors, Glow, Scene } from './paint'
import type { Ask } from './paint.worker'
import { HEAD, ROW, type Model, type Places } from '@devflow/core/diagram/model'

/** What the worker answers: what was asked for, or why not. */
interface Answer { id: number; error?: string; image?: ImageBitmap; places?: Places }

/**
 * The diagram on one canvas, the way a map works, so it keeps 60 frames a second however big the schema is. Nothing is
 * painted on the page's thread: a worker paints square tiles of the diagram, each frame only puts the ones in view in
 * place, and once it is still the worker paints exactly what is on screen, sharp.
 *
 * Nothing may flicker: what is on screen stays until all of what replaces it is there. The tiles of another zoom, which
 * may show more or less of each table, come in together and fade in; a change is seen when its sharp picture is painted.
 */
export class Board {
  view: View = { x: 0, y: 0, k: 1 }
  ctx: CanvasRenderingContext2D
  private worker = new Worker(new URL('./paint.worker.ts', import.meta.url), { type: 'module' })
  model: Model = { cards: [], ties: [], index: new Map(), near: [] }
  xs = new Float64Array(0)
  ys = new Float64Array(0)
  hidden = new Set<string>()
  active = -1
  hover = -1
  glow: Glow | null = null
  /** The table the writer is at, in the text beside the canvas: outlined while the pointer is on none. */
  pointed: string | null = null
  /** The table being dragged. It is drawn over the tiles, which are painted without it. */
  held = -1
  heldImage: ImageBitmap | null = null
  /** The one just let go of, until the tiles have it. */
  landing: { card: number; version: number } | null = null
  colors!: Colors
  w = 0
  h = 0
  dpr = 1
  private raf = 0
  private resting = 0
  /** Goes up when what the tiles show changes. An older tile is still shown until its new one is there. */
  version = 0
  /** The version the worker has. */
  private told = 0
  tiles = new Map<string, Tile>()
  asked = new Set<string>()
  whole: { image: ImageBitmap; s: number; x: number; y: number } | null = null
  still: { image: ImageBitmap; view: View; version: number } | null = null
  /** The picture last asked for, so the same isn't painted twice. */
  stillAsked = ''
  /** Tiles from before this version show another diagram. */
  since = 0
  /** Another diagram was given: the last picture stays on the canvas until this one's is painted. */
  waiting = false
  /** The zoom whose tiles are shown, and the one they fade in over. */
  shown: number | null = null
  fading: { from: number; start: number } | null = null
  private calls = new Map<number, (answer: Answer) => void>()
  private count = 0
  flight: { from: View; to: View; start: number; ms: number } | null = null
  box = { x: 0, y: 0, w: 1, h: 1 }
  mapImage: HTMLCanvasElement | null = null
  off: (() => void)[] = []
  /** The row under the pointer, whether the pointer is on one of its two ends, and the line being pulled from it. */
  row: Row | null = null
  onEnd = false
  pull: (Row & { x: number; y: number }) | null = null
  /** A change that came while something was dragged. */
  private late: { model: Model; places: Places } | null = null
  private over = false

  constructor(readonly canvas: HTMLCanvasElement, readonly map: HTMLCanvasElement, readonly hooks: Hooks) {
    this.ctx = canvas.getContext('2d', { alpha: false })!
    this.worker.onmessage = ({ data }) => { const done = this.calls.get(data.id); this.calls.delete(data.id); if (this.over) data.image?.close(); else done?.(data) }
    this.theme()
    const size = new ResizeObserver(() => this.resize())
    size.observe(canvas)
    // The theme is an attribute on <html>.
    const theme = new MutationObserver(() => this.theme())
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-palette', 'class', 'style'] })
    this.off.push(() => size.disconnect(), () => theme.disconnect())
    listenTo(this)
    this.resize()
  }
  destroy() {
    this.over = true
    cancelAnimationFrame(this.raf)
    clearTimeout(this.resting)
    this.off.forEach(f => f())
    this.worker.terminate()
    for (const t of this.tiles.values()) t.image.close()
    this.whole?.image.close()
    this.still?.image.close()
    this.heldImage?.close()
  }
  ask<T>(ask: Record<string, unknown> & { type: Ask['type'] }) {
    return new Promise<T>((done, fail) => { const id = ++this.count; this.calls.set(id, a => (a.error ? fail(new Error(a.error)) : done(a as T))); this.worker.postMessage({ ...ask, id }) })
  }
  arrange(model: Model) { return this.ask<{ places: Places }>({ type: 'arrange', model }).then(a => a.places) }

  /* ── What it shows ── */

  show(model: Model, places: Places) {
    const active = this.model.cards[this.active]?.id
    this.model = model
    this.xs = Float64Array.from(model.cards, c => places[c.id]?.[0] ?? 0)
    this.ys = Float64Array.from(model.cards, c => places[c.id]?.[1] ?? 0)
    this.active = active === undefined ? -1 : model.index.get(active) ?? -1
    this.hover = this.held = -1
    this.landing = null
    this.waiting = true
    this.shown = this.fading = null
    for (const t of this.tiles.values()) t.image.close()
    this.tiles.clear()
    this.whole?.image.close()
    this.whole = null
    this.since = this.version + 1
    this.bounds()
    this.changed()
  }
  /** The same diagram, changed: the view and everything in it stay where they are. */
  update(model: Model, places: Places) {
    if (this.held >= 0 || this.pull) { this.late = { model, places }; return }
    const old = this.model, again = (i: number) => (old.cards[i] ? model.index.get(old.cards[i].id) ?? -1 : -1)
    if (model === old && model.cards.every((c, i) => places[c.id]?.[0] === Math.round(this.xs[i]) && places[c.id]?.[1] === Math.round(this.ys[i]))) return
    this.active = again(this.active)
    this.hover = again(this.hover)
    this.row = this.landing = null
    this.model = model
    this.xs = Float64Array.from(model.cards, c => places[c.id]?.[0] ?? 0)
    this.ys = Float64Array.from(model.cards, c => places[c.id]?.[1] ?? 0)
    this.bounds()
    this.changed()
  }
  point(id: string | null) { if (id !== this.pointed) { this.pointed = id; this.next() } }
  /** The point of the diagram in the middle of the view. */
  middle(): [number, number] { return [(this.w / 2 - this.view.x) / this.view.k, (this.h / 2 - this.view.y) / this.view.k] }
  hide(ids: Set<string>) { this.hidden = ids; this.bounds(); this.changed() }
  activate(id: string | null) { const i = id === null ? -1 : this.model.index.get(id) ?? -1; if (i !== this.active) { this.active = i; this.changed() } }
  /** Marks these instead of the picked card and its neighbours. */
  mark(glow: Glow | null) { if (glow !== this.glow) { this.glow = glow; this.changed() } }
  places(): Places { return Object.fromEntries(this.model.cards.map((c, i) => [c.id, [Math.round(this.xs[i]), Math.round(this.ys[i])]])) }

  /** What is drawn is no longer right. The worker hears of it once, however much changes together. */
  changed() {
    if (this.version++ === this.told) queueMicrotask(() => { if (!this.over) this.tell() })
  }
  private tell() {
    this.told = this.version
    this.worker.postMessage({ type: 'scene', scene: { model: this.model, xs: this.xs, ys: this.ys, colors: this.colors, hidden: this.hidden, active: this.active, held: this.held, glow: this.glow } satisfies Scene })
    if (!this.model.cards.length) {
      // Nothing to paint, and nothing of what was there may stay.
      this.waiting = false
      this.still?.image.close()
      this.whole?.image.close()
      this.still = this.whole = null
      this.since = this.version
      this.stillAsked = ''
      this.hooks.ready()
    }
    // Another diagram is not flown to. What is on screen is painted first, then the small picture of all of it.
    if (this.waiting && this.flight) { this.view = this.flight.to; this.flight = null }
    void sharpen(this)
    const { box: b, version } = this, s = Math.min(1, 1600 / Math.max(b.w, b.h))
    if (this.model.cards.length) void this.ask<{ image?: ImageBitmap }>({ type: 'piece', x: b.x - 20 / s, y: b.y - 20 / s, s, w: Math.ceil(b.w * s) + 40, h: Math.ceil(b.h * s) + 40 }).then(({ image }) => {
      if (!image) return
      if (version !== this.version) return image.close()
      this.whole?.image.close()
      this.whole = { image, s, x: b.x - 20 / s, y: b.y - 20 / s }
      this.next()
    }, () => {})
    this.stir()
  }

  bounds() {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    this.model.cards.forEach((c, i) => {
      if (this.hidden.has(c.id)) return
      x0 = Math.min(x0, this.xs[i]); y0 = Math.min(y0, this.ys[i]); x1 = Math.max(x1, this.xs[i] + c.w); y1 = Math.max(y1, this.ys[i] + c.h)
    })
    this.box = x0 === Infinity ? { x: 0, y: 0, w: 1, h: 1 } : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
    this.mapImage = null
  }

  /* ── Moving about ── */

  fit(still = false) { this.go(toFit(this, this.box, 1.1), still); this.fitted = true }
  /** How much of the right side something lies over: what is shown goes in the rest. */
  covered = 0
  cover(px: number) { if (px === this.covered) return; this.covered = px; if (this.fitted) this.fit() }
  /** Everything is shown because that was asked for, and nobody moved the view since. */
  fitted = false
  /** A table in the middle, or one of its rows, large enough to read, with the ones it is tied to around it. */
  focus(id: string, row?: string) {
    const i = this.model.index.get(id)
    if (i === undefined) return
    const c = this.model.cards[i], k = clamp(Math.max(this.view.k, 0.75), 0.75, 1.25)
    // The details open over the right side.
    const aside = this.covered ? this.covered / 2 : this.w > 640 ? 140 : 0
    const n = row === undefined ? -1 : c.shown.findIndex(f => f.name === row), tall = c.h * k > this.h - 128
    const y = n >= 0 && tall ? this.h / 2 - (HEAD + n * ROW) * k : Math.max(64, this.h / 2 - (c.h / 2) * k)
    this.go({ k, x: this.w / 2 - aside - (this.xs[i] + c.w / 2) * k, y: y - this.ys[i] * k })
  }
  zoomBy(by: number, x = this.w / 2, y = this.h / 2, still = false) {
    const from = this.flight?.to ?? this.view, k = clamp(from.k * by, MIN, MAX), r = k / from.k
    this.go({ k, x: x - (x - from.x) * r, y: y - (y - from.y) * r }, still)
  }
  pan(dx: number, dy: number) { this.go({ ...this.view, x: this.view.x + dx, y: this.view.y + dy }, true) }
  go(to: View, still = false) {
    this.fitted = false
    if (still || matchMedia('(prefers-reduced-motion: reduce)').matches) { this.flight = null; this.view = to } else this.flight = { from: { ...this.view }, to, start: performance.now(), ms: 280 }
    this.stir()
    this.hooks.zoom(to.k)
  }

  /* ── Frames ── */

  /** Something moved or changed: draw, and once it has been still for a moment have it painted sharp. */
  stir() {
    clearTimeout(this.resting)
    this.resting = window.setTimeout(() => { void sharpen(this) }, 120)
    this.next()
  }
  next() { if (!this.raf && !this.over) this.raf = requestAnimationFrame(now => { this.raf = 0; this.frame(now) }) }

  private frame(now: number) {
    if (this.flight) {
      const { from, to, start, ms } = this.flight, t = clamp((now - start) / ms, 0, 1), e = 1 - (1 - t) ** 3
      // Zoom goes by ratio, and the point that stays put between the two views stays put on the way.
      const k = from.k * (to.k / from.k) ** e, p = Math.abs(to.k - from.k) < 1e-6 ? e : (k - from.k) / (to.k - from.k)
      this.view = { k, x: from.x + (to.x - from.x) * p, y: from.y + (to.y - from.y) * p }
      if (t >= 1) { this.view = to; this.flight = null }
      this.stir()
    }
    if (this.w && this.h) { drawFrame(this); drawMap(this) }
  }

  /* ── The small map ── */

  /* ── Hands ── */

  catchUp() { const { late } = this; this.late = null; if (late) this.update(late.model, late.places) }

  private resize() {
    const { canvas } = this, w = canvas.clientWidth, h = canvas.clientHeight, dpr = Math.min(3, window.devicePixelRatio || 1)
    if (!w || !h || (w === this.w && h === this.h && dpr === this.dpr)) return
    const all = this.w > 0 && this.model.cards.length > 0 && (this.fitted || showsAll(this, this.flight?.to ?? this.view))
    // What was in the middle stays there.
    if (this.w) this.view = { ...this.view, x: this.view.x + (w - this.w) / 2, y: this.view.y + (h - this.h) / 2 }
    this.w = w
    this.h = h
    this.dpr = dpr
    // All that was in view stays in view.
    if (all && (this.fitted || !showsAll(this, this.view))) this.fit(true)
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
    // Setting its size emptied the canvas.
    this.ctx.fillStyle = this.colors.page
    this.ctx.fillRect(0, 0, canvas.width, canvas.height)
    drawFrame(this)
    this.stir()
    if (this.waiting) void sharpen(this)
  }

  private theme() {
    const colors = readColors(this.canvas)
    if (JSON.stringify(colors) === JSON.stringify(this.colors)) return
    this.colors = colors
    this.mapImage = null
    this.changed()
  }

  /** All of it as a picture, as large as a canvas may be without the browser refusing. */
  png() {
    const b = this.box, pad = 40, w = b.w + pad * 2, h = b.h + pad * 2, s = Math.min(2, 16_000 / w, 16_000 / h, Math.sqrt(120_000_000 / (w * h)))
    return this.ask<{ blob: Blob }>({ type: 'png', x: b.x - pad, y: b.y - pad, s, w: Math.round(w * s), h: Math.round(h * s) }).then(a => a.blob)
  }
}
