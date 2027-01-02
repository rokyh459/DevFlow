import type { Board } from './board'
import { cardAt, rowOf } from './boardHits'
import { PULL, scaleOf, levelOf, clamp } from './boardTypes'
import { curve, fillHeads, trace } from './paintLink'
import { PLAIN } from './paintLook'
import { endsOf } from '@devflow/core/diagram/ends'
import { HEAD, ROW } from '@devflow/core/diagram/model'

/** The table under the pointer or being dragged, with its lines, over the rest. */
export function drawLight(board: Board, i: number) {
  const { ctx, colors: c, xs, ys, model: { cards, ties, near } } = board, thin = Math.max(1.25, 1 / board.view.k)
  if (!cards[i] || board.hidden.has(cards[i].id)) return
  ctx.beginPath()
  const plain = scaleOf(levelOf(board.view.k * board.dpr)) < PLAIN, off = endsOf(cards, ties, xs, ys, board.hidden), heads: number[] = []
  for (const t of ties) {
    if ((t.from !== i && t.to !== i) || board.hidden.has(cards[t.from].id) || board.hidden.has(cards[t.to].id)) continue
    trace(ctx, curve(cards, xs, ys, t, off.get(t)), t.many, plain, t.manyFrom, t.arrow === undefined ? undefined : heads)
  }
  for (const n of near[i]) if (!board.hidden.has(cards[n].id)) ctx.roundRect(xs[n], ys[n], cards[n].w, cards[n].h, 12)
  ctx.lineWidth = thin * 1.4
  ctx.strokeStyle = c.accent
  ctx.stroke()
  fillHeads(ctx, heads, c.accent)
  if ((board.held === i || board.landing?.card === i) && board.heldImage) ctx.drawImage(board.heldImage, xs[i], ys[i], cards[i].w, cards[i].h)
  ctx.beginPath()
  ctx.roundRect(xs[i], ys[i], cards[i].w, cards[i].h, 12)
  ctx.lineWidth = Math.max(2, 2 / board.view.k)
  ctx.stroke()
  if (board.view.k < 0.3) drawName(board, i)
}

/** The two ends of the row under the pointer, to pull a line from, and that line. */
export function drawPull(board: Board) {
  const { ctx, colors: c, xs, ys, model: { cards }, view: { k }, pull } = board, from = pull ?? (board.held < 0 ? board.row : null)
  if (!from || !cards[from.card] || k < PULL) return
  const y = ys[from.card] + HEAD + from.row * ROW + ROW / 2 + 1, left = xs[from.card], right = left + cards[from.card].w
  ctx.lineWidth = Math.max(1.5, 1.5 / k)
  ctx.strokeStyle = c.accent
  if (pull) {
    const to = cardAt(board, pull.x * k + board.view.x, pull.y * k + board.view.y), side = pull.x > (left + right) / 2 ? right : left
    if (to >= 0 && to !== pull.card) {
      const row = rowOf(board, to, pull.y)
      ctx.fillStyle = c.soft
      ctx.fillRect(xs[to], row === null ? ys[to] : ys[to] + HEAD + row * ROW + 1, cards[to].w, row === null ? Math.min(HEAD, cards[to].h) : ROW)
      ctx.beginPath()
      ctx.roundRect(xs[to], ys[to], cards[to].w, cards[to].h, 12)
      ctx.stroke()
    }
    const bend = clamp(Math.abs(pull.x - side) * 0.5, 24, 220) * (side === right ? 1 : -1)
    ctx.beginPath()
    ctx.moveTo(side, y)
    ctx.bezierCurveTo(side + bend, y, pull.x - bend, pull.y, pull.x, pull.y)
    ctx.stroke()
  }
  ctx.fillStyle = c.card
  for (const x of [left, right]) {
    ctx.beginPath()
    ctx.arc(x, y, (board.onEnd || pull ? 5.5 : 4) / Math.min(1, k), 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
  }
}

/** The name of a table too small to read, over it, as large as the page's own text. */
export function drawName(board: Board, i: number) {
  const { ctx, dpr, colors: c, view: { x, y, k } } = board, card = board.model.cards[i]
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.font = `600 13px ${c.sans}`
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  const w = Math.min(ctx.measureText(card.title).width + 20, board.w - 16), top = board.ys[i] * k + y
  const left = clamp((board.xs[i] + card.w / 2) * k + x - w / 2, 8, Math.max(8, board.w - w - 8)), over = top > 40 ? top - 34 : top + card.h * k + 8
  ctx.beginPath()
  ctx.roundRect(left, over, w, 26, 8)
  ctx.fillStyle = c.card
  ctx.fill()
  ctx.lineWidth = 1
  ctx.strokeStyle = c.line
  ctx.stroke()
  ctx.fillStyle = c.text
  ctx.fillText(card.title, left + 10, over + 14, w - 20)
}
