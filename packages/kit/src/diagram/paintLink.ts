import type { Card, Tie } from '@devflow/core/diagram/model'
import { rowAt } from './paintCard'
import { clamp, type Ctx } from './paintLook'

/* ── Lines ── */

/** Where a tie runs: start, two bends, end (x, y each), then which way it leaves each end. */
export function curve(cards: Card[], xs: ArrayLike<number>, ys: ArrayLike<number>, { from, to, target, column }: Tie): number[] {
  const a = cards[from], b = cards[to], ax = xs[from], bx = xs[to]
  const ay = ys[from] + rowAt(a, target), by = ys[to] + rowAt(b, column)
  // Tables above one another are tied on their right side; else on the sides that face each other.
  const [s1, s2] = ax + a.w < bx ? [1, -1] : bx + b.w < ax ? [-1, 1] : [1, 1]
  const x1 = s1 > 0 ? ax + a.w : ax, x2 = s2 > 0 ? bx + b.w : bx
  const bend = clamp(Math.abs(x2 - x1) * 0.5, 48, 220)
  return [x1, ay, x1 + s1 * bend, ay, x2 + s2 * bend, by, x2, by, s1, s2]
}
/** One, a bar across the line; many, a crow's foot. */
export function trace(ctx: Ctx, g: number[], many: boolean, plain: boolean, manyFrom = false, arrow = false) {
  const [x1, y1, bx1, by1, bx2, by2, x2, y2, s1, s2] = g
  ctx.moveTo(x1, y1)
  ctx.bezierCurveTo(bx1, by1, bx2, by2, x2, y2)
  if (plain) return
  if (arrow) { ctx.moveTo(x1 + s1 * 9, y1 - 5); ctx.lineTo(x1 + s1 * 1, y1); ctx.lineTo(x1 + s1 * 9, y1 + 5); return }
  if (manyFrom) { ctx.moveTo(x1, y1 - 6); ctx.lineTo(x1 + s1 * 11, y1); ctx.lineTo(x1, y1 + 6) } else { ctx.moveTo(x1 + s1 * 8, y1 - 5); ctx.lineTo(x1 + s1 * 8, y1 + 5) }
  if (many) { ctx.moveTo(x2, y2 - 6); ctx.lineTo(x2 + s2 * 11, y2); ctx.lineTo(x2, y2 + 6) } else { ctx.moveTo(x2 + s2 * 8, y2 - 5); ctx.lineTo(x2 + s2 * 8, y2 + 5) }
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
