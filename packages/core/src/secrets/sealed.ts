import { pad, seal, unpad, unseal } from './crypto'
import { entrySchema, type Entry } from './entry'
import { mergeEntries } from './merge'
import type { Keys } from './ring'
import { ringOf } from './rings'

/* An entry as it is stored: `1.<ring>.<iv>.<text>`. It opens only as the record it was sealed for. */
const about = (ring: string, record: string) => `entry|1|${ring}|${record}`

export async function sealEntry(keys: Keys, record: string, entry: Entry): Promise<string> {
  return `1.${keys.ring}.${await seal(keys.records[keys.ring], about(keys.ring, record), pad(JSON.stringify(entry)))}`
}
/** Sealed with a key this ring doesn't have: from a device that set a password of its own. */
export class OtherKey extends Error {}

export async function openVersion(keys: Keys, record: string, sealed: string): Promise<Entry> {
  const [v, ring, ...rest] = sealed.split('.')
  if (v !== '1') throw new Error('This entry was made by a newer DevFlow.')
  if (!Object.hasOwn(keys.records, ring)) throw new OtherKey('This entry has another master password.')
  return entrySchema.parse(JSON.parse(unpad(await unseal(keys.records[ring], about(ring, record), rest.join('.')))))
}
/** All copies of one entry as one. More than one when two devices changed it before they knew of each other. */
export async function openEntry(keys: Keys, record: string, versions: readonly string[]): Promise<Entry> {
  const all = await Promise.all(versions.map(v => openVersion(keys, record, v)))
  if (!all.length) throw new Error('This entry is empty.')
  return all.reduce(mergeEntries)
}
/**
 * The copies apart. `mine`: sealed with the key of now. `late`: with one before it. Whoever knows an old master password can
 * make those, so they never go into an entry by themselves. `other`: of a ring these keys don't have.
 */
export function sortVersions(keys: Keys, versions: readonly string[]) {
  const out = { mine: [] as string[], late: [] as string[], other: [] as string[] }
  for (const v of versions) out[ringOf(v) === keys.ring ? 'mine' : Object.hasOwn(keys.records, ringOf(v)) ? 'late' : 'other'].push(v)
  return out
}
