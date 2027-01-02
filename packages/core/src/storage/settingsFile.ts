import { db, getKV } from '../database/db'

/*
 * Settings that go with the person: one object in kv, one JSON file in the backup, merged one setting at a time, so a
 * switch flipped here and another flipped elsewhere both stay.
 */

type Flat = Record<string, string>
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
/** One entry per setting, its value as JSON: what the merge compares. An empty object has none; the defaults fill it in. */
export function flatten(v: unknown, at = '', out: Flat = {}): Flat {
  if (isObject(v)) for (const key of Object.keys(v).sort()) flatten(v[key], at ? `${at}\u0000${key}` : key, out)
  else if (at) out[at] = JSON.stringify(v)
  return out
}
function unflatten(flat: Flat): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [path, value] of Object.entries(flat)) {
    const keys = path.split('\u0000')
    let at = out
    for (const key of keys.slice(0, -1)) {
      const inner = at[key], next = isObject(inner) ? inner : {}
      at[key] = next
      at = next
    }
    at[keys.at(-1)!] = JSON.parse(value)
  }
  return out
}
const parse = (text: string | undefined): unknown => { try { return JSON.parse(text || '{}') } catch { return null } }

/** `read` makes whole settings of whatever is stored, filling in the defaults. */
export const settingsFile = <T>(key: string, read: (raw: unknown) => T) => ({
  /** The file for the backup, or null while nothing was changed from the defaults. Sorted, so the same settings are the same text. */
  async file(): Promise<string | null> {
    const raw = await getKV<unknown>(key, null)
    return raw ? `${JSON.stringify(unflatten(flatten(read(raw))), null, 2)}\n` : null
  },
  /**
   * Take in the backup's settings: one changed there wins over the same one here only if this computer left it alone.
   * One that is missing there was taken away, when both had it before. But not one that has a default: DevFlow always
   * writes those, so it comes from a version that doesn't know it.
   */
  async take(text: string, baseText: string | undefined) {
    if (!isObject(parse(text))) return // can’t be read: what is here stays
    const here = flatten(read(await getKV<unknown>(key, {}))), there = flatten(read(parse(text))), base = flatten(read(parse(baseText)))
    const written = flatten(parse(text)), had = baseText ? flatten(parse(baseText)) : {}
    const out: Flat = {}
    for (const k of new Set([...Object.keys(here), ...Object.keys(there)])) {
      const m = here[k], t = there[k], b = base[k]
      const goneThere = t === undefined && had[k] !== undefined && m === b, goneHere = m === undefined && had[k] !== undefined && t === b
      if (goneThere || goneHere) continue
      const v = t === undefined || written[k] === undefined || (m !== undefined && t === b) ? m ?? t : t
      if (v !== undefined) out[k] = v
    }
    await db.kv.put({ key, value: read(unflatten(out)) })
  },
})
