import type { ApiRequest } from '../model/schemas'

/**
 * The query and the `/:id` parts of an address, as tables. The address is what is true: the tables are read from it and written
 * back to it. What it can't hold (a parameter that is off, a note) is kept beside it.
 */
export type Pair = ApiRequest['headers'][number]

const plain = (t: string) => { try { return decodeURIComponent(t) } catch { return t } }
/** Only what would change the address's meaning, so `{{name}}` stays as it is written. */
const safe = (t: string, name = false) => t.replace(name ? /[%&#=\s]/g : /[%&#\s]/g, encodeURIComponent)
const split = (url: string) => { const hash = url.indexOf('#'), end = hash < 0 ? url.length : hash, q = url.slice(0, end).indexOf('?'); return { path: url.slice(0, q < 0 ? end : q), query: q < 0 ? null : url.slice(q + 1, end), hash: url.slice(end) } }

export function paramsOf(url: string, kept: Pair[]): Pair[] {
  const { query } = split(url)
  const now = (query ? query.split('&') : []).filter(Boolean).map(p => { const at = p.indexOf('='); return { name: plain(at < 0 ? p : p.slice(0, at)), value: at < 0 ? '' : plain(p.slice(at + 1)), on: true } })
  const out: Pair[] = []
  let i = 0
  for (const k of kept) {
    if (!k.on || (!k.name && !k.value)) out.push(k)
    else if (i < now.length) { const p = now[i++]; out.push(k.note && k.name === p.name ? { ...p, note: k.note } : p) }
  }
  return [...out, ...now.slice(i)]
}
export function withParams(url: string, list: Pair[]): string {
  const { path, hash } = split(url), on = list.filter(p => p.on && (p.name || p.value))
  return `${path}${on.length ? `?${on.map(p => (p.value ? `${safe(p.name, true)}=${safe(p.value)}` : `${safe(p.name, true)}=`)).join('&')}` : ''}${hash}`
}

const PART = /\/:([A-Za-z_][\w-]*)/g
export function pathsOf(url: string, kept: Pair[]): Pair[] {
  const names = [...new Set([...split(url).path.replace(/^[a-z][a-z\d+.-]*:\/\//i, '').matchAll(PART)].map(m => m[1]))]
  return names.map(name => kept.find(k => k.name === name) ?? { name, value: '', on: true })
}
export const fillPaths = (url: string, paths: Pair[], fill: (t: string) => string, missing: Set<string>) => {
  const { path } = split(url)
  return path.replace(PART, (all, name: string) => { const v = fill(paths.find(p => p.name === name)?.value ?? ''); if (!v) { missing.add(`:${name}`); return all } return `/${encodeURIComponent(v)}` }) + url.slice(path.length)
}

/** One of several lines of names and values, as `.env` files, copied headers, a query or a JSON object have them. Null when there are none. */
export function pairsFrom(text: string): Pair[] | null {
  const t = text.trim(), pair = (name: string, value: string, on = true): Pair => ({ name, value, on })
  if (/^\{(?!\{)/.test(t)) {
    try { const list = Object.entries(JSON.parse(t) as Record<string, unknown>).map(([k, v]) => pair(k, typeof v === 'string' ? v : JSON.stringify(v))); return list.length ? list : null } catch { return null }
  }
  // a=1&b=2
  if (!/[\s:]/.test(t) && /^\??[^=&]+=[^&]*&/.test(t)) return t.replace(/^\?/, '').split('&').filter(Boolean).map(p => { const at = p.indexOf('='); return at < 0 ? pair(plain(p), '') : pair(plain(p.slice(0, at)), plain(p.slice(at + 1))) })
  const out: Pair[] = []
  for (const raw of t.split(/\r?\n/)) {
    const off = /^\s*\/\//.test(raw), l = raw.replace(/^\s*\/\//, '').trim()
    // Notes, and what HTTP/2 puts before the headers (:authority).
    if (!l || l.startsWith('#') || l.startsWith(':')) continue
    const m = /^(?:export\s+)?([^\s:=]+)\s*[:=]\s*(.*)$/.exec(l)
    if (!m || m[2].startsWith('//')) return null
    out.push(pair(m[1], m[2].replace(/^(["'])(.*)\1$/, '$2'), !off))
  }
  return out.length ? out : null
}
