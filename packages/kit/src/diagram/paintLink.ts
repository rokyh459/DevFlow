import { rowAt, sidesOf } from '@devflow/core/diagram/ends'
import type { Card, Tie } from '@devflow/core/diagram/model'
import { clamp, type Ctx } from './paintLook'

/* ── Lines ── */

/** Where a tie runs: start, two bends, end (x, y each), then which way it leaves each end. `off`: how far its ends are from the middle of their rows. */
export function curve(cards: Card[], xs: ArrayLike<number>, ys: ArrayLike<number>, { from, to, target, column }: Tie, off: readonly [number, number] = [0, 0]): number[] {
  const a = cards[from], b = cards[to], ax = xs[from], bx = xs[to]
  const ay = ys[from] + rowAt(a, target) + off[0], by = ys[to] + rowAt(b, column) + off[1]
  const [s1, s2] = sidesOf(a, ax, b, bx)
  const x1 = s1 > 0 ? ax + a.w : ax, x2 = s2 > 0 ? bx + b.w : bx
  const bend = clamp(Math.abs(x2 - x1) * 0.5, 48, 220)
  return [x1, ay, x1 + s1 * bend, ay, x2 + s2 * bend, by, x2, by, s1, s2]
}
/** One, a bar across the line; many, a crow's foot. With `heads` it is an arrow: its head goes there, for fillHeads, and the line stops behind it. */
export function trace(ctx: Ctx, g: number[], many: boolean, plain: boolean, manyFrom = false, heads?: number[]) {
  const [x1, y1, bx1, by1, bx2, by2, x2, y2, s1, s2] = g, head = heads && !plain
  ctx.moveTo(head ? x1 + s1 * 7 : x1, y1)
  ctx.bezierCurveTo(bx1, by1, bx2, by2, x2, y2)
  if (head) heads.push(x1, y1, s1)
  if (plain || heads) return
  if (manyFrom) { ctx.moveTo(x1, y1 - 6); ctx.lineTo(x1 + s1 * 11, y1); ctx.lineTo(x1, y1 + 6) } else { ctx.moveTo(x1 + s1 * 8, y1 - 5); ctx.lineTo(x1 + s1 * 8, y1 + 5) }
  if (many) { ctx.moveTo(x2, y2 - 6); ctx.lineTo(x2 + s2 * 11, y2); ctx.lineTo(x2, y2 + 6) } else { ctx.moveTo(x2 + s2 * 8, y2 - 5); ctx.lineTo(x2 + s2 * 8, y2 + 5) }
}
/** The heads of arrows, solid, all at once. */
export function fillHeads(ctx: Ctx, heads: number[], color: string) {
  if (!heads.length) return
  ctx.beginPath()
  for (let i = 0; i < heads.length; i += 3) {
    const x = heads[i], y = heads[i + 1], s = heads[i + 2]
    ctx.moveTo(x + s, y); ctx.lineTo(x + s * 9, y - 4); ctx.lineTo(x + s * 9, y + 4); ctx.closePath()
  }
  ctx.fillStyle = color
  ctx.fill()
}

/** Ties by how strong their line is: all alike, unless they say how much they stand for. */
const strengths = new WeakMap<Tie[], [number, Tie[]][]>()
export function byStrength(ties: Tie[]) {
  let sorted = strengths.get(ties)
  if (!sorted) {
    const by = new Map<number, Tie[]>()
    for (const t of ties) { const s = (t.arrow ?? 1) > 20 ? 2.6 : (t.arrow ?? 1) > 5 ? 1.7 : 1; const list = by.get(s); if (list) list.push(t); else by.set(s, [t]) }
    strengths.set(ties, sorted = [...by])
  }
  return sorted
}
