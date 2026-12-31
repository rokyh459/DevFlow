import type { Board } from './board'
import { type View, MIN, clamp } from './boardTypes'

export function toFit(board: Board, b: { x: number; y: number; w: number; h: number }, most: number): View {
  const w = board.w - board.covered, pad = Math.min(56, w * 0.06), k = clamp(Math.min((w - pad * 2) / b.w, (board.h - pad * 2) / b.h), MIN, most)
  return { k, x: w / 2 - (b.x + b.w / 2) * k, y: board.h / 2 - (b.y + b.h / 2) * k }
}

export function showsAll(board: Board, v: View) { const b = board.box; return b.x * v.k + v.x >= 0 && b.y * v.k + v.y >= 0 && (b.x + b.w) * v.k + v.x <= board.w - board.covered && (b.y + b.h) * v.k + v.y <= board.h }
