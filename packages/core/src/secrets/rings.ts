import { z } from 'zod'

/* The keyrings as they are kept and synced (ring.ts opens them). Without its cryptography: the background worker has this, and never opens one. */
const sealed = z.string().regex(/^[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+$/).max(4000)
export const ringSchema = z.object({
  v: z.literal(1), at: z.string(),
  memory: z.number().int(), passes: z.number().int(), salt: z.string().max(100),
  byPassword: sealed, byRecovery: sealed,
  old: z.record(z.string(), sealed).default({}),
})
export type Ring = z.infer<typeof ringSchema>
/** Every ring there is, by id. One that was replaced stays as `gone`, so that another device doesn't bring it back. */
export type Rings = Record<string, Ring | 'gone'>

/** What can't be read is left out: it opens nothing. */
export function readRings(raw: unknown): Rings {
  const out: Rings = {}
  for (const [id, r] of Object.entries(raw && typeof raw === 'object' ? raw : {})) {
    const ring = ringSchema.safeParse(r)
    if (r === 'gone') out[id] = 'gone'
    else if (ring.success) out[id] = ring.data
  }
  return out
}
/** Rings never change, so both sides' are simply put together. */
export function mergeRings(a: Rings, b: Rings): Rings {
  const out: Rings = {}
  for (const id of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) out[id] = a[id] === 'gone' || b[id] === 'gone' ? 'gone' : a[id] ?? b[id]
  return out
}
/** What a file brings, such as an import: only more keys. It never takes away one that is here, or what that sealed could never be opened again. */
export const addRings = (here: Rings, file: Rings): Rings =>
  mergeRings(here, Object.fromEntries(Object.entries(file).filter(([id, ring]) => ring !== 'gone' || !here[id] || here[id] === 'gone')))
/** Those in use, the oldest first. More than one when two devices each set a password before they knew of each other. */
export const liveRings = (rings: Rings) => Object.entries(rings).flatMap(([id, ring]) => (ring === 'gone' ? [] : [{ id, ring }])).sort((a, b) => a.id.localeCompare(b.id))
/** The ring an encrypted entry (sealed.ts) says it is of. */
export const ringOf = (sealed: string) => sealed.split('.')[1]
