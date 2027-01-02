import { create } from 'zustand'
import { AXE_TAGS, fromAxe } from '@devflow/core/inspect/access'
import { compare, countsOf, LINKS, worstFirst, type Change, type Found } from '@devflow/core/inspect/found'
import { checkSafety } from '@devflow/core/inspect/safety'
import { checkSeo } from '@devflow/core/inspect/seo'
import { checkSpeed, measures, type Measure } from '@devflow/core/inspect/speed'
import { inPage } from './inPage'
import { readLinks, readSafety, readSpeed, shareWay } from './measure'
import { readFacts, runAxe, showPlace } from './page'
import { keepResult, pageOf, resultOf } from './results'
import { askLinks, askSite, type LinksChecked } from './site'
import { useWatch } from './watch'

/** The check of the page in the panel's tab. `found` is null until it was checked since the panel opened. */
interface Checked {
  page: string; busy: 'page' | 'links' | null; error: string | null; found: Found[] | null; change: Change | null
  last: { at: number; count: number } | null; hand: string[]
  /** null: it couldn't be measured. */
  speed: Measure[] | null
  links: LinksChecked | null
}
const NOTHING: Checked = { page: '', busy: null, error: null, found: null, change: null, last: null, hand: [], speed: null, links: null }
export const useCheck = create<Checked>(() => NOTHING)
const set = useCheck.setState, now = useCheck.getState

/** Another page has a result of its own; the same one loaded again keeps what was found, to check again. */
export async function openResult(url: string) {
  const page = pageOf(url)
  if (now().page === page) return
  set({ ...NOTHING, page, busy: now().busy })
  const was = await resultOf(url)
  if (was && now().page === page && !now().found) set({ last: was.counts && { at: was.at, count: Object.values(was.counts).reduce((a, n) => a + n, 0) }, hand: was.hand })
}

/** What has to be looked up in the page, or it isn't the page any more. */
const got = <T,>(answer: T | undefined): T => { if (answer === undefined) throw new Error('The page changed while it was checked.'); return answer }
/** Links are known by how many are broken, also when none is, so the next check can tell what was fixed. */
const counted = (found: Found[], links: LinksChecked | null) => ({ ...(links ? { [LINKS]: 0 } : {}), ...countsOf(found) })

async function during(what: 'page' | 'links', work: (tabId: number, url: string, page: string) => Promise<Partial<Checked>>) {
  const { tabId, url } = useWatch.getState(), page = pageOf(url)
  if (tabId === null || now().busy) return
  set({ page, busy: what, error: null })
  try {
    const next = await work(tabId, url, page)
    if (now().page === page) set(next)
  } catch (e) {
    console.warn('[DevFlow] inspect:', (e as Error).message)
    if (now().page === page) set({ error: (e as Error).message })
  } finally { set({ busy: null }) }
}

export const check = () => during('page', async (tabId, url, page) => {
  // Measured first: the accessibility check keeps the page busy.
  await inPage(tabId, shareWay)
  const speed = got(await inPage(tabId, readSpeed)), again = now().links !== null
  await chrome.scripting.executeScript({ target: { tabId }, files: ['axe.min.js'] })
  const [facts, rules, safety, { site, headers }, tried] = await Promise.all([
    inPage(tabId, readFacts).then(got), inPage(tabId, runAxe, AXE_TAGS, 200).then(got), inPage(tabId, readSafety).then(got), askSite(url),
    again ? inPage(tabId, readLinks).then(l => askLinks(got(l), url)) : null,
  ])
  if (pageOf(facts.url) !== page) got(undefined)
  const all = [...fromAxe(rules), ...checkSeo(facts, site), ...checkSpeed(speed), ...checkSafety(safety, headers), ...(tried?.found ? [tried.found] : [])]
  const found = worstFirst(all), links = tried?.checked ?? null, counts = counted(found, links), was = await resultOf(url), hand = was?.hand ?? []
  await keepResult(url, { at: Date.now(), counts, hand })
  return { found, change: was?.counts ? compare(was.counts, counts) : null, last: null, hand, speed: measures(speed), links }
})

export const checkLinks = () => during('links', async (tabId, url) => {
  await inPage(tabId, shareWay)
  const { checked: links, found: broken } = await askLinks(got(await inPage(tabId, readLinks)), url)
  const found = worstFirst([...(now().found ?? []).filter(f => f.id !== LINKS), ...(broken ? [broken] : [])])
  await keepResult(url, { at: Date.now(), counts: counted(found, links), hand: now().hand })
  return { found, links }
})

export async function tickHand(id: string, on: boolean) {
  const { url } = useWatch.getState(), hand = [...now().hand.filter(h => h !== id), ...(on ? [id] : [])], was = await resultOf(url)
  set({ hand })
  await keepResult(url, { at: Date.now(), counts: null, ...was, hand })
}
/** false: it is gone, or hidden now. */
export const show = async (at: string[]) => {
  const { tabId } = useWatch.getState()
  return tabId !== null && await inPage(tabId, showPlace, at).catch(() => false) === true
}
