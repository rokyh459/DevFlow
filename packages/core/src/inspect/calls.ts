import { cleanUrl } from '../bug/report'
import { gotOf, sentOf, type Got, type Sent } from './hide'

/** One request a page's own code made, as the Inspect panel lists it. Kept in memory only, and its address never has a secret in it. */
export interface Call {
  /** From the script in the page: what comes later about the same request says the same. */
  id: string
  /** null: made before anything listened, so only the browser's own list knows of it. */
  method: string | null
  url: string
  /** null: no answer, or not known (see `method`). */
  status: number | null
  ms: number | null
  /** null: another site that doesn't say how much it sent. */
  size: number | null
  at: number
  error?: string
  /** What went out and what came back, with nothing in it that signs somebody in. */
  sent?: Sent
  got?: Got
}
export const MAX_CALLS = 2000, SLOW = 1000
/** Answers can be long: only the newest keep theirs. */
const MAX_ANSWERS = 200

const METHOD = /^[A-Z]{1,20}$/
const positive = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null)
/** A page can send anything under our name, so nothing in it is taken for granted. */
export function callOf(raw: unknown): Call | null {
  const c = raw as Partial<Record<keyof Call, unknown>> | null
  if (!c || typeof c.id !== 'string' || !c.id || c.id.length > 40 || typeof c.url !== 'string' || !/^https?:\/\//i.test(c.url)) return null
  const at = positive(c.at), status = positive(c.status)
  if (at === null) return null
  const sent = sentOf(c.sent), got = gotOf(c.got)
  return {
    id: c.id, url: cleanUrl(c.url.slice(0, 4000)), at, ms: positive(c.ms), size: positive(c.size),
    method: typeof c.method === 'string' && METHOD.test(c.method) ? c.method : null,
    status: status !== null && status >= 100 && status < 600 ? status : null,
    ...(typeof c.error === 'string' && c.error ? { error: c.error.slice(0, 300) } : {}),
    ...(sent ? { sent } : {}), ...(got ? { got } : {}),
  }
}
/** New ones at the end; more about one there is, such as its size, goes to it. The oldest make room. */
export function addCalls(list: readonly Call[], more: readonly Call[]): Call[] {
  const all = new Map(list.map(c => [c.id, c]))
  for (const c of more) {
    const was = all.get(c.id)
    all.set(c.id, was ? { ...was, ...c, at: was.at, method: c.method ?? was.method, status: c.status ?? was.status, size: c.size ?? was.size, ms: c.ms ?? was.ms } : c)
  }
  const out = [...all.values()].slice(-MAX_CALLS)
  return out.map((c, i) => { if (!c.got || i >= out.length - MAX_ANSWERS) return c; const { got: _, ...rest } = c; return rest })
}

export const failed = (c: Call) => !!c.error || (c.status !== null && c.status >= 400)
export const slow = (c: Call) => (c.ms ?? 0) > SLOW
export const domainOf = (url: string) => { try { return new URL(url).host } catch { return url } }

/** A part of a path that names one thing: a number, a UUID, or something long with digits in it. */
const ID = /^(\d+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|(?=.*\d)[0-9a-f]{12,}|(?=.*\d)(?=.*[a-z])[\w-]{20,})$/i
/** `/users/7` and `/users/8` are the same endpoint: `/users/:id`. */
export const endpointOf = (url: string) => { try { return new URL(url).pathname.split('/').map(p => (ID.test(p) ? ':id' : p)).join('/') } catch { return url } }

/** What makes two requests the same; null when that isn't known, as for a POST whose body nobody saw. */
export const sameKey = (c: Call) => (c.method === 'GET' || c.method === 'HEAD' ? `${c.method} ${c.url}` : c.method && c.sent?.body != null ? `${c.method} ${c.url} ${c.sent.body}` : null)
/** The ones after the first that ask the same again. */
export function repeatedIds(calls: readonly Call[]): ReadonlySet<string> {
  const seen = new Set<string>(), out = new Set<string>()
  for (const c of calls) {
    const key = sameKey(c)
    if (key === null) continue
    if (seen.has(key)) out.add(c.id); else seen.add(key)
  }
  return out
}

export const SHOW = ['all', 'failed', 'slow', 'repeated', 'site', 'others'] as const
export type Show = (typeof SHOW)[number]
export function filterCalls(calls: readonly Call[], { show, find, site }: { show: Show; find: string; /** The page's own host. */ site: string }): Call[] {
  const again = show === 'repeated' ? repeatedIds(calls) : null, words = find.trim().toLowerCase()
  // api.shop.com belongs to shop.com and www.shop.com.
  const home = site.replace(/^www\./, '').replace(/:\d+$/, '')
  const own = (c: Call) => { const d = domainOf(c.url).replace(/:\d+$/, ''); return d === home || d.endsWith(`.${home}`) }
  return calls.filter(c => (show === 'failed' ? failed(c) : show === 'slow' ? slow(c) : show === 'site' ? own(c) : show === 'others' ? !own(c) : again ? again.has(c.id) : true)
    && (!words || `${c.method ?? ''} ${c.url} ${c.status ?? ''}`.toLowerCase().includes(words)))
}

export interface Totals { count: number; failed: number; repeated: number; /** The average. */ ms: number | null; size: number | null; last: number }
export function totalsOf(calls: readonly Call[], again = repeatedIds(calls)): Totals {
  let ms = 0, timed = 0, size: number | null = null, bad = 0, twice = 0, last = 0
  for (const c of calls) {
    if (c.ms !== null) { ms += c.ms; timed++ }
    if (c.size !== null) size = (size ?? 0) + c.size
    if (failed(c)) bad++
    if (again.has(c.id)) twice++
    last = Math.max(last, c.at)
  }
  return { count: calls.length, failed: bad, repeated: twice, ms: timed ? Math.round(ms / timed) : null, size, last }
}

export const GROUP = ['domain', 'endpoint', 'status', 'none'] as const
export type Group = (typeof GROUP)[number]
export const SORT = ['count', 'time', 'size', 'failed', 'newest'] as const
export type Sort = (typeof SORT)[number]
export interface CallGroup extends Totals { key: string; label: string; /** What stands small beside it: the domain of an endpoint. */ note?: string; calls: Call[] }

const statusName = (c: Call) => (c.error ? 'No answer' : c.status === null ? 'Not known' : String(c.status))
const nameOf = (c: Call, by: Group): Pick<CallGroup, 'key' | 'label' | 'note'> => {
  if (by === 'domain') return { key: domainOf(c.url), label: domainOf(c.url) }
  if (by === 'status') return { key: statusName(c), label: statusName(c) }
  const label = `${c.method ?? ''} ${by === 'none' ? pathOf(c.url) : endpointOf(c.url)}`.trim(), note = domainOf(c.url)
  return { key: by === 'none' ? c.id : `${note} ${label}`, label, note }
}
const pathOf = (url: string) => { try { const u = new URL(url); return u.pathname + u.search.replace(/%E2%80%A6/g, '…') } catch { return url } }

export function groupCalls(calls: readonly Call[], by: Group, sort: Sort, again = repeatedIds(calls)): CallGroup[] {
  const groups = new Map<string, Pick<CallGroup, 'key' | 'label' | 'note' | 'calls'>>()
  for (const c of calls) {
    const name = nameOf(c, by), g = groups.get(name.key)
    if (g) g.calls.push(c); else groups.set(name.key, { ...name, calls: [c] })
  }
  const value: Record<Sort, (g: CallGroup) => number> = { count: g => g.count, time: g => g.ms ?? -1, size: g => g.size ?? -1, failed: g => g.failed, newest: g => g.last }
  return [...groups.values()].map(g => ({ ...g, ...totalsOf(g.calls, again) }))
    .sort((a, b) => value[sort](b) - value[sort](a) || b.count - a.count || b.last - a.last)
}

export const time = (ms: number | null) => (ms === null ? '—' : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`)
