import { z } from 'zod'
import { BASE_KEYS, ENTITY_META, ENTITY_SCHEMAS, KEYED, MANAGED, type Changed, type EntityType } from '../model/schemas'

/*
 * What a change changed, for Activity. Only values that are picked are said (a status, a date, a number, on or off).
 * Of what a person writes, and of links to other records, the summary names the field and that is all.
 */

type Row = Record<string, unknown>
const typeOf = Object.fromEntries(Object.entries(ENTITY_META).map(([type, m]) => [m.table, type as EntityType]))
const MOST = 8, PICKED = /^\d{4}-\d{2}-\d{2}$|^\d{2}:\d{2}$/
/** An order only says where something is in a list, and a colour is seen. */
const APART = new Set(['order', 'color', 'schemaVersion'])

const inner = (t: z.ZodType): z.ZodType => (t instanceof z.ZodDefault || t instanceof z.ZodNullable || t instanceof z.ZodOptional ? inner(t.unwrap() as z.ZodType) : t)
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
/** Undefined for what isn't said. */
function valueOf(v: unknown, picked: boolean): string | null | undefined {
  if (v === null || v === undefined || v === '') return null
  if (typeof v === 'boolean') return v ? 'on' : 'off'
  if (typeof v === 'number') return String(v)
  return typeof v === 'string' && (picked || PICKED.test(v)) ? v : undefined
}

/** Of the one record that was changed; with several, or a new one, the summary says it all. */
export function changedIn(changes: readonly { table: string; before: unknown; after: unknown }[]): Changed[] {
  const records = changes.filter(c => typeOf[c.table]), only = records[0]
  if (records.length !== 1 || !only.before || !only.after) return []
  const type = typeOf[only.table], before = only.before as Row, after = only.after as Row, shape = (ENTITY_SCHEMAS[type] as z.ZodObject).shape as Record<string, z.ZodType>
  const left = new Set<string>([...BASE_KEYS, ...(MANAGED[type] ?? []), ...KEYED, ...APART]), out: Changed[] = []
  for (const field of Object.keys(shape)) {
    if (left.has(field) || same(before[field], after[field])) continue
    const picked = inner(shape[field]) instanceof z.ZodEnum, from = valueOf(before[field], picked), to = valueOf(after[field], picked)
    if (from !== undefined && to !== undefined && from !== to) out.push({ field, from, to })
  }
  return out.slice(0, MOST)
}
