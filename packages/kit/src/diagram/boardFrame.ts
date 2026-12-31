import type { Board } from './board'
import { drawLight, drawPull } from './boardMarks'
import { inView, layTiles, wantTiles } from './boardTiles'
import { scaleOf, levelOf } from './boardTypes'

export function drawFrame(board: Board) {
  if (board.waiting) return
  const { ctx, dpr, still } = board, { x, y, k } = board.view, s = k * dpr
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
  // One from before a change does until the new one is there.
  if (still && still.view.x === x && still.view.y === y && still.view.k === k && still.image.width === board.canvas.width && still.image.height === board.canvas.height) {
    ctx.drawImage(still.image, 0, 0)
    if (board.landing && still.version >= board.landing.version) board.landing = null
    // The tiles meanwhile, so they are there when it moves.
    if (still.version === board.version) { const level = levelOf(s), now = inView(board, level, s); wantTiles(board, now, level); if (now.list.every(t => t.tile)) { board.shown = level; board.fading = null } }
  } else layTiles(board, s)
  ctx.setTransform(s, 0, 0, s, x * dpr, y * dpr)
  const shown = board.hover >= 0 ? board.hover : board.pointed === null ? -1 : board.model.index.get(board.pointed) ?? -1
  if (board.landing) drawLight(board, board.landing.card)
  else if (board.held >= 0 || (board.active < 0 && !board.glow && shown >= 0)) drawLight(board, board.held >= 0 ? board.held : shown)
  if (board.hooks.edit) { ctx.setTransform(s, 0, 0, s, x * dpr, y * dpr); drawPull(board) }
}

/** Exactly what is on screen, for as long as it stays so. */
export async function sharpen(board: Board) {
  const { view, version, dpr } = board, s = view.k * dpr, w = board.canvas.width, h = board.canvas.height
  if (!board.w || !board.model.cards.length || board.flight) return
  const id = [version, view.x, view.y, view.k, w, h].join()
  if (id === board.stillAsked) return
  board.stillAsked = id
  const { image } = await board.ask<{ image?: ImageBitmap }>({ type: 'piece', x: -view.x / view.k, y: -view.y / view.k, s, w, h, detail: scaleOf(levelOf(s)) }).catch(() => ({ image: undefined }))
  if (version < board.since) return image?.close()
  if (image) {
    board.still?.image.close()
    board.still = { image, view, version }
  } else if (board.stillAsked === id) board.stillAsked = ''
  if (board.waiting) { board.waiting = false; board.hooks.ready() }
  board.next()
}
