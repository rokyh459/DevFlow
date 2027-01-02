import { lighthouse } from '@devflow/core/inspect/lighthouse/client'
import type { Device, RunJob, Scores } from '@devflow/core/inspect/lighthouse/schema'
import { MOST_PAGES, readSitemap } from '@devflow/core/inspect/lighthouse/sitemap'
import { useStored } from '@devflow/kit/data/format'
import { hostOf } from '../address'

/** The last run over several pages: its table stays when another page is run after it. */
export interface PageRow { url: string; id: string | null; error: string | null; scores: Scores | null }
export interface PagesRun { job: string; at: string; device: Device; rows: PageRow[] }
const KEY = 'inspect.lighthouse.pages'
const read = async () => ((await chrome.storage.local.get(KEY))[KEY] as PagesRun | undefined) ?? null
/** Undefined while loading, null when there was none. */
export const usePagesRun = () => useStored(read, key => key === KEY)

/** One after another, as a run is asked about often while it goes on. */
let turn: Promise<unknown> = Promise.resolve()
export const keepPages = (job: RunJob) => (turn = turn.catch(() => {}).then(async () => {
  const was = await read(), old = new Map(was?.job === job.id ? was.rows.map(r => [r.url, r]) : []), done = new Map(job.done.map(d => [d.url, d]))
  if (was?.job === job.id && job.urls.every(url => (done.get(url)?.id ?? null) === (old.get(url)?.id ?? null) && (done.get(url)?.error ?? null) === (old.get(url)?.error ?? null))) return
  const rows: PageRow[] = []
  for (const url of job.urls) {
    const { id = null, error = null } = done.get(url) ?? {}
    rows.push({ url, id, error, scores: old.get(url)?.scores ?? (id ? (await lighthouse.read(id))?.scores ?? null : null) })
  }
  await chrome.storage.local.set({ [KEY]: { job: job.id, at: job.startedAt, device: job.device, rows } satisfies PagesRun })
}))
export async function forgetPages(host: string) {
  if ((await read())?.rows.some(r => hostOf(r.url) === host)) await chrome.storage.local.remove(KEY)
}

const MAPS = 3, LONG = 5_000_000
/** Without cookies, as a search engine sees it. */
const get = (url: string) => fetch(url, { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(8000) }).then(async r => (r.ok ? (await r.text()).slice(0, LONG) : '')).catch(() => '')
/** The pages the site itself lists, the first ones. Empty: it has no sitemap. */
export async function sitemapPages(page: string): Promise<string[]> {
  const { origin } = new URL(page), named = /^\s*sitemap:\s*(\S+)/im.exec(await get(`${origin}/robots.txt`))?.[1]
  const first = readSitemap(await get(named && URL.canParse(named) && new URL(named).origin === origin ? named : `${origin}/sitemap.xml`), page)
  if (!first.maps) return first.urls.slice(0, MOST_PAGES)
  const inner = await Promise.all(first.urls.slice(0, MAPS).map(async url => readSitemap(await get(url), page)))
  return [...new Set(inner.filter(m => !m.maps).flatMap(m => m.urls))].slice(0, MOST_PAGES)
}
