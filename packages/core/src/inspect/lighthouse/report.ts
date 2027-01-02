import { cleanUrl } from '../../bug/report'
import { foundText, WEIGHT } from '../found'
import { metricsOf, othersOf, problemsOf, sentTo } from './results'
import { CATEGORIES, CATEGORY, type LighthouseResult } from './schema'

/** A doc about one result: the scores, the numbers, and what to fix in each category. */
export function lighthouseReport(r: LighthouseResult, on: string): string {
  const moved = sentTo(r), said = new Set<string>()
  const group = (c: (typeof CATEGORIES)[number]) => {
    // One that counts in two categories is told in the first.
    const own = problemsOf(r, c).filter(p => !said.has(p.id)), hand = othersOf(r, 'manual', c)
    own.forEach(p => said.add(p.id))
    const tell = own.map(p => `### ${p.title}\n\n${[`${WEIGHT[p.weight]}.`, p.saves && `${p.saves}.`].filter(Boolean).join(' ')} ${foundText([p], r.url).split('\n\n').slice(1).join('\n\n')}`)
    return [`## ${CATEGORY[c]}`, ...(own.length ? tell : ['Nothing to fix.']), hand.length > 0 && `### To test by hand\n\n${hand.map(h => `- [ ] ${h.title}`).join('\n')}`].filter(Boolean).join('\n\n')
  }
  return [
    `Page: <${cleanUrl(r.url)}>  \nSeen: ${on}, as a ${r.device}, by Lighthouse ${r.version}${moved ? `  \nIt was sent to \`${moved}\`, so this is about that page.` : ''}`,
    `| Category | Score |\n| --- | ---: |\n${CATEGORIES.map(c => `| ${CATEGORY[c]} | ${r.scores[c] ?? '—'} |`).join('\n')}`,
    `| Metric | |\n| --- | ---: |\n${metricsOf(r).map(m => `| ${m.label} | ${m.value} |`).join('\n')}`,
    ...CATEGORIES.map(group),
  ].join('\n\n')
}
