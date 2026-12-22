import { WIDTH, type Model, type Places } from './model'

const GAP_X = 96, GAP_Y = 36

/** So many tables without a place (just brought in) that they would crowd the ones that have one: all are laid out again. */
export const crowded = (model: Model, places: Places) => { const none = model.cards.filter(c => !places[c.id]).length; return none === model.cards.length || (none > 8 && none * 2 > model.cards.length) }

/**
 * A place for each table that has none: the free spot nearest the first table it is tied to, or `near`, or under the
 * rest. Tables that have a place stay there. For one table added to a diagram, where laying all of it out would move everything.
 */
export function placeNew(model: Model, places: Places, near?: [number, number]): Places {
  const { cards } = model, out: Places = {}
  for (const c of cards) if (places[c.id]) out[c.id] = places[c.id]
  if (cards.every(c => out[c.id])) return out
  const free = (x: number, y: number, h: number) => cards.every(c => { const p = out[c.id]; return !p || x >= p[0] + c.w + GAP_Y || x + WIDTH + GAP_Y <= p[0] || y >= p[1] + c.h + GAP_Y || y + h + GAP_Y <= p[1] })
  cards.forEach((c, i) => {
    if (out[c.id]) return
    const beside = model.near[i].map(n => cards[n]).find(n => out[n.id]), at = beside && out[beside.id], stood = cards.filter(o => out[o.id])
    const wanted: [number, number] = at ? [at[0] + WIDTH + GAP_X, at[1]] : near ?? (stood.length ? [Math.min(...stood.map(o => out[o.id][0])), Math.max(...stood.map(o => out[o.id][1] + o.h)) + GAP_Y] : [0, 0])
    // Rings around the wanted spot, nearest first.
    const step = 48
    for (let ring = 0; ; ring++) {
      let best: [number, number] | null = null, off = Infinity
      for (let a = -ring; a <= ring; a++) for (let b = -ring; b <= ring; b++) {
        if (Math.max(Math.abs(a), Math.abs(b)) !== ring) continue
        const x = Math.round(wanted[0] + a * step), y = Math.round(wanted[1] + b * step), d = Math.hypot(a, b)
        if (d < off && free(x, y, c.h)) { best = [x, y]; off = d }
      }
      if (best) { out[c.id] = best; break }
    }
  })
  return out
}
