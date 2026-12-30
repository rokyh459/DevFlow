import { cleanUrl } from '@devflow/core/bug/report'
import type { Counts } from '@devflow/core/inspect/found'
import { hostOf } from './watch'

/** The last check of each page: what was wrong and how often, and what was tested by hand. Never what is on the page. */
export interface Result { at: number; counts: Counts; hand: string[] }
const KEY = 'inspect.results', PAGES = 100
/** A page is the same one wherever it was scrolled to. */
export const pageOf = (url: string) => cleanUrl(url).split('#')[0]

const all = async () => ((await chrome.storage.local.get(KEY))[KEY] ?? {}) as Record<string, Result>
let turn: Promise<unknown> = Promise.resolve()
const change = (to: (was: Record<string, Result>) => Record<string, Result>) => {
  const next = turn.then(async () => chrome.storage.local.set({ [KEY]: to(await all()) }))
  turn = next.catch(() => {})
  return next
}

export const resultOf = async (url: string): Promise<Result | null> => (await all())[pageOf(url)] ?? null
export const keepResult = (url: string, result: Result) => change(was =>
  Object.fromEntries(Object.entries({ ...was, [pageOf(url)]: result }).sort(([, a], [, b]) => b.at - a.at).slice(0, PAGES)))
export const forgetResults = (host: string) => change(was => Object.fromEntries(Object.entries(was).filter(([url]) => hostOf(url) !== host)))
