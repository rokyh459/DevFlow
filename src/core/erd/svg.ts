import { quick } from '../../features/databases/diagram/layout'
import { HEAD, ROW, WIDTH, type Model } from '../../features/databases/diagram/model'
import { crowded, placeNew } from '../../features/databases/diagram/place'
import { modelOfErd } from '../../features/erd/model'
import type { ErdPicture, Places } from './block'
import { parseErd } from './parse'

/*
 * An ER diagram as a picture in a doc: an SVG in the reader's colours, so it is right in both themes, on paper and in an
 * exported page. The same tables in the same places as on the canvas it is worked on.
 */

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
const TONE: Record<string, string> = { red: 'red', pink: 'red', orange: 'amber', yellow: 'amber', amber: 'amber', green: 'green', teal: 'green', blue: 'blue', cyan: 'blue', purple: 'violet', violet: 'violet', indigo: 'violet' }

/** Where every table stands: as it was left, a free spot for new ones, and all laid out when most have none. */
export const settle = (model: Model, places: Places): Places => (crowded(model, places) ? quick(model) : placeNew(model, places))

export function erdSvg({ text, places }: Pick<ErdPicture, 'text' | 'places'>): string | null {
  const model = modelOfErd(parseErd(text), 'all')
  if (!model.cards.length) return null
  const at = settle(model, places), spots = model.cards.map(c => at[c.id])
  const pad = 14, left = Math.min(...spots.map(p => p[0])) - pad - 20, top = Math.min(...spots.map(p => p[1])) - pad
  const w = Math.max(...spots.map(p => p[0])) + WIDTH + pad + 20 - left, h = Math.max(...spots.map((p, i) => p[1] + model.cards[i].h)) + pad - top
  // So many tables that no column can be read: only their names.
  const far = w > 5200 || h > 5200
  const n = (v: number) => String(Math.round(v * 10) / 10)
  const rowY = (i: number, column: string) => { const r = model.cards[i].shown.findIndex(f => f.name === column); return spots[i][1] + (r < 0 ? HEAD / 2 : HEAD + r * ROW + ROW / 2) }
  const many = (x: number, y: number, side: number) => `M${n(x)} ${n(y - 5)}L${n(x + side * 10)} ${n(y)}L${n(x)} ${n(y + 5)}`, one = (x: number, y: number, side: number) => `M${n(x + side * 7)} ${n(y - 5)}v10`
  const ties = model.ties.map(t => {
    const [ax] = spots[t.from], [bx] = spots[t.to], ay = rowY(t.from, t.target), by = rowY(t.to, t.column)
    // From the sides that face each other; tables above one another are tied around the right.
    const apart = Math.abs(ax - bx) > WIDTH * 0.6, sa = apart && bx < ax ? -1 : 1, sb = apart ? -sa : 1
    const x1 = ax + (sa > 0 ? WIDTH : 0), x2 = bx + (sb > 0 ? WIDTH : 0), bend = apart ? Math.max(24, Math.abs(x2 - x1) / 2) : 44
    return `<path class="e-tie" d="M${n(x1)} ${n(ay)}C${n(x1 + sa * bend)} ${n(ay)} ${n(x2 + sb * bend)} ${n(by)} ${n(x2)} ${n(by)}${t.manyFrom ? many(x1, ay, sa) : one(x1, ay, sa)}${t.many ? many(x2, by, sb) : one(x2, by, sb)}"/>`
  })
  const cards = model.cards.map((c, i) => {
    const [x, y] = spots[i], tone = c.color && TONE[c.color], hex = c.color && /^#[\da-f]{3,8}$/i.test(c.color) ? c.color : null
    const head = `M0 ${HEAD}V10a10 10 0 0 1 10-10H${WIDTH - 10}a10 10 0 0 1 10 10V${HEAD}Z`
    const rows = far ? '' : c.shown.map((f, r) => {
      const ry = HEAD + r * ROW + ROW / 2
      return `${f.primary || f.foreign ? `<circle class="${f.primary ? 'e-key' : 'e-link'}" cx="16" cy="${ry}" r="3.5"/>` : ''}<text class="${f.nullable ? 'e-may' : 'e-col'}" x="28" y="${ry}">${esc(cut(f.name, 20))}</text><text class="e-type" x="${WIDTH - 14}" y="${ry}">${esc(cut(f.type, 15))}</text>`
    }).join('')
    return `<g transform="translate(${n(x)} ${n(y)})"><rect class="e-card" width="${WIDTH}" height="${c.h}" rx="10"/><path class="e-head${tone ? ` tone-${tone}` : ''}"${hex ? ` style="--tone:${hex}"` : ''} d="${head}"/><text class="e-name" x="14" y="${HEAD / 2}">${esc(cut(c.title, 28))}</text>${rows}</g>`
  })
  const said = `ER diagram: ${model.cards.slice(0, 12).map(c => c.title).join(', ')}${model.cards.length > 12 ? ` and ${model.cards.length - 12} more tables` : ''}`
  return `<svg class="erd-svg${far ? ' far' : ''}" role="img" aria-label="${esc(said)}" viewBox="${n(left)} ${n(top)} ${n(w)} ${n(h)}" width="${Math.round(w)}" height="${Math.round(h)}">${ties.join('')}${cards.join('')}</svg>`
}

/** As the reader shows it. One without a table that can be read is shown as its text. */
export function erdHtml(p: ErdPicture): string {
  const svg = erdSvg(p), caption = p.title ? `<figcaption>${esc(p.title)}</figcaption>` : ''
  return svg ? `<figure class="diagram">${svg}${caption}</figure>` : p.text.trim() ? `<figure class="code-block"><pre><code>${esc(p.text)}</code></pre></figure>` : ''
}
