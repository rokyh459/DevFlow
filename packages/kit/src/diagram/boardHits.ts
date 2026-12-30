import type { Board } from './board'
import { type Row, PULL } from './boardTypes'
import { FOLD, HEAD, ROW } from '@devflow/core/diagram/model'

export function cardAt(board: Board, px: number, py: number) {
  const x = (px - board.view.x) / board.view.k, y = (py - board.view.y) / board.view.k, { cards } = board.model
  for (let i = cards.length - 1; i >= 0; i--) if (x >= board.xs[i] && x <= board.xs[i] + cards[i].w && y >= board.ys[i] && y <= board.ys[i] + cards[i].h && !board.hidden.has(cards[i].id)) return i
  return -1
}

/** Which of a table's rows is at this height, if one is. */
export function rowOf(board: Board, card: number, y: number) { const c = board.model.cards[card], n = Math.floor((y - board.ys[card] - HEAD) / ROW); return n >= 0 && n < c.shown.length ? n : null }

/** The row at a point of the canvas, also a little beside its table, where the ends of the row are. */
export function rowNear(board: Board, px: number, py: number, reach: number): (Row & { end: boolean }) | null {
  const { x: vx, y: vy, k } = board.view, x = (px - vx) / k, y = (py - vy) / k, r = reach / k, { cards } = board.model
  if (k < PULL) return null
  for (let i = cards.length - 1; i >= 0; i--) {
    if (board.hidden.has(cards[i].id) || x < board.xs[i] - r || x > board.xs[i] + cards[i].w + r || y < board.ys[i] || y > board.ys[i] + cards[i].h) continue
    const row = rowOf(board, i, y)
    return row === null ? null : { card: i, row, end: Math.min(Math.abs(x - board.xs[i]), Math.abs(x - board.xs[i] - cards[i].w)) <= r }
  }
  return null
}

/** Whether a point is on the arrow that opens and closes its card. Seen from too far there is none to aim at. */
export function onFold(board: Board, card: number, px: number, py: number) {
  const { x, y, k } = board.view, c = board.model.cards[card]
  return !!c?.fold && k >= 0.25 && (px - x) / k - board.xs[card] < FOLD - 2 && (py - y) / k - board.ys[card] < HEAD
}
