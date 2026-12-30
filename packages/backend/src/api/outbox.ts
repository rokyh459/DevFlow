import type { Journal } from '@devflow/core/actions/registry'
import { newId } from '@devflow/core/model/ids'
import { ENTITY_META, ENTITY_TYPES } from '@devflow/core/model/schemas'
import { db } from '@devflow/core/database/db'
import type { SyncType } from './contract'

/** Which things changed here and aren't on the server yet. Only that they did: what is sent is how they are when it goes. */

export const keyOf = (type: SyncType, id: string) => `${type}:${id}`
export const partsOf = (key: string) => { const at = key.indexOf(':'); return { type: key.slice(0, at) as SyncType, id: key.slice(at + 1) } }
const TYPE_OF: Record<string, SyncType> = { ...Object.fromEntries(ENTITY_TYPES.map(t => [ENTITY_META[t].table, t])), files: 'file', activity: 'activity' }

/** Inside the transaction of the change. Each change gets a new id; what was sent before without an answer is remembered. */
export async function mark(keys: string[]) {
  const all = [...new Set(keys)]
  if (!all.length) return
  const had = await db.outbox.bulkGet(all)
  await db.outbox.bulkPut(all.map((key, i) => ({ key, id: newId(), ...(had[i]?.sent ? { sent: had[i]!.sent } : {}) })))
}
export const journal: Journal = written => mark(written.flatMap(w => (TYPE_OF[w.table] ? [keyOf(TYPE_OF[w.table], w.id)] : [])))

/** Everything here, for a workspace that wasn't on the server before. */
export const markAll = () => db.transaction('rw', [...Object.keys(TYPE_OF).map(t => db.table(t)), db.outbox], async () => {
  for (const [table, type] of Object.entries(TYPE_OF)) await mark((await db.table(table).toCollection().primaryKeys()).map(id => keyOf(type, String(id))))
})
export const anyWaiting = async () => (await db.outbox.count()) > 0
