import type { Board } from './board'
import { clamp } from './boardTypes'
import { showsAll } from './boardView'

export function mapView(board: Board) { const pad = 6, w = board.map.clientWidth, h = board.map.clientHeight, b = board.box, k = Math.min((w - pad * 2) / b.w, (h - pad * 2) / b.h); return { w, h, k, x: (w - b.w * k) / 2 - b.x * k, y: (h - b.h * k) / 2 - b.y * k } }

export function drawMap(board: Board) {
  // Beside a panel room is short: the small map only shows while there is more than what is on screen.
  board.map.classList.toggle('spare', board.covered > 0 && showsAll(board, board.view))
  const { map, dpr, colors: c, model: { cards } } = board, m = mapView(board)
  if (!m.w) return
  if (map.width !== Math.round(m.w * dpr)) { map.width = Math.round(m.w * dpr); map.height = Math.round(m.h * dpr); board.mapImage = null }
  const ctx = map.getContext('2d')!
  if (!board.mapImage) {
    board.mapImage = document.createElement('canvas')
    board.mapImage.width = map.width
    board.mapImage.height = map.height
    const to = board.mapImage.getContext('2d')!
    to.setTransform(dpr, 0, 0, dpr, 0, 0)
    to.fillStyle = c.faint
    cards.forEach((card, i) => { if (!board.hidden.has(card.id)) to.fillRect(m.x + board.xs[i] * m.k, m.y + board.ys[i] * m.k, Math.max(1.5, card.w * m.k), Math.max(1, card.h * m.k)) })
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, map.width, map.height)
  ctx.globalAlpha = 0.6
  ctx.drawImage(board.mapImage, 0, 0)
  ctx.globalAlpha = 1
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  const { x, y, k } = board.view, left = clamp(m.x + (-x / k) * m.k, 1, m.w - 1), top = clamp(m.y + (-y / k) * m.k, 1, m.h - 1)
  const right = clamp(m.x + ((board.w - x) / k) * m.k, 1, m.w - 1), bottom = clamp(m.y + ((board.h - y) / k) * m.k, 1, m.h - 1)
  ctx.fillStyle = c.soft
  ctx.strokeStyle = c.accent
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.roundRect(left, top, Math.max(4, right - left), Math.max(4, bottom - top), 4)
  ctx.fill()
  ctx.stroke()
}
