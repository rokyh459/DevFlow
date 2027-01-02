import { HEAD, ROW, type Card, type Tie } from './model'

/** The middle of a row, or of a card's head. */
export const rowAt = (card: Card, name: string) => { const n = card.shown.findIndex(f => f.name === name); return n < 0 ? Math.min(HEAD, card.h) / 2 : HEAD + n * ROW + ROW / 2 + 1 }

/** The side each end is on, 1 for the right: those that face each other, and the right ones of cards above one another. */
export function sidesOf(a: Card, ax: number, b: Card, bx: number): [number, number] {
  return ax + a.w < bx ? [1, -1] : bx + b.w < ax ? [-1, 1] : [1, 1]
}

/** How far apart arrowheads are: a little more than one is high. */
const STEP = 9
interface End { tie: Tie; at: 0 | 1; other: number }

/**
 * How far from the middle of its row each arrow starts and ends, so that the heads don't lie on one another: those that
 * arrive have places of their own, in the order of where they come from, and those that leave start together under them.
 * With more lines than places, neighbours share a place and so a head.
 */
export function endsOf(cards: Card[], ties: Tie[], xs: ArrayLike<number>, ys: ArrayLike<number>, hidden: ReadonlySet<string>): Map<Tie, [number, number]> {
  const out = new Map<Tie, [number, number]>(), spots = new Map<string, { room: number; arrive: End[]; leave: End[] }>()
  for (const tie of ties) {
    const a = cards[tie.from], b = cards[tie.to]
    if (tie.arrow === undefined || hidden.has(a.id) || hidden.has(b.id)) continue
    out.set(tie, [0, 0])
    const sides = sidesOf(a, xs[tie.from], b, xs[tie.to]), y = [ys[tie.from] + rowAt(a, tie.target), ys[tie.to] + rowAt(b, tie.column)]
    for (const at of [0, 1] as const) {
      const i = at ? tie.to : tie.from, name = at ? tie.column : tie.target, key = `${i} ${sides[at]} ${y[at]}`
      let spot = spots.get(key)
      if (!spot) spots.set(key, spot = { room: name ? ROW : HEAD, arrive: [], leave: [] })
      spot[at ? 'leave' : 'arrive'].push({ tie, at, other: y[1 - at] })
    }
  }
  for (const { room, arrive, leave } of spots.values()) {
    const most = Math.floor((room - 4) / STEP), heads = Math.min(arrive.length, most - (leave.length ? 1 : 0)), places = heads + (leave.length ? 1 : 0)
    const place = (n: number) => (n - (places - 1) / 2) * STEP
    arrive.sort((p, q) => p.other - q.other).forEach((e, n) => { out.get(e.tie)![e.at] = place(Math.floor((n * heads) / arrive.length)) })
    for (const e of leave) out.get(e.tie)![e.at] = place(places - 1)
  }
  return out
}
