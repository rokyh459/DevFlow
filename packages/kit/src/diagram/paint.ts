import { HEAD, ROW, WIDTH, type Model, type Tie } from '@devflow/core/diagram/model'
import { clamp, type Ctx, PLAIN, TEXT, LINES, RADIUS } from './paintLook'
import { curve, trace, byStrength, fillHeads } from './paintLink'
import { endsOf } from '@devflow/core/diagram/ends'
import { toneOf, bars, drawCard } from './paintCard'

/** How the diagram looks, for any part of it at any size. Runs in the worker (paint.worker.ts), off the page's own thread. */
export interface Colors { page: string; card: string; head: string; border: string; line: string; text: string; muted: string; faint: string; accent: string; soft: string; key: string; dot: string; /** Colours a table's bar can have, by name. */ tones: Record<string, string>; sans: string; mono: string }
export interface Scene { model: Model; xs: Float64Array; ys: Float64Array; colors: Colors; hidden: Set<string>; /** The table picked, by index: it and its neighbours stand out. */ active: number; /** The one being dragged, left out. */ held: number; /** What stands out instead of `active` and its neighbours. */ glow?: Glow | null }
/** By index: the cards and ties that stand out, the rows that are marked, and the card it is about. */
export interface Glow { cards: Set<number>; ties: Set<number>; rows: [number, string][]; main: number }
/** Once for a scene: every piece of it is painted with the same. */
const ends = new WeakMap<Scene, ReturnType<typeof endsOf>>()
/** Under this there is no text at all, and the tables are drawn all at once. */
export const BLOCK = 0.1
/** How far along from `a` to `b` a size is, 0 to 1. Sizes go by ratio, as zooming does. */
const along = (v: number, a: number, b: number) => clamp(Math.log(v / a) / Math.log(b / a), 0, 1)
/** Over this the page has its dots. */
export const DOTS = 0.5

/**
 * Draws what is in `w`×`h` pixels from the diagram's point x, y, at `s` pixels to one of its own. `detail` is the size
 * that says how much of a table is drawn: a picture between two zooms shows what the tiles around it show.
 */
export function paint(ctx: Ctx, scene: Scene, x: number, y: number, s: number, w: number, h: number, detail = s) {
  const { model: { cards, ties, near: around }, xs, ys, colors: c, hidden, held, glow } = scene, active = glow ? glow.main : scene.active
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
  ctx.fillStyle = c.page
  ctx.fillRect(0, 0, w, h)
  ctx.setTransform(s, 0, 0, s, -x * s, -y * s)
  const x1 = x + w / s, y1 = y + h / s, step = 24, dot = 1 / s
  if (detail > DOTS) {
    ctx.fillStyle = c.dot
    ctx.globalAlpha = along(detail, 0.4, 1)
    ctx.beginPath()
    for (let i = Math.floor(x / step) * step; i < x1; i += step) for (let j = Math.floor(y / step) * step; j < y1; j += step) ctx.rect(i, j, dot, dot)
    ctx.fill()
    ctx.globalAlpha = 1
  }
  const gone = cards.map((card, i) => i === held || hidden.has(card.id))
  const near = glow ? glow.cards : new Set(active >= 0 ? [active, ...around[active]] : [])
  const lit = glow && new Set([...glow.ties].map(i => ties[i])), mine = (t: Tie) => (lit ? lit.has(t) : t.from === active || t.to === active)

  // Lines go under the tables: the quiet ones as one path (one for each strength), then the picked table's.
  const plain = detail < PLAIN, thin = Math.max(1.25, 1 / s), own: Tie[] = []
  let off = ends.get(scene), heads: number[] = []
  if (!off) ends.set(scene, off = endsOf(cards, ties, xs, ys, hidden))
  const lines = (list: Iterable<Tie>, quiet: boolean) => {
    for (const tie of list) {
      if (gone[tie.from] || gone[tie.to]) continue
      if (quiet && mine(tie)) { own.push(tie); continue }
      const g = curve(cards, xs, ys, tie, off.get(tie))
      if (Math.max(g[0], g[2], g[4], g[6]) < x || Math.min(g[0], g[2], g[4], g[6]) > x1 || Math.max(g[1], g[7]) + 8 < y || Math.min(g[1], g[7]) - 8 > y1) continue
      trace(ctx, g, tie.many, plain, tie.manyFrom, tie.arrow === undefined ? undefined : heads)
    }
  }
  ctx.strokeStyle = c.line
  // Hundreds of lines seen from afar would be a grey field with the tables lost in it.
  ctx.globalAlpha = (active >= 0 ? 0.35 : 1) * (1 - along(detail, 0.8, 0.1) * (1 - clamp(120 / ties.length, 0.22, 1)))
  for (const [strong, list] of byStrength(ties)) {
    ctx.beginPath()
    lines(list, true)
    ctx.lineWidth = thin * strong
    ctx.stroke()
  }
  fillHeads(ctx, heads, c.line)
  heads = []
  ctx.globalAlpha = 1
  if (own.length) {
    ctx.beginPath()
    lines(own, false)
    ctx.lineWidth = thin * 1.6
    ctx.strokeStyle = c.accent
    ctx.stroke()
    fillHeads(ctx, heads, c.accent)
  }

  const seen: number[] = []
  for (let i = 0; i < cards.length; i++) if (!gone[i] && xs[i] <= x1 && ys[i] <= y1 && xs[i] + cards[i].w >= x && ys[i] + cards[i].h >= y) seen.push(i)
  if (detail < BLOCK) {
    // Too small for words: each table in miniature, all of them in a few strokes.
    for (const dim of active < 0 ? [false] : [true, false]) {
      const some = seen.filter(i => active < 0 || near.has(i) !== dim)
      const fill = (color: string, alpha: number, add: (i: number) => void) => { ctx.beginPath(); some.forEach(add); ctx.fillStyle = color; ctx.globalAlpha = dim ? alpha * 0.4 : alpha; ctx.fill() }
      if (dim) fill(c.page, 2.5, i => ctx.rect(xs[i], ys[i], cards[i].w, cards[i].h))
      fill(c.card, 1, i => ctx.rect(xs[i], ys[i], cards[i].w, cards[i].h))
      fill(c.head, 1, i => ctx.rect(xs[i], ys[i], cards[i].w, Math.min(cards[i].h, HEAD)))
      for (const i of some) { const tone = toneOf(cards[i], c); if (tone) { ctx.fillStyle = tone; ctx.globalAlpha = dim ? 0.1 : 0.3; ctx.fillRect(xs[i], ys[i], cards[i].w, Math.min(cards[i].h, HEAD)) } }
      fill(c.text, 0.55, i => ctx.rect(xs[i] + 14, ys[i] + 12, Math.min(cards[i].w - 28, cards[i].title.length * 16), 16))
      bars(ctx, some, cards, xs, ys, c, s, dim ? 0.4 : 1)
      ctx.beginPath()
      for (const i of some) ctx.rect(xs[i], ys[i], cards[i].w, cards[i].h)
      ctx.globalAlpha = dim ? 0.4 : 1
      ctx.lineWidth = 1 / s
      ctx.strokeStyle = active >= 0 && !dim ? c.accent : c.line
      ctx.stroke()
    }
    ctx.globalAlpha = 1
    return
  }
  const words = 1 - along(detail, TEXT, LINES)
  for (const i of seen) {
    const dim = active >= 0 && !near.has(i)
    ctx.globalAlpha = 1
    ctx.translate(xs[i], ys[i])
    // On the page's colour first: a faded table still hides the lines under it.
    if (dim) { ctx.fillStyle = c.page; ctx.beginPath(); ctx.roundRect(0, 0, cards[i].w, cards[i].h, RADIUS); ctx.fill(); ctx.globalAlpha = 0.35 }
    drawCard(ctx, cards[i], words, detail, c, s, dim ? 0.35 : 1)
    ctx.translate(-xs[i], -ys[i])
  }
  ctx.globalAlpha = 1
  // Lines over the tables' own: together they are as strong as the text was.
  if (words < 1) for (const dim of active < 0 ? [false] : [true, false]) bars(ctx, seen.filter(i => active < 0 || near.has(i) !== dim), cards, xs, ys, c, s, (dim ? 0.35 : 1) * (1 - words))
  if (active < 0) return
  // The rows it is tied by, each once.
  ctx.fillStyle = c.soft
  const done = new Set<string>()
  for (const [i, name] of glow ? glow.rows : own.flatMap(t => [[t.from, t.target], [t.to, t.column]] as [number, string][])) {
    const n = cards[i].shown.findIndex(f => f.name === name)
    if (n < 0 || done.has(`${i}.${n}`)) continue
    done.add(`${i}.${n}`)
    ctx.fillRect(xs[i] + 1, ys[i] + HEAD + n * ROW + 1, WIDTH - 2, ROW)
  }
  ctx.strokeStyle = c.accent
  for (const i of seen) if (near.has(i)) {
    ctx.globalAlpha = i === active ? 1 : 0.45
    ctx.lineWidth = Math.max(i === active ? 2 : 1.25, (i === active ? 2 : 1) / s)
    ctx.beginPath()
    ctx.roundRect(xs[i], ys[i], cards[i].w, cards[i].h, RADIUS)
    ctx.stroke()
  }
  ctx.globalAlpha = 1
}
