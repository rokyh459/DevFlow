import { ActionError, execute, type ExecuteOptions } from '@devflow/core/actions/registry'
import { db } from '@devflow/core/database/db'
import { newId, nowIso } from '@devflow/core/model/ids'
import type { Secret } from '@devflow/core/model/schemas'
import type { Entry } from '@devflow/core/secrets/entry'
import { changed } from '@devflow/core/secrets/merge'
import type { Keys } from '@devflow/core/secrets/ring'
import { liveRings, ringOf } from '@devflow/core/secrets/rings'
import { openEntry, sealEntry, sortVersions } from '@devflow/core/secrets/sealed'
import { getRings } from '@devflow/core/secrets/store'
import { dueNow, withoutStopped } from './due'
import { keysNow, stop, useLock } from './lock'

export interface Item { id: string; projectId: string | null; updatedAt: string; entry: Entry; /** Its values are of this one, in Passwords. */ from?: Pick<Item, 'id' | 'projectId'> }
/** It can't be opened: it has another master password, or is damaged. */
export interface Closed { id: string; why: 'other' | 'damaged' }
/**
 * Saved with an earlier master password after that was changed: by a device that hadn't heard, or by someone who knows
 * the old one. `now`: the entry without it.
 */
export interface Late { id: string; entry: Entry; now: Entry | null }
export interface Opened { items: Item[]; closed: Closed[]; late: Late[] }

/** What was opened already, until it locks: a list isn't decrypted again for each change to one of it. */
const cache = new Map<string, { sealed: string; entry: Entry }>()
useLock.subscribe(s => { if (!s.keys) cache.clear() })

async function openMine(keys: Keys, id: string, mine: string[]): Promise<Entry> {
  const sealed = mine.join(), had = cache.get(id)
  if (had?.sealed === sealed) return had.entry
  const entry = await openEntry(keys, id, mine)
  if (keysNow() === keys) cache.set(id, { sealed, entry }) // not after it was locked
  return entry
}
export async function openRecords(keys: Keys, records: readonly Secret[]): Promise<Opened> {
  const out: Opened = { items: [], closed: [], late: [] }
  await Promise.all(records.map(async r => {
    const { mine, late, other } = sortVersions(keys, r.versions)
    try {
      const now = mine.length ? await openMine(keys, r.id, mine) : null
      if (now) out.items.push({ id: r.id, projectId: r.projectId, updatedAt: r.updatedAt, entry: now })
      if (late.length) out.late.push({ id: r.id, now, entry: await openEntry(keys, r.id, [...mine, ...late]) })
      if (other.length) out.closed.push({ id: r.id, why: 'other' })
    } catch { out.closed.push({ id: r.id, why: 'damaged' }) }
  }))
  out.items.sort((a, b) => a.entry.title.localeCompare(b.entry.title, undefined, { sensitivity: 'base', numeric: true }) || a.id.localeCompare(b.id))
  return out
}

/** An agent's change, made by the background worker: with keys it borrowed, and in Activity under the agent's name. */
export interface By extends ExecuteOptions { keys: Keys }

/** Not those of a master password that was changed since: what they seal, whoever knows the old one could read. */
async function needKeys(borrowed?: Keys): Promise<Keys> {
  const keys = borrowed ?? keysNow()
  if (keys && liveRings(await getRings()).some(r => r.id === keys.ring)) return keys
  if (keys && !borrowed) await stop()
  throw new ActionError(keys ? 'The master password was changed. Unlock with the new one and save again.' : 'Passwords is locked. Unlock it and save again.')
}
const TRIES = 3
/** What it was made from may change before it is written, by a sync or another page: then it is made again from what is there now. */
async function again<T>(work: () => Promise<T>): Promise<T> {
  for (let n = 1; ; n++) {
    try { return await work() } catch (e) { if (!(e instanceof ActionError && e.code === 'conflict') || n === TRIES) throw e }
  }
}

const optionsOf = (by?: By): ExecuteOptions => (by ? { via: by.via, actor: by.actor, session: by.session } : {})
/** Another `change` for each try. It gets what is saved now, null for a new one, and gives what it should be. */
export async function saveEntry(id: string | null, projectId: string | null, change: (now: Entry | null) => Entry, by?: By): Promise<string> {
  const record = id ?? newId()
  await again(async () => {
    const keys = await needKeys(by?.keys), now = await db.secrets.get(record)
    if (id && (!now || now.deletedAt)) throw new ActionError('This was deleted in the meantime.', 'not_found')
    const { mine, late, other } = sortVersions(keys, now?.versions ?? [])
    if (now && !mine.length) throw new ActionError('This has another master password.')
    const entry = now ? await openMine(keys, record, mine) : null
    // Taken out of both: tidying up is no change, or it would win from a key that was replaced on another device.
    const next = changed(entry && withoutStopped(entry), withoutStopped(change(entry)), nowIso())
    const versions = [await sealEntry(keys, record, next), ...late, ...other]
    await execute('passwords.save', { id: record, projectId, due: dueNow(next), versions, was: now?.versions ?? [] }, optionsOf(by))
  })
  return record
}

/** Many new ones at once. */
export async function addEntries(list: { projectId: string | null; entry: Entry }[]): Promise<string[]> {
  if (!list.length) return []
  const keys = await needKeys(), at = nowIso()
  const entries = await Promise.all(list.map(async ({ projectId, entry }) => {
    const id = newId()
    const next = changed(null, entry, at)
    return { id, projectId, due: dueNow(next), versions: [await sealEntry(keys, id, next)], was: [] }
  }))
  await execute('passwords.saveMany', { entries })
  return entries.map(e => e.id)
}

/** What two devices changed becomes one again. What is in Trash waits until it is back. */
export async function settle(): Promise<number> {
  const keys = await needKeys()
  const loose = (await db.secrets.toArray()).filter(r => !r.deletedAt && sortVersions(keys, r.versions).mine.length > 1)
  const ready = (await Promise.all(loose.map(async r => {
    const again = await resealed(keys, [keys.ring], r)
    return again && { ...again, projectId: r.projectId, due: r.due }
  }))).filter(e => e !== null)
  if (ready.length) await execute('passwords.saveMany', { entries: ready }, { via: 'system' })
  return ready.length
}
/** With the key of now. Only from copies of the rings in `trusted`; the rest stay beside it. Null when there is none, or it doesn't open. */
export async function resealed(keys: Keys, trusted: readonly string[], r: Secret): Promise<{ id: string; versions: string[]; was: string[] } | null> {
  const known = r.versions.filter(v => trusted.includes(ringOf(v))), rest = r.versions.filter(v => !known.includes(v))
  const entry = known.length ? await openEntry(keys, r.id, known).catch(() => null) : null
  return entry && { id: r.id, versions: [await sealEntry(keys, r.id, entry), ...rest], was: r.versions }
}

/** The person says whether a late one (see `Late`) is theirs. Not taken, it goes, and the entry with it when there was nothing else. */
export async function decideLate(id: string, take: boolean): Promise<void> {
  await again(async () => {
    const keys = await needKeys(), now = await db.secrets.get(id)
    if (!now) return
    const { mine, late, other } = sortVersions(keys, now.versions)
    if (!late.length) return
    if (!take && !mine.length) { await execute('secret.delete', { id }); return }
    const entry = await openEntry(keys, id, take ? [...mine, ...late] : mine)
    await execute('passwords.save', { id, projectId: now.projectId, due: now.due, versions: [await sealEntry(keys, id, entry), ...other], was: now.versions })
  })
}
