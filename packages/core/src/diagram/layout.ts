/*
 * Where each table goes. Up to MANY tables that point at each other are arranged by ELK, with the options Liam ERD uses
 * (Apache-2.0, see model.ts). ELK takes seconds from a few hundred on, and its sheet gets far wider than a screen, so
 * bigger schemas get `spread`: columns filled outward from the best connected table, each one beside what it is tied to.
 * From SPLIT tables on, the ones that belong together (by their ties and names) make an area of their own, around the tables
 * that nearly everything points at. It does thousands of tables in well under a second.
 */
import { WIDTH, type Model, type Places } from './model'

export const MANY = 120
/** From here on tables are put in areas, of at most AREA tables. */
const SPLIT = 40, AREA = 24, APART = 200
const GAP_X = 120, GAP_Y = 36, COLUMN = WIDTH + GAP_X, ASPECT = 1.6

export async function arrange(model: Model): Promise<Places> {
  const tied = tiedIn(model)
  let places = spread(model, tied)
  if (tied.length && tied.length <= MANY) {
    const layers = await elk(model, tied).catch(() => null)
    // Layers read best, unless they make a strip so long that nothing in it can be read when all of it is on screen.
    if (layers && fits(model, tied, layers) * 1.35 > fits(model, tied, places)) places = layers
  }
  return withLoose(model, tied, places)
}
/** At once, without ELK: for a picture that is drawn right away. */
export const quick = (model: Model): Places => { const tied = tiedIn(model); return withLoose(model, tied, spread(model, tied)) }
const tiedIn = (model: Model) => model.near.flatMap((n, i) => (n.length ? [i] : []))

function withLoose(model: Model, tied: number[], places: Places): Places {
  const loose = model.near.flatMap((n, i) => (n.length ? [] : [i]))
  // Tables that point at nothing go under the rest, as a block of their own.
  const bottom = tied.length ? Math.max(...tied.map(i => places[model.cards[i].id][1] + model.cards[i].h)) + GAP_Y * 3 : 0
  const right = tied.length ? Math.max(...tied.map(i => places[model.cards[i].id][0])) + WIDTH : 0
  const tall = loose.reduce((n, i) => n + model.cards[i].h + GAP_Y, 0)
  const columns = Math.max(1, Math.min(loose.length, Math.max(Math.round(right / (WIDTH + GAP_Y)), Math.ceil(Math.sqrt((tall * ASPECT) / (WIDTH + GAP_Y))))))
  const heights = Array<number>(columns).fill(bottom)
  for (const i of [...loose].sort((a, b) => model.cards[b].h - model.cards[a].h)) {
    const c = heights.indexOf(Math.min(...heights))
    places[model.cards[i].id] = [c * (WIDTH + GAP_Y), heights[c]]
    heights[c] += model.cards[i].h + GAP_Y
  }
  return places
}

/** How large it can be seen whole on a screen: more is better. */
function fits(model: Model, tied: number[], places: Places) {
  const at = tied.map(i => places[model.cards[i].id]), w = Math.max(...at.map(p => p[0])) + WIDTH - Math.min(...at.map(p => p[0]))
  const h = Math.max(...tied.map((i, n) => at[n][1] + model.cards[i].h)) - Math.min(...at.map(p => p[1]))
  return Math.min(ASPECT / w, 1 / h)
}

async function elk(model: Model, tied: number[]): Promise<Places> {
  const [{ default: ELK }, { default: url }] = await Promise.all([import('elkjs/lib/elk-api'), import('elkjs/lib/elk-worker.min.js?url')])
  const worker = new Worker(url), engine = new ELK({ workerFactory: () => worker })
  try {
    const out = await engine.layout({
      id: 'root',
      layoutOptions: {
        'elk.algorithm': 'layered', 'elk.layered.spacing.baseValue': '40', 'elk.spacing.componentComponent': '80', 'elk.layered.spacing.edgeNodeBetweenLayers': '120',
        'elk.layered.considerModelOrder.strategy': 'PREFER_EDGES', 'elk.layered.crossingMinimization.forceNodeModelOrder': 'true', 'elk.layered.mergeEdges': 'true',
        'elk.layered.nodePlacement.strategy': 'INTERACTIVE', 'elk.layered.layering.strategy': 'INTERACTIVE',
      },
      children: tied.map(i => ({ id: model.cards[i].id, width: model.cards[i].w, height: model.cards[i].h })),
      edges: model.ties.filter(t => t.from !== t.to).map(t => ({ id: t.id, sources: [model.cards[t.from].id], targets: [model.cards[t.to].id] })),
    })
    return Object.fromEntries((out.children ?? []).map(c => [c.id, [c.x ?? 0, c.y ?? 0] as [number, number]]))
  } finally { worker.terminate() }
}

/** Every group of tied tables on its own, then the groups side by side in rows. */
export function spread(model: Model, tied: number[]): Places {
  if (tied.length > SPLIT) return areas(model, tied)
  const seen = new Set<number>(), groups: { at: Map<number, [number, number]>; w: number; h: number }[] = []
  const degree = (i: number) => model.near[i].length
  for (const root of [...tied].sort((a, b) => degree(b) - degree(a))) {
    if (seen.has(root)) continue
    seen.add(root)
    const order = [root]
    for (let n = 0; n < order.length; n++) for (const j of [...new Set(model.near[order[n]])].sort((a, b) => degree(b) - degree(a))) if (!seen.has(j)) { seen.add(j); order.push(j) }
    groups.push(group(model, order))
  }
  const width = Math.max(...groups.map(g => g.w), Math.sqrt(groups.reduce((n, g) => n + (g.w + GAP_X) * (g.h + GAP_X), 0) * ASPECT))
  const places: Places = {}
  let x = 0, y = 0, row = 0
  for (const g of groups.sort((a, b) => b.h - a.h)) {
    if (x && x + g.w > width) { x = 0; y += row + GAP_X; row = 0 }
    for (const [i, [gx, gy]] of g.at) places[model.cards[i].id] = [x + gx, y + gy]
    x += g.w + GAP_X
    row = Math.max(row, g.h)
  }
  return places
}

/** Tables that belong together, each area on its own, packed around the hubs with the areas it is tied to nearby. */
function areas(model: Model, tied: number[]): Places {
  const near = new Map(tied.map(i => [i, new Set(model.near[i])]))
  // A table that a large part of the others points at (users) says nothing about what belongs together.
  const hubs = tied.filter(i => near.get(i)!.size > Math.max(20, tied.length * 0.15)), isHub = new Set(hubs), rest = tied.filter(i => !isHub.has(i))
  const of = new Map<number, number>(), sets = new Map<number, number[]>()
  // Those called alike start together: invoice, invoice_line, invoice_payment.
  const called = new Map<string, number[]>()
  for (const i of rest) { const word = model.cards[i].name.toLowerCase().split(/[_\s-]/)[0].replace(/s$/, ''); called.set(word, [...(called.get(word) ?? []), i]) }
  let count = 0
  const make = (list: number[]) => { sets.set(count, list); for (const i of list) of.set(i, count); count++ }
  for (const list of called.values()) if (list.length <= AREA) make(list); else list.forEach(i => make([i]))
  // Small ones join the area they are tied to most, the smallest first.
  const strongest = (id: number) => {
    const ties = new Map<number, number>(), size = sets.get(id)!.length
    for (const i of sets.get(id)!) for (const j of near.get(i)!) { const o = of.get(j); if (o !== undefined && o !== id && sets.get(o)!.length + size <= AREA) ties.set(o, (ties.get(o) ?? 0) + 1) }
    let best = -1, most = 0
    for (const [o, n] of ties) { const s = n / Math.sqrt(sets.get(o)!.length); if (s > most) { most = s; best = o } }
    return best
  }
  for (let size = 1; size < 6; size++) for (const id of [...sets.keys()]) {
    if (sets.get(id)?.length !== size) continue
    const to = strongest(id)
    if (to < 0) continue
    for (const i of sets.get(id)!) of.set(i, to)
    sets.get(to)!.push(...sets.get(id)!)
    sets.delete(id)
  }
  // What is left over, tied to a hub alone, goes together.
  const few = [...sets].filter(([, l]) => l.length < 4)
  let pile: number[] = []
  for (const [id, list] of few) { sets.delete(id); if (pile.length + list.length > AREA) { make(pile); pile = [] } pile.push(...list) }
  if (pile.length) make(pile)

  const lay = (list: number[]) => {
    const inside = new Set(list), own = (i: number) => [...near.get(i)!].filter(j => inside.has(j)), order: number[] = [], seen = new Set<number>()
    for (const root of [...list].sort((a, b) => own(b).length - own(a).length)) {
      if (seen.has(root)) continue
      seen.add(root)
      const queue = [root]
      for (let n = 0; n < queue.length; n++) for (const j of own(queue[n]).sort((a, b) => own(b).length - own(a).length)) if (!seen.has(j)) { seen.add(j); queue.push(j) }
      order.push(...queue)
    }
    return { list, ...group(model, order, inside) }
  }
  const all = [...sets.values()].map(lay).sort((a, b) => b.w * b.h - a.w * a.h), placed: (ReturnType<typeof lay> & { x: number; y: number; ways: { x: number; y: number; w: number; h: number }[] })[] = [], where = new Map<number, (typeof placed)[number]>()
  for (const g of [...(hubs.length ? [lay(hubs)] : []), ...all]) {
    let tx = 0, ty = 0, ties = 0
    for (const i of g.list) for (const j of near.get(i)!) { const o = isHub.has(j) ? undefined : where.get(j); if (o) { tx += o.x + o.w / 2; ty += o.y + o.h / 2; ties++ } }
    let best = { x: -g.w / 2, y: -g.h / 2 }, cost = placed.length ? Infinity : 0
    // What was in the way at a side of an area is mostly in the way there again.
    let ways: { x: number; y: number; w: number; h: number }[] = [], side = 0
    const clear = (p: { x: number; y: number; w: number; h: number }, x: number, y: number) => x >= p.x + p.w + APART || x + g.w + APART <= p.x || y >= p.y + p.h + APART || y + g.h + APART <= p.y
    const attempt = (x: number, y: number) => {
      const n = side++, way = ways[n]
      const cx = x + g.w / 2, cy = y + g.h / 2, spent = Math.max((Math.abs(cx) + g.w / 2) / ASPECT, Math.abs(cy) + g.h / 2) + 0.2 * Math.hypot(cx / ASPECT, cy) + (ties ? 0.35 * Math.hypot(cx - tx / ties, cy - ty / ties) : 0)
      if (spent >= cost || (way && !clear(way, x, y))) return
      for (const p of placed) if (!clear(p, x, y)) { ways[n] = p; return }
      cost = spent
      best = { x, y }
    }
    for (const p of placed) {
      ways = p.ways; side = 0
      for (const x of [p.x - g.w - APART, p.x + p.w + APART]) for (const y of [p.y, p.y + p.h - g.h, p.y + (p.h - g.h) / 2, p.y - g.h - APART, p.y + p.h + APART]) attempt(x, y)
      for (const y of [p.y - g.h - APART, p.y + p.h + APART]) for (const x of [p.x, p.x + p.w - g.w, p.x + (p.w - g.w) / 2]) attempt(x, y)
    }
    const at = { ...g, ...best, ways: [] }
    placed.push(at)
    for (const i of g.list) where.set(i, at)
  }
  const left = Math.min(...placed.map(p => p.x)), top = Math.min(...placed.map(p => p.y)), places: Places = {}
  for (const p of placed) for (const [i, [x, y]] of p.at) places[model.cards[i].id] = [Math.round(p.x - left + x), Math.round(p.y - top + y)]
  return places
}

/** One group: each table in the free spot nearest the middle of the ones it is tied to that already have a place. */
function group(model: Model, order: number[], inside?: Set<number>) {
  const columns = new Map<number, [number, number][]>() // column → what is taken, top to bottom
  const at = new Map<number, [number, number]>()
  let low = 0, high = 0
  for (const i of order) {
    const h = model.cards[i].h, tied = [...new Set(model.near[i])].filter(j => !inside || inside.has(j)).map(j => at.get(j)).filter(Boolean) as [number, number][]
    const tx = tied.length ? tied.reduce((n, p) => n + p[0], 0) / tied.length : 0, ty = tied.length ? tied.reduce((n, p) => n + p[1], 0) / tied.length : 0
    let best: [number, number] = [0, 0], cost = Infinity
    for (let c = low - 1; c <= high + 1; c++) {
      const cx = c * COLUMN
      // A tie to a table in the same column has to loop around it, so the next column is better.
      const aside = Math.abs(cx - tx) + (tied.some(p => p[0] === cx) ? COLUMN * 0.8 : 0)
      if (aside >= cost) continue
      const y = nearest(columns.get(c) ?? [], ty - h / 2, h)
      // Pulled to the middle, so the group stays about as wide as a screen is.
      const spent = aside + Math.abs(y + h / 2 - ty) + 0.7 * Math.max(Math.abs(cx) / ASPECT, Math.abs(y + h / 2))
      if (spent < cost) { cost = spent; best = [c, y] }
    }
    const [c, y] = best, taken = columns.get(c) ?? []
    const n = taken.findIndex(s => s[0] > y)
    taken.splice(n < 0 ? taken.length : n, 0, [y, y + h])
    columns.set(c, taken)
    at.set(i, [c * COLUMN, y + h / 2])
    low = Math.min(low, c)
    high = Math.max(high, c)
  }
  let top = Infinity, bottom = -Infinity
  for (const [i, [, m]] of at) { const h = model.cards[i].h; top = Math.min(top, m - h / 2); bottom = Math.max(bottom, m + h / 2) }
  let left = Infinity, right = -Infinity
  for (const [x] of at.values()) { left = Math.min(left, x); right = Math.max(right, x + WIDTH) }
  for (const [i, [x, m]] of at) at.set(i, [x - left, m - model.cards[i].h / 2 - top])
  return { at, w: right - left, h: bottom - top }
}

/** The free top edge nearest `want` in a column, for something `h` tall. */
function nearest(taken: [number, number][], want: number, h: number) {
  let best = NaN, off = Infinity
  for (let g = 0; g <= taken.length; g++) {
    const from = g ? taken[g - 1][1] + GAP_Y : -Infinity, to = g < taken.length ? taken[g][0] - GAP_Y - h : Infinity
    if (from > to) continue
    const y = Math.min(to, Math.max(from, want)), d = Math.abs(y - want)
    if (d < off) { off = d; best = y }
  }
  return best
}
