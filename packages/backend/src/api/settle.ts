import { db } from '@devflow/core/database/db'
import { ENTITY_SCHEMAS, type EntityRecord } from '@devflow/core/model/schemas'
import { type Gone, settlePlaces } from '../shared/places'
import { isEntity } from './contract'
import { keyOf, mark, partsOf } from './outbox'

type Obj = Record<string, unknown>
export const parse = (s: string | undefined) => { try { return s ? JSON.parse(s) as Obj : null } catch { return null } }
/** A server may keep a record's fields in another order: read, they are in ours. */
export const canonical = (type: string, record: unknown) =>
  (isEntity(type) ? ENTITY_SCHEMAS[type].safeParse(record).data : undefined) as Obj | undefined

/** What lost its place gets one (shared/places.ts), and that is sent. `gone`: what was deleted there. */
export async function settle(gone: Gone) {
  const all = new Map(gone)
  // Deleted here, and not sent yet.
  for (const { key } of await db.outbox.toArray()) {
    const { type, id } = partsOf(key)
    if (!isEntity(type) || await db.entityTable(type).get(id)) continue
    const was = canonical(type, parse((await db.syncBase.get(key))?.content))
    if (was) all.set(`${type}/${id}`, was as unknown as EntityRecord)
  }
  await mark((await settlePlaces(all)).map(c => keyOf(c.type, c.id)))
}
