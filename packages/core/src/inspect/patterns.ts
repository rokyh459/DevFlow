import { domainOf, endpointOf, sameKey, type Call } from './calls'

const MIN_POLLS = 4, MIN_ITEMS = 5
const middle = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]

/** Asked again and again, with about the same time between. */
function every(calls: readonly Call[]): number | null {
  if (calls.length < MIN_POLLS) return null
  const gaps = calls.slice(1).map((c, i) => c.at - calls[i].at), usual = middle(gaps)
  return usual >= 800 && gaps.every(g => Math.abs(g - usual) <= usual * 0.25) ? usual : null
}

/**
 * What stands out in the calls of one endpoint: it is polled, it is asked for each item of a list, or the same is asked again.
 * null: nothing, or they aren't of one endpoint.
 */
export function markOf(calls: readonly Call[]): string | null {
  const [first] = calls
  if (calls.length < 2) return null
  const of = (c: Call) => `${c.method} ${domainOf(c.url)}${endpointOf(c.url)}`
  if (calls.some(c => of(c) !== of(first))) return null
  const inTime = [...calls].sort((a, b) => a.at - b.at), again = every(inTime)
  if (again !== null && new Set(calls.map(c => c.url)).size === 1) return `Every ${again < 9500 ? Math.round(again / 100) / 10 : Math.round(again / 1000)} s`
  const things = new Set(calls.map(c => c.url.split('?')[0])).size
  if (endpointOf(first.url).includes(':id') && things >= MIN_ITEMS && middle(inTime.slice(1).map((c, i) => c.at - inTime[i].at)) < 300) return `Once per item: ${calls.length} calls`
  const times = new Map<string, number>()
  for (const c of calls) { const key = sameKey(c); if (key !== null) times.set(key, (times.get(key) ?? 0) + 1) }
  const most = Math.max(0, ...times.values())
  return most > 1 ? `Same call ${most} times` : null
}
