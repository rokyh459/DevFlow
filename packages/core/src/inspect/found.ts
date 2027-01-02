import { cleanUrl } from '../bug/report'

export type Area = 'access' | 'seo' | 'speed' | 'safety'
export const AREA: Record<Area, string> = { access: 'Accessibility', seo: 'SEO', speed: 'Speed', safety: 'Safety' }
/** What it costs whoever comes to the page: 3 keeps somebody out or hides it, 1 is a detail. */
export type Weight = 1 | 2 | 3
export const WEIGHT: Record<Weight, string> = { 3: 'Serious', 2: 'Should fix', 1: 'Minor' }
/** `at`: the ways to it, one for each shadow root it is in. Empty: about the page as a whole. */
export interface Place { at: string[]; html?: string; note?: string }
export interface Found { id: string; area: Area; weight: Weight; title: string; fix: string; places: Place[]; /** Where the rule is explained. */ more?: string }

/** One without its group: what a text about it needs. */
export type Problem = Omit<Found, 'area'>

export const countOf = (f: Pick<Found, 'places'>) => Math.max(1, f.places.length)
/** The worst first; of two as bad, what is in more places. */
export const worstFirst = (list: readonly Found[]) => [...list].sort((a, b) => b.weight - a.weight || countOf(b) - countOf(a) || a.title.localeCompare(b.title))

/** How often each was there: all that is kept of a check. */
export type Counts = Record<string, number>
export const countsOf = (list: readonly Found[]): Counts => Object.fromEntries(list.map(f => [f.id, countOf(f)]))
/** Links are only checked when asked for: their number is there then, also when it is 0. */
export const LINKS = 'seo.links'
export interface Change { fixed: number; left: number; fresh: number }
export function compare(was: Counts, now: Counts): Change {
  const out = { fixed: 0, left: 0, fresh: 0 }
  for (const id of new Set([...Object.keys(was), ...Object.keys(now)])) {
    if (id === LINKS && !(id in was && id in now)) continue
    const a = was[id] ?? 0, b = now[id] ?? 0
    out.fixed += Math.max(0, a - b); out.left += Math.min(a, b); out.fresh += Math.max(0, b - a)
  }
  return out
}

/** What no program can judge, and how to look at it. */
export const BY_HAND: { id: string; title: string; how: string }[] = [
  { id: 'keyboard', title: 'Use it with only the keyboard', how: 'Tab reaches everything, you see where you are, and nothing traps you.' },
  { id: 'zoom', title: 'Zoom to 200%', how: 'Nothing is cut off or lies over something else.' },
  { id: 'reader', title: 'Listen with a screen reader', how: 'Buttons, pictures and errors make sense without seeing them.' },
  { id: 'media', title: 'Play the videos and sounds', how: 'They have captions or a text, and don’t start by themselves.' },
]

const code = (text: string) => `\`${text.replace(/[`\r\n]/g, ' ')}\``
const LISTED = 10
const places = (f: Problem) => {
  const all = f.places.filter(p => p.at.length || p.note), more = all.length - LISTED
  return [...all.slice(0, LISTED).map(p => `- ${[p.at.length && code(p.at.join(' ')), p.note].filter(Boolean).join(': ')}`), ...(more > 0 ? [`- and ${more} more`] : [])].join('\n')
}
const times = (f: Problem) => (f.places.length > 1 ? ` (${f.places.length} places)` : '')
const about = (f: Problem) => [f.fix, places(f), f.more && `More: <${f.more}>`].filter(Boolean).join('\n\n')

/** A task about these. Each is explained, so it can be fixed without looking anything up. */
export function foundText(list: readonly Problem[], page: string): string {
  const head = `Page: <${cleanUrl(page)}>`
  if (list.length === 1) return [head, about(list[0])].join('\n\n')
  return [head, list.map(f => `- [ ] ${f.title}${times(f)}`).join('\n'), ...list.map(f => `### ${f.title}\n\n${about(f)}`)].join('\n\n')
}

/** A doc about the whole check. `byHand`: what was ticked of BY_HAND. */
export function checkReport(list: readonly Found[], { page, on, byHand }: { page: string; on: string; byHand: readonly string[] }): string {
  const areas = (Object.keys(AREA) as Area[]).map(area => ({ area, own: worstFirst(list.filter(f => f.area === area)) }))
  const count = (own: Found[], w: Weight) => String(own.filter(f => f.weight === w).length)
  return [
    `Page: <${cleanUrl(page)}>  \nSeen: ${on}`,
    `| | Serious | Should fix | Minor |\n| --- | ---: | ---: | ---: |\n${areas.map(({ area, own }) => `| ${AREA[area]} | ${count(own, 3)} | ${count(own, 2)} | ${count(own, 1)} |`).join('\n')}`,
    ...areas.map(({ area, own }) => [
      `## ${AREA[area]}`,
      area === 'access' && 'Checked against WCAG 2.1 AA, which the ADA is usually judged by. Automatic checks find only part of the problems, so this doesn’t say that the page complies.',
      ...(own.length ? own.map(f => `### ${f.title}${times(f)}\n\n${WEIGHT[f.weight]}. ${about(f)}`) : ['Nothing found automatically.']),
      area === 'access' && `### To test by hand\n\n${BY_HAND.map(b => `- [${byHand.includes(b.id) ? 'x' : ' '}] ${b.title}: ${b.how}`).join('\n')}`,
    ].filter(Boolean).join('\n\n')),
  ].join('\n\n')
}
