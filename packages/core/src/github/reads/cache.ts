import { type GitHub } from '../client'
import { github } from '../token'

export const enc = (path: string) => path.split('/').map(encodeURIComponent).join('/')

/* ── A small cache: the same read twice in a short while is one request, and both wait for it. ── */
const KEEP = 2 * 60_000
const cache = new Map<string, { at: number; value: Promise<unknown> }>()
export function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < KEEP) return hit.value as Promise<T>
  const value = load()
  cache.set(key, { at: Date.now(), value })
  value.catch(() => { if (cache.get(key)?.value === value) cache.delete(key) })
  return value
}
/** After a change on GitHub: what was read about this repo is read again. */
export const forgetRepo = (repo: string) => { for (const k of cache.keys()) if (k.startsWith(`${repo.toLowerCase()}:`)) cache.delete(k) }
export const readKey = (repo: string, ...parts: (string | number | null | undefined)[]) => [repo.toLowerCase(), ...parts.map(p => p ?? '')].join(':')

export const gh = async (client?: GitHub) => client ?? await github()
