import { z } from 'zod'
import type { Entry } from './entry'
import { newRing, openRing } from './ring'
import { ringSchema } from './rings'
import { openVersion, sealEntry } from './sealed'

/** Passwords in a file with a password of its own: the same encryption as here, with a keyring in the file. */
const fileSchema = z.object({ devflow: z.literal('passwords'), v: z.literal(1), id: z.string(), ring: ringSchema, entries: z.array(z.string()).max(20_000) })
export interface Named { id: string; entry: Entry }
const named = (id: string, n: number) => `file|${id}|${n}`

/** Each has its id from here in `stamps`, so that a category finds its entries again. */
export async function sealFile(list: Named[], password: string): Promise<string> {
  const { id, ring, keys } = await newRing(password)
  const entries = await Promise.all(list.map((one, n) => sealEntry(keys, named(id, n), { ...one.entry, stamps: { ...one.entry.stamps, id: one.id } })))
  return JSON.stringify({ devflow: 'passwords', v: 1, id, ring, entries })
}
export function isSealedFile(text: string): boolean {
  try { return fileSchema.safeParse(JSON.parse(text)).success } catch { return false }
}
/** Throws WrongPassword for another password. */
export async function openFile(text: string, password: string): Promise<Named[]> {
  const { id, ring, entries } = fileSchema.parse(JSON.parse(text)), keys = await openRing(id, ring, { password })
  return Promise.all(entries.map(async (sealed, n) => {
    const { stamps: { id: own, ...stamps }, ...entry } = await openVersion(keys, named(id, n), sealed)
    return { id: own ?? String(n), entry: { ...entry, stamps } }
  }))
}
