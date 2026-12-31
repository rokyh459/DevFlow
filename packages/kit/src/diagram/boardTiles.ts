import type { Board } from './board'
import { type Laid, TILE, KEEP, ASKED, FADE, scaleOf, levelOf, lookOf, clamp } from './boardTypes'
import { DOTS } from './paint'

export function inView(board: Board, level: number, s: number): Laid {
  const { box: b, dpr } = board, ox = board.view.x * dpr, oy = board.view.y * dpr, W = board.canvas.width, H = board.canvas.height
  const scale = scaleOf(level), span = TILE / scale, size = span * s, pad = 260, list: Laid['list'] = []
  for (let ty = Math.floor(-oy / size); ty * size + oy < H; ty++) for (let tx = Math.floor(-ox / size); tx * size + ox < W; tx++) {
    // Nothing is drawn out there but the dots.
    if (scale <= DOTS && ((tx + 1) * span < b.x - pad || tx * span > b.x + b.w + pad || (ty + 1) * span < b.y - pad || ty * span > b.y + b.h + pad)) continue
    const key = `${level}/${tx}/${ty}`
    list.push({ tx, ty, key, tile: board.tiles.get(key) })
  }
  return { size, list }
}

/** Puts the tiles in place, and asks for the ones that are missing or old. */
export function layTiles(board: Board, s: number) {
  const { ctx, dpr, whole } = board, ox = board.view.x * dpr, oy = board.view.y * dpr, W = board.canvas.width, H = board.canvas.height
  ctx.fillStyle = board.colors.page
  ctx.fillRect(0, 0, W, H)
  const level = levelOf(s), now = inView(board, level, s), complete = now.list.every(t => t.tile)
  // All of board zoom's tiles are there: they fade in over the ones shown until now.
  if (complete && board.shown !== level) { board.fading = board.shown === null || lookOf(board.shown) === lookOf(level) ? null : { from: board.shown, start: performance.now() }; board.shown = level }
  const fade = board.fading ? clamp((performance.now() - board.fading.start) / FADE, 0, 1) : 1
  if (fade >= 1) board.fading = null
  const base = board.fading?.from ?? board.shown
  const under = base === null || base === level ? now : inView(board, base, s)
  if (under.list.some(t => !t.tile)) {
    if (whole) {
      // Only the part in view: all of it at board size can be many screens wide.
      const z = s / whole.s, x = whole.x * s + ox, y = whole.y * s + oy
      const l = Math.max(0, Math.floor(-x / z)), t = Math.max(0, Math.floor(-y / z)), r = Math.min(whole.image.width, Math.ceil((W - x) / z)), b = Math.min(whole.image.height, Math.ceil((H - y) / z))
      if (r > l && b > t) ctx.drawImage(whole.image, l, t, r - l, b - t, x + l * z, y + t * z, (r - l) * z, (b - t) * z)
    }
    // Where the shown ones end, whatever zoom there is.
    if (level !== base) putTiles(board, now, ox, oy)
  }
  // Far from the zoom they are for they are a blur: then the right ones show as they come.
  if (base !== null && Math.abs(base - level) > 4) { putTiles(board, under, ox, oy); putTiles(board, now, ox, oy) } else {
    putTiles(board, under, ox, oy)
    if (board.fading && board.shown !== null) { ctx.globalAlpha = fade; putTiles(board, board.shown === level ? now : inView(board, board.shown, s), ox, oy); ctx.globalAlpha = 1; board.next() }
  }
  if (board.landing && complete && now.list.every(t => t.tile!.version >= board.landing!.version)) board.landing = null
  wantTiles(board, now, level)
}

export function wantTiles(board: Board, { size, list }: Laid, level: number) {
  const { dpr } = board
  // The middle of the view first.
  const cx = (board.canvas.width / 2 - board.view.x * dpr) / size - 0.5, cy = (board.canvas.height / 2 - board.view.y * dpr) / size - 0.5
  const wanted = list.filter(t => t.tile?.version !== board.version && !board.asked.has(t.key)).sort((a, b) => Math.hypot(a.tx - cx, a.ty - cy) - Math.hypot(b.tx - cx, b.ty - cy))
  for (const t of wanted.slice(0, Math.max(0, ASKED - board.asked.size))) fetchTile(board, level, t.tx, t.ty, t.key)
}

export function putTiles(board: Board, { size, list }: Laid, ox: number, oy: number) {
  for (const { tx, ty, key, tile } of list) {
    if (!tile) continue
    board.tiles.delete(key)
    board.tiles.set(key, tile) // the newest used are last
    // Edges on whole pixels, or a seam shows between two.
    const x = Math.round(tx * size + ox), y = Math.round(ty * size + oy)
    board.ctx.drawImage(tile.image, x, y, Math.round((tx + 1) * size + ox) - x, Math.round((ty + 1) * size + oy) - y)
  }
}

export function fetchTile(board: Board, level: number, tx: number, ty: number, key: string) {
  const { version } = board, s = scaleOf(level)
  board.asked.add(key)
  board.ask<{ image?: ImageBitmap }>({ type: 'piece', x: (tx * TILE) / s, y: (ty * TILE) / s, s, w: TILE, h: TILE }).then(({ image }) => {
    board.asked.delete(key)
    if (image && version < board.since) image.close()
    else if (image) {
      board.tiles.get(key)?.image.close()
      board.tiles.delete(key)
      board.tiles.set(key, { image, level, tx, ty, version })
      for (const [old, t] of board.tiles) { if (board.tiles.size <= KEEP) break; t.image.close(); board.tiles.delete(old) }
    }
    board.next()
  }, () => board.asked.delete(key))
}
