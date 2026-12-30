import { cleanUrl } from '../bug/report'
import { time } from './calls'
import type { Found, Place, Weight } from './found'

/** What the script in the page reads (modules/inspect/ui/measure.ts), from what the browser wrote down as the page loaded. Times in ms. */
export interface SpeedFacts {
  /** null: not known, as when the tab wasn't in view while it loaded. */
  paint: { first: number; largest: number | null; largestAt: string | null } | null
  jumps: { value: number; at: number; places: string[] }[]
  /** How long the server took to begin its answer. */
  server: number | null
  /** `size` is null when another site doesn't tell. */
  files: { url: string; kind: string; ms: number; size: number | null; blocks: boolean }[]
  /** In CSS pixels as shown, and as the file is. `dense`: how many real pixels this screen has for each. */
  pictures: { url: string; at: string; shown: number; own: number }[]
  dense: number
}
/** Google's limits for “good” and “poor”. */
const FIRST = [1800, 3000], LARGEST = [2500, 4000], JUMPS = [0.1, 0.25], SERVER = [800, 1800]
const SLOW = 1000, HEAVY = 500_000, WASTE = 50_000
const over = (n: number, [good, poor]: number[]): Weight | null => (n > poor ? 3 : n > good ? 2 : null)

/** The worst burst of jumps, as Google counts: less than 1 s between them, 5 s in all. */
export function jumpScore(jumps: SpeedFacts['jumps']): number {
  let worst = 0, sum = 0, from = -Infinity, last = -Infinity
  for (const j of [...jumps].sort((a, b) => a.at - b.at)) {
    if (j.at - last >= 1000 || j.at - from >= 5000) { sum = 0; from = j.at }
    sum += j.value; last = j.at
    worst = Math.max(worst, sum)
  }
  return Math.round(worst * 1000) / 1000
}
export interface Measure { label: string; value: string; weight: Weight | null }
/** The three numbers, also when they are good. null: they couldn't be measured. */
export function measures(p: SpeedFacts): Measure[] | null {
  if (!p.paint) return null
  const { first, largest } = p.paint, jumps = jumpScore(p.jumps)
  return [
    { label: 'First paint', value: time(first), weight: over(first, FIRST) },
    { label: 'Largest paint', value: time(largest), weight: largest === null ? null : over(largest, LARGEST) },
    { label: 'Layout jumps', value: String(Math.round(jumps * 100) / 100), weight: over(jumps, JUMPS) },
  ]
}

const kb = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)} MB` : `${Math.round(n / 1000)} KB`)
const file = (url: string, facts: string): Place => ({ at: [], note: `${facts}: ${cleanUrl(url).slice(0, 300)}` })

export function checkSpeed(p: SpeedFacts): Found[] {
  const out: Found[] = []
  const say = (id: string, weight: Weight | null, title: string, fix: string, places: Place[] = []) => {
    if (weight) out.push({ id: `speed.${id}`, area: 'speed', weight, title, fix, places })
  }
  if (p.server !== null) say('server', over(p.server, SERVER), 'The server answers slowly', `It took ${time(p.server)} to begin. Keep the page in a cache, or make what it waits for quicker.`)
  if (p.paint) {
    const { first, largest, largestAt } = p.paint, jumps = jumpScore(p.jumps), blocks = p.files.filter(f => f.blocks).sort((a, b) => b.ms - a.ms)
    const waits = blocks.length ? ' It waits for these files: add `defer` to scripts, and load styles that aren’t needed at once later.' : ''
    say('first', over(first, FIRST), 'Nothing is shown for too long', `The first paint took ${time(first)}, and 1.8 s is good.${waits}`,
      blocks.slice(0, 20).map(f => file(f.url, time(f.ms))))
    const late = `The largest part was there after ${time(largest)}, and 2.5 s is good. Load it first, and don’t give it \`loading="lazy"\`.`
    if (largest !== null) say('largest', over(largest, LARGEST), 'The main part comes late', late, largestAt ? [{ at: [largestAt] }] : [])
    const moved = [...new Set([...p.jumps].sort((a, b) => b.value - a.value).flatMap(j => j.places))].slice(0, 10)
    say('jumps', over(jumps, JUMPS), 'The page jumps while it loads',
      'Give pictures and adverts a `width` and `height`, and keep room for what comes later. These moved:', moved.map(at => ({ at: [at] })))
  }
  const known = new Map(p.files.map(f => [f.url, f])), at = new Map(p.pictures.map(x => [x.url, x.at]))
  const heavy = p.files.filter(f => f.kind === 'picture' && (f.size ?? 0) > HEAVY)
  if (heavy.length)
    say('heavy', 2, 'Pictures are heavy', 'Save them as WebP or AVIF, at the size they are shown.', heavy.map(f => ({ ...file(f.url, kb(f.size!)), at: at.has(f.url) ? [at.get(f.url)!] : [] })))
  // Up to twice as wide as needed is left alone: other screens need more.
  const wide = p.pictures.filter(x => x.shown > 0 && x.own > x.shown * Math.max(2, p.dense) * 2 && (known.get(x.url)?.size ?? 0) > WASTE)
  if (wide.length)
    say('wide', 1, 'Pictures are larger than they are shown', 'Send a smaller file, or several with `srcset`.',
      wide.map(x => ({ ...file(x.url, `${x.own} px wide, shown at ${Math.round(x.shown)}`), at: [x.at] })))
  const slow = p.files.filter(f => f.ms > SLOW && !f.blocks).sort((a, b) => b.ms - a.ms)
  if (slow.length) say('files', 1, 'Files are slow to load', 'Make them smaller, keep them in a cache, or load them only when they are needed.', slow.slice(0, 20).map(f => file(f.url, time(f.ms))))
  return out
}
