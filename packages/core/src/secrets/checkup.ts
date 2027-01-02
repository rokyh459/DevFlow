import { endOf } from './dates'
import type { Entry } from './entry'
import { hiddenFields } from './kinds'
import { strengthOf } from './strength'

/* What could be better about the passwords there are. All of it is worked out here, except the known leaks, which are only looked up when asked. */
export type Problem = 'leaked' | 'reused' | 'weak' | 'ending' | 'old' | 'single'
export const PROBLEMS: readonly Problem[] = ['leaked', 'reused', 'weak', 'ending', 'old', 'single']
export interface Kept { id: string; entry: Entry }

const WEAK = 2, YEAR = 365 * 86_400_000, SOON = 30 * 86_400_000
export const passwordOf = (e: Entry) => (hiddenFields(e.kind).has('password') ? e.fields.password ?? '' : '')

/** The ids with each problem. `leaked`: how often each password was found (leaksOf). */
export async function checkup(list: Kept[], leaked: ReadonlyMap<string, number> = new Map(), now = Date.now()): Promise<Record<Problem, string[]>> {
  const out: Record<Problem, string[]> = { leaked: [], reused: [], weak: [], ending: [], old: [], single: [] }, same = new Map<string, number>()
  for (const { entry } of list) { const p = passwordOf(entry); if (p) same.set(p, (same.get(p) ?? 0) + 1) }
  for (const { id, entry: e } of list) {
    const p = passwordOf(e), ends = Date.parse(endOf(e)), set = Date.parse(e.stamps['fields.password'] ?? '')
    if (ends && ends - now < SOON) out.ending.push(id)
    if (!p) continue
    if (leaked.get(p)) out.leaked.push(id)
    if (same.get(p)! > 1) out.reused.push(id)
    if ((await strengthOf(p, [e.title, e.fields.user ?? '', ...e.sites])).score <= WEAK) out.weak.push(id)
    if (now - set > YEAR) out.old.push(id)
    if (e.kind === 'login' && !Object.keys(e.factors).length) out.single.push(id)
  }
  return out
}

const RANGE = 'https://api.pwnedpasswords.com/range/', PREFIX = 5, AT_ONCE = 4
/**
 * How often each was in a known leak, from Have I Been Pwned. It is told the first 5 of 40 characters of a password's hash,
 * which some thousand others share, and nothing else; the answer is compared here.
 */
export async function leaksOf(passwords: Iterable<string>, ask: typeof fetch = fetch): Promise<Map<string, number>> {
  const byPrefix = new Map<string, { password: string; rest: string }[]>(), found = new Map<string, number>()
  for (const password of new Set(passwords)) {
    if (!password) continue
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(password)))].map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase()
    const prefix = hash.slice(0, PREFIX)
    byPrefix.set(prefix, [...(byPrefix.get(prefix) ?? []), { password, rest: hash.slice(PREFIX) }])
  }
  const waiting = [...byPrefix]
  const work = async () => {
    for (let next = waiting.pop(); next; next = waiting.pop()) {
      const [prefix, own] = next
      const r = await ask(RANGE + prefix, { headers: { 'Add-Padding': 'true' }, credentials: 'omit', referrerPolicy: 'no-referrer' })
      if (!r.ok) throw new Error(`Have I Been Pwned answered with ${r.status}. Try again later.`)
      const counts = new Map((await r.text()).split('\n').map(l => { const [rest, n] = l.trim().split(':'); return [rest, Number(n)] as const }))
      for (const { password, rest } of own) found.set(password, counts.get(rest) || 0)
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, work))
  return found
}
