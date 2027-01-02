import { ENTITY_SCHEMAS, type EntityRecord, type EntityType } from '@devflow/core/model/schemas'

/* Two devices can have different versions of DevFlow. What one doesn't know, it leaves as it is. */

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object'

/** The fields of a file this version has no name for. */
export function unknownFields(type: EntityType, raw: Obj): Obj | null {
  const shape = ENTITY_SCHEMAS[type].shape, out = Object.fromEntries(Object.entries(raw).filter(([k]) => !(k in shape)))
  return Object.keys(out).length ? out : null
}
/** With a field that both had and that is left out now, from a version that doesn't know it: taking one away writes null. */
export function whole(type: EntityType, raw: Obj, base: Obj | null): Obj {
  const shape: Obj = ENTITY_SCHEMAS[type].shape, out = { ...raw }
  for (const [k, field] of Object.entries(shape)) {
    if (k in raw || base?.[k] === undefined) continue
    const { safeParse } = field as { safeParse(v: unknown): { success: boolean; data?: unknown } }
    if (safeParse(null).success || safeParse(undefined).data !== undefined) out[k] = base[k]
  }
  return out
}
/** Nothing in the file was left out of the record, at any depth. */
export function asWritten(raw: unknown, record: unknown): boolean {
  if (!isObj(raw) || !isObj(record)) return true
  return Object.keys(raw).every(k => raw[k] === undefined || (k in record && asWritten(raw[k], (record as EntityRecord & Obj)[k])))
}
