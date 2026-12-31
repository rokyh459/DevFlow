import { brokenLinks, linksToTry, MOST_LINKS, type Link } from '@devflow/core/inspect/links'
import type { SiteFacts } from '@devflow/core/inspect/seo'

/** Without cookies, so it sees what a search engine sees and nothing happens in the person's name. null: it didn't answer. */
const ask = (url: string, method: 'GET' | 'HEAD', redirect: RequestRedirect = 'follow') =>
  fetch(url, { method, redirect, credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(8000) }).catch(() => null)
/** Many sites answer any address with their start page: that isn't the file. */
const statusOf = (r: Response) => (r.ok && /html/i.test(r.headers.get('content-type') ?? '') ? 404 : r.status)

/** What the site says beside the page itself. `headers` are the page's, or null when it couldn't be asked for them. */
export async function askSite(url: string): Promise<{ site: SiteFacts; headers: Headers | null }> {
  const { origin } = new URL(url)
  const [robots, sitemap, page] = await Promise.all([ask(`${origin}/robots.txt`, 'GET'), ask(`${origin}/sitemap.xml`, 'HEAD'), ask(url, 'HEAD')])
  const text = robots?.ok ? await robots.text().catch(() => null) : ''
  // Without cookies it may be sent to a sign-in page, which says nothing about this one.
  const own = page && !page.redirected ? page : null
  return {
    site: { robots: robots && text !== null ? { status: statusOf(robots), text } : null, sitemap: sitemap && statusOf(sitemap), header: own?.headers.get('x-robots-tag') ?? null },
    headers: own?.ok ? own.headers : null,
  }
}

/** `all` is how many there are, `tried` how many of them were asked for, and `silent` how many of those gave no answer. */
export interface LinksChecked { all: number; tried: number; silent: number }
/** Five at a time, so no site is flooded. */
export async function askLinks(links: Link[], page: string) {
  const all = linksToTry(links, page), some = all.slice(0, MOST_LINKS), left = [...some.entries()], status: (number | null)[] = some.map(() => null)
  const work = async () => { for (let next = left.shift(); next; next = left.shift()) status[next[0]] = (await ask(next[1].url, 'HEAD', 'manual'))?.status ?? null }
  await Promise.all([1, 2, 3, 4, 5].map(work))
  const checked: LinksChecked = { all: all.length, tried: some.length, silent: status.filter(s => s === null).length }
  return { checked, found: brokenLinks(some.map((l, i) => ({ ...l, status: status[i] }))) }
}
