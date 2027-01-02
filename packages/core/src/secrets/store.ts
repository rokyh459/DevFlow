import type { Change } from '../database/db'
import { db, getKV } from '../database/db'
import { mergeRings, readRings, type Rings } from './rings'

/** The keyrings (rings.ts) in kv, and in the backup as passwords.json. Of no use without the master password. */
export const RINGS_KEY = 'secrets:rings'
export const RINGS_PATH = 'passwords.json'
export const getRings = async (): Promise<Rings> => readRings(await getKV<unknown>(RINGS_KEY, {}))

export async function ringsFile(): Promise<string | null> {
  const rings = await getRings()
  return Object.keys(rings).length ? `${JSON.stringify(mergeRings(rings, {}), null, 2)}\n` : null
}
export async function takeRings(text: string) {
  let there: unknown
  try { there = JSON.parse(text) } catch { return } // damaged there: written again from what is here
  await db.kv.put({ key: RINGS_KEY, value: mergeRings(await getRings(), readRings(there)) })
}

/**
 * What of a change is kept to undo it. An encrypted text never is, or one that was deleted or replaced would stay here,
 * and after a new master password undo would bring back what no key opens. A replaced password is in its entry's history.
 */
export function forUndo(changes: Change[]): Change[] {
  const open = (row: unknown) => { const { versions: _, updatedAt: __, updatedBy: ___, via: ____, ...rest } = (row ?? {}) as Record<string, unknown>; return row ? rest : null }
  return changes.flatMap(c => {
    if (c.table === 'kv' && c.id === RINGS_KEY) return []
    if (c.table !== 'secrets') return [c]
    const before = open(c.before), after = open(c.after)
    return !after || JSON.stringify(before) === JSON.stringify(after) ? [] : [{ ...c, before, after }]
  })
}
