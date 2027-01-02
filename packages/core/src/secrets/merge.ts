import { entryOf, type Entry, type Past } from './entry'
import { hiddenFields } from './kinds'

/*
 * An entry in parts (`title`, `fields.password`, `factors.<id>`), each with the time it was changed. Two devices that
 * changed the same entry each leave a copy; from both, every part is taken as it was changed last.
 */
const BY_KEY = ['fields', 'own', 'factors', 'envs'] as const
const WHOLE = ['type', 'kind', 'title', 'category', 'icon', 'color', 'order', 'tags', 'favorite', 'sites', 'notes', 'names', 'agentsMay', 'service', 'login'] as const
const KEEP_PAST = 60, KEEP_OF_ONE = 10
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

function partsOf(e: Entry): Map<string, unknown> {
  const out = new Map<string, unknown>(WHOLE.map(k => [k, e[k]]))
  for (const group of BY_KEY) for (const [key, value] of Object.entries(e[group])) out.set(`${group}.${key}`, value)
  return out
}
function fromParts(parts: Map<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = Object.fromEntries(BY_KEY.map(g => [g, {}]))
  for (const [path, value] of parts) {
    const dot = path.indexOf('.')
    if (dot < 0) out[path] = value
    else (out[path.slice(0, dot)] as Record<string, unknown>)[path.slice(dot + 1)] = value
  }
  return out
}

/** The secret text in a part, if it has one: that is what the history is for. */
function secretIn(kind: Entry['kind'], path: string, value: unknown): string {
  const [group, ...rest] = path.split('.'), key = rest.join('.')
  if (group === 'fields') return hiddenFields(kind).has(key) ? String(value ?? '') : ''
  if (group === 'own') return (value as Entry['own'][string] | undefined)?.type === 'hidden' ? (value as Entry['own'][string]).value : ''
  if (group === 'envs') return (value as Entry['envs'][string] | undefined)?.value ?? ''
  if (group === 'factors') return (value as Entry['factors'][string] | undefined)?.secret ?? ''
  return ''
}
function tidyPast(list: Past[]): Past[] {
  const seen = new Set<string>(), count = new Map<string, number>()
  return list.sort((a, b) => b.at.localeCompare(a.at)).filter(p => {
    const id = `${p.field}|${p.value}|${p.at}`, n = count.get(p.field) ?? 0
    if (seen.has(id) || n >= KEEP_OF_ONE) return false
    seen.add(id)
    count.set(p.field, n + 1)
    return true
  }).slice(0, KEEP_PAST)
}

/** `next` as it is saved: what changed is stamped, and a secret that was replaced goes to the history. */
export function changed(before: Entry | null, next: Entry, now: string): Entry {
  const was = before ? partsOf(before) : new Map<string, unknown>(), is = partsOf(next)
  const stamps = { ...before?.stamps }, past = [...(before?.past ?? [])]
  for (const path of new Set([...was.keys(), ...is.keys()])) {
    if (same(was.get(path), is.get(path))) continue
    stamps[path] = now
    const old = before ? secretIn(before.kind, path, was.get(path)) : ''
    if (old && old !== secretIn(next.kind, path, is.get(path))) past.push({ field: path, value: old, at: now })
  }
  return entryOf({ ...next, stamps, past: tidyPast(past) })
}

/** The parts in which two entries differ. */
export function differs(a: Entry, b: Entry): string[] {
  const left = partsOf(a), right = partsOf(b)
  return [...new Set([...left.keys(), ...right.keys()])].filter(path => !same(left.get(path), right.get(path)))
}

/** Two copies of one entry as one. The same whichever comes first. */
export function mergeEntries(a: Entry, b: Entry): Entry {
  const left = partsOf(a), right = partsOf(b), parts = new Map<string, unknown>(), stamps: Record<string, string> = {}, past = [...a.past, ...b.past]
  for (const path of new Set([...left.keys(), ...right.keys(), ...Object.keys(a.stamps), ...Object.keys(b.stamps)])) {
    const atA = a.stamps[path] ?? '', atB = b.stamps[path] ?? '', va = left.get(path), vb = right.get(path)
    const takeA = atA !== atB ? atA > atB : (JSON.stringify(va) ?? '') >= (JSON.stringify(vb) ?? '')
    const value = takeA ? va : vb, other = takeA ? vb : va, at = takeA ? atA : atB
    if (at) stamps[path] = at
    if (value !== undefined) parts.set(path, value)
    const lost = secretIn(takeA ? b.kind : a.kind, path, other)
    if (lost && lost !== secretIn(takeA ? a.kind : b.kind, path, value) && !past.some(p => p.field === path && p.value === lost)) past.push({ field: path, value: lost, at })
  }
  return entryOf({ ...fromParts(parts), stamps, past: tidyPast(past) })
}
