import { sendRequest } from '../api/client'
import { db, getKV, setKV } from '../database/db'
import type { Place } from '../model/schemas'
import { can } from '../platform/can'

/* Whether the address of a place answers. What was found stays on this device: another one may be able to reach more, or less. */

export interface Check {
  url: string; ok: boolean; at: string
  /** null: no answer at all. */
  status: number | null
  /** Since when it is so. */
  since: string
  /** How often in a row it failed. */
  fails: number
}
export type Checks = Record<string, Check>
const KEY = 'deployments:checks', TIMEOUT = 10_000
/** One failure can be the network here. */
export const FAILS = 2

/** A page that asks to sign in answers; one that isn't there doesn't. */
export const answers = (status: number) => (status >= 200 && status < 400) || status === 401 || status === 403
export const originOf = (url: string) => { const u = new URL(url); return `${u.protocol}//${u.hostname}/*` }
export const allowCheck = (url: string) => chrome.permissions.request({ origins: [originOf(url)] }).catch(() => false)
export const mayCheck = async (url: string) => can('anyHost') && chrome.permissions.contains({ origins: [originOf(url)] }).catch(() => false)

/** Outside the browser the helper asks. When it is the helper that fails, nothing is known of the address (undefined); a server that doesn't answer is named. */
const byHelper = (url: string) => sendRequest({ method: 'GET', url, headers: [], follow: false, timeout: TIMEOUT })
  .then(a => a.status, (e: Error) => (e.message.includes(new URL(url).host) ? null : undefined))

/** The status it answers with. A redirect counts, and isn't followed: where it goes may be a site DevFlow may not ask. */
async function ask(url: string): Promise<number | null | undefined> {
  if (location.protocol !== 'chrome-extension:') return byHelper(url)
  try {
    const res = await fetch(url, { credentials: 'omit', cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT) })
    void res.body?.cancel()
    return res.type === 'opaqueredirect' ? 302 : res.status
  } catch { return null }
}

export const nextCheck = (url: string, status: number | null, before: Check | undefined, at: string): Check => {
  const ok = status !== null && answers(status), was = before?.url === url ? before : undefined
  return { url, ok, status, at, since: was?.ok === ok ? was.since : at, fails: ok ? 0 : (was?.fails ?? 0) + 1 }
}
/** What to say of one that doesn't answer. */
export const checkText = (c: Check) => (c.ok ? 'Answers' : c.status ? `Error ${c.status}` : 'No answer')
export const keptChecks = () => getKV<Checks>(KEY, {})

/** Asks each address that may be asked. Offline there is nothing to learn: what was known stays. */
export async function checkPlaces(places: readonly Place[], send = ask): Promise<Checks> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return keptChecks()
  const asked = (await Promise.all(places.map(async p => (p.url && await mayCheck(p.url) ? [p] : [])))).flat()
  const found = await Promise.all(asked.map(async p => ({ p, status: await send(p.url) })))
  return db.transaction('rw', db.kv, db.places, async () => {
    const at = new Date().toISOString(), now = await keptChecks(), there = new Set(await db.places.toCollection().primaryKeys())
    for (const { p, status } of found) if (status !== undefined) now[p.id] = nextCheck(p.url, status, now[p.id], at)
    const next = Object.fromEntries(Object.entries(now).filter(([id]) => there.has(id)))
    if (found.length) await setKV(KEY, next)
    return next
  })
}
