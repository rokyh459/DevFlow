import { cleanUrl } from '../bug/report'
import { LINKS, type Found } from './found'

export interface Link { url: string; at: string }
export const MOST_LINKS = 50
/** Opening one of these may do something, even for somebody who isn't signed in. */
const DOES = /log-?out|sign-?out|log-?off|unsubscribe|opt-?out|delete|remove|cancel|confirm|verify|activate|approve/i

/** The links of a page that can be tried without harm: on its own site, each address once. */
export function linksToTry(links: readonly Link[], page: string): Link[] {
  const { origin } = new URL(page), here = page.split('#')[0], out = new Map<string, Link>()
  for (const l of links) {
    if (!URL.canParse(l.url)) continue
    const url = l.url.split('#')[0]
    if (new URL(url).origin === origin && url !== here && !out.has(url) && !DOES.test(url) && cleanUrl(url) === new URL(url).href) out.set(url, { ...l, url })
  }
  return [...out.values()]
}
export interface Tried extends Link { /** null: no answer. 0: it leads on to another address. */ status: number | null }
/** One that asks to sign in, or that doesn't answer this kind of question, isn't broken. */
const broken = (s: number | null) => s === 404 || s === 410 || (s !== null && s >= 500 && s !== 501)

export function brokenLinks(tried: readonly Tried[]): Found | null {
  const bad = tried.filter(t => broken(t.status))
  return bad.length ? {
    id: LINKS, area: 'seo', weight: 2, title: 'Links lead nowhere', fix: 'Correct the address, or take the link out.',
    places: bad.map(t => { const u = new URL(t.url); return { at: [t.at], note: `${t.status}: ${u.pathname}${u.search}`.slice(0, 300) } }),
  } : null
}
