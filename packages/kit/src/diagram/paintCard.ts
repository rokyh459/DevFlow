import { FOLD, HEAD, ROW, type Card } from '@devflow/core/diagram/model'
import { clamp, TEXT, type Ctx, RADIUS, KEY, LINK } from './paintLook'
import type { Colors } from './paint'

/* ── Tables ── */

/** The name grows a little as the table shrinks, so it can be read for longer, but never out of its bar. */
/** What its name has room for. */
const roomOf = (card: Card) => card.w - 28 - (card.fold ? FOLD - 14 : 0) - (card.note ? card.note.length * 7 + 10 : 0)
const titleSize = (card: Card, detail: number) => clamp(Math.min(14 * (TEXT / detail) ** 0.7, roomOf(card) / (card.title.length * 0.58)), 14, 32)

/** The columns as lines: as long as their names and types, where those are. Fewer when they would run into each other. */
export function bars(ctx: Ctx, list: number[], cards: Card[], xs: ArrayLike<number>, ys: ArrayLike<number>, c: Colors, s: number, alpha: number) {
  const each = Math.max(1, Math.ceil(2.6 / (ROW * s))), high = Math.max(6, 1 / s)
  const draw = (color: string, strength: number, add: (card: Card, f: Card['shown'][number], x: number, y: number) => void) => {
    ctx.globalAlpha = alpha * strength
    ctx.fillStyle = color
    // One by one: as a single path of thousands they take many times as long.
    for (const i of list) for (let n = 0; n < cards[i].shown.length; n += each) add(cards[i], cards[i].shown[n], xs[i], ys[i] + HEAD + n * ROW + ROW / 2 + 1)
  }
  const type = (f: { type: string }) => Math.min(104, f.type.length * 6.6), quiet = (f: { nullable: boolean; foreign: boolean }) => f.nullable && !f.foreign
  const name = (card: Card, f: Card['shown'][number], x: number, y: number) => ctx.fillRect(x + 34, y - high / 2, Math.min(card.w - 58 - type(f), f.name.length * 6.6), high)
  draw(c.text, 0.42, (card, f, x, y) => { if (!quiet(f)) name(card, f, x, y) })
  draw(c.muted, 0.42, (card, f, x, y) => { if (quiet(f)) name(card, f, x, y) })
  draw(c.faint, 0.3, (card, f, x, y) => ctx.fillRect(x + card.w - 14 - type(f), y - high / 2, type(f), high))
  draw(c.key, 0.6, (_, f, x, y) => { if (f.primary) ctx.fillRect(x + 14, y - 4, 9, 8) })
  draw(c.accent, 0.6, (_, f, x, y) => { if (f.foreign && !f.primary) ctx.fillRect(x + 14, y - 4, 9, 8) })
  ctx.globalAlpha = 1
}

/** `words`: how strong the columns' text is, 0 to 1. bars() makes up for the rest. */
export function drawCard(ctx: Ctx, card: Card, words: number, detail: number, c: Colors, s: number, alpha: number) {
  ctx.beginPath()
  ctx.roundRect(0, 0, card.w, card.h, RADIUS)
  ctx.fillStyle = c.card
  ctx.fill()
  ctx.fillStyle = c.head
  ctx.beginPath()
  ctx.roundRect(0, 0, card.w, card.shown.length ? HEAD : card.h, card.shown.length ? [RADIUS, RADIUS, 0, 0] : RADIUS)
  ctx.fill()
  const tone = toneOf(card, c)
  if (tone) { ctx.fillStyle = tone; ctx.globalAlpha = alpha * 0.22; ctx.fill(); ctx.globalAlpha = alpha }
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = c.text
  const size = Math.round(titleSize(card, detail))
  ctx.font = `600 ${size}px ${c.sans}`
  ctx.fillText(fitText(ctx, card.title, roomOf(card), size), card.fold ? FOLD : 14, HEAD / 2 + 1)
  if (card.fold) {
    // Like the name, larger as the card shrinks, as far as it has room.
    const r = Math.min(7, size * 0.3), x = 19.5, y = HEAD / 2
    ctx.beginPath()
    if (card.fold === 'open') { ctx.moveTo(x - r, y - r / 2); ctx.lineTo(x, y + r / 2); ctx.lineTo(x + r, y - r / 2) } else { ctx.moveTo(x - r / 2, y - r); ctx.lineTo(x + r / 2, y); ctx.lineTo(x - r / 2, y + r) }
    ctx.lineWidth = Math.max(1.75, 1 / s)
    ctx.lineCap = ctx.lineJoin = 'round'
    ctx.strokeStyle = c.muted
    ctx.stroke()
    ctx.lineCap = 'butt'; ctx.lineJoin = 'miter'
  }
  if (card.note) { ctx.font = `400 11px ${c.mono}`; ctx.fillStyle = c.muted; ctx.textAlign = 'right'; ctx.fillText(card.note, card.w - 14, HEAD / 2 + 1); ctx.textAlign = 'left' }
  if (words > 0) {
    ctx.globalAlpha = alpha * words
    // A font at a time: switching is the slow part.
    const at = (i: number) => HEAD + i * ROW + ROW / 2 + 1, wide: number[] = []
    ctx.font = `400 11px ${c.mono}`
    ctx.fillStyle = c.faint
    ctx.textAlign = 'right'
    card.shown.forEach((f, i) => { const type = fitText(ctx, f.type, 104); wide.push(widthOf(ctx, type)); ctx.fillText(type, card.w - 14, at(i)) })
    ctx.textAlign = 'left'
    card.shown.forEach((f, i) => {
      const y = at(i)
      if (f.primary || f.foreign) {
        ctx.save()
        ctx.translate(13, y - 6.5)
        ctx.scale(13 / 24, 13 / 24)
        ctx.lineWidth = 2.4
        ctx.lineCap = ctx.lineJoin = 'round'
        ctx.strokeStyle = f.primary ? c.key : c.accent
        ctx.stroke(f.primary ? KEY : LINK)
        ctx.restore()
      } else {
        // Filled: it always has a value. Hollow: it may be NULL.
        ctx.beginPath()
        ctx.moveTo(19.5, y - 3.5); ctx.lineTo(23, y); ctx.lineTo(19.5, y + 3.5); ctx.lineTo(16, y); ctx.closePath()
        ctx.lineWidth = 1
        ctx.strokeStyle = ctx.fillStyle = c.faint
        if (f.nullable) ctx.stroke(); else ctx.fill()
      }
    })
    for (const bold of [false, true]) {
      if (!card.shown.some(f => f.primary === bold)) continue
      ctx.font = `${bold ? 500 : 400} 13px ${c.sans}`
      card.shown.forEach((f, i) => {
        if (f.primary !== bold) return
        ctx.fillStyle = f.nullable && !f.foreign ? c.muted : c.text
        ctx.fillText(fitText(ctx, f.name, card.w - 34 - 14 - 10 - wide[i]), 34, at(i))
      })
    }
    ctx.globalAlpha = alpha
  }
  // Never thinner than a pixel, or tables above one another run together.
  ctx.lineWidth = Math.max(1, 1 / s)
  ctx.strokeStyle = detail < 0.3 ? c.line : c.border
  ctx.beginPath()
  ctx.roundRect(0.5, 0.5, card.w - 1, card.h - 1, RADIUS)
  if (card.shown.length) { ctx.moveTo(0, HEAD); ctx.lineTo(card.w, HEAD) }
  ctx.stroke()
}

export const toneOf = (card: Card, c: Colors) => (card.color ? c.tones[card.color.toLowerCase()] ?? (/^#([\da-f]{3}|[\da-f]{6})$/i.test(card.color) ? card.color : null) : null)

/** Text cut to a width, remembered: measuring is the slow part. */
const fitted = new Map<string, string>()
export const forgetText = () => { fitted.clear(); widths.clear() }
const widths = new Map<string, number>()
/** Only for the types, in their one font. */
function widthOf(ctx: Ctx, text: string) {
  let w = widths.get(text)
  if (w === undefined) widths.set(text, w = ctx.measureText(text).width)
  return w
}
function fitText(ctx: Ctx, text: string, width: number, size = 0) {
  const id = `${size}${ctx.font[0]}${Math.round(width)}|${text}`, known = fitted.get(id)
  if (known !== undefined) return known
  let out = text
  if (ctx.measureText(text).width > width) {
    let lo = 0, hi = text.length
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ctx.measureText(`${text.slice(0, mid)}…`).width <= width) lo = mid; else hi = mid - 1 }
    out = `${text.slice(0, lo)}…`
  }
  fitted.set(id, out)
  return out
}

export const rowAt = (card: Card, name: string) => { const n = card.shown.findIndex(f => f.name === name); return n < 0 ? Math.min(HEAD, card.h) / 2 : HEAD + n * ROW + ROW / 2 + 1 }
