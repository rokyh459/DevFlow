import { db } from './database/db'
import { shows } from './modules/flags'
import type { EntityType, TypeMap } from './model/schemas'

/** Every record of a kind that isn't in Trash; none while the module they belong to is off. For what is shown, not for what keeps the data whole. */
export const liveOf = async <T extends EntityType>(type: T): Promise<TypeMap[T][]> =>
  shows('records', type) ? (await db.entityTable(type).toArray() as TypeMap[T][]).filter(r => !r.deletedAt) : []
