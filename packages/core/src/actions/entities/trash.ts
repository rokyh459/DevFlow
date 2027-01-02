import { z } from 'zod'
import { db } from '../../database/db'
import { ENTITY_META, ENTITY_TYPES, type AnyRecord } from '../../model/schemas'
import { defineAction } from '../registry'

/** Records in Trash, and what went there together with them. */
async function withTrashed(ids: string[]) {
  const rows = (await Promise.all(ENTITY_TYPES.map(t => db.entityTable(t).filter(r => !!r.deletedAt).toArray()))).flat() as AnyRecord[]
  const at = new Map(rows.map(r => [r.id, r.deletedAt]))
  const out = new Set(ids)
  for (let size = -1; size !== out.size;) {
    size = out.size
    for (const r of rows) if ([r.projectId, r.parentId, r.taskId, r.folderId, r.routineId, r.placeId].some(id => id && out.has(id) && at.get(id) === r.deletedAt)) out.add(r.id)
  }
  return [...out]
}

defineAction({
  name: 'trash.empty',
  title: 'Delete forever',
  description: 'Permanently delete what is in Trash (all of it, or the given records). Undo can still bring it back for a while.',
  input: z.object({ ids: z.array(z.string()).optional() }).strict(),
  destructive: true,
  internal: true,
  async run(ctx, { ids: given }) {
    let n = 0
    const ids = given && await withTrashed(given)
    for (const type of ENTITY_TYPES) {
      const { table } = ENTITY_META[type]
      for (const r of await db.entityTable(type).filter(r => !!r.deletedAt && (!ids || ids.includes(r.id))).toArray()) {
        await ctx.remove(table, r.id)
        if (type === 'doc') await ctx.remove('files', r.id)
        n++
      }
    }
    return { result: { deleted: n }, summary: `Deleted ${n} item${n === 1 ? '' : 's'} forever` }
  },
})
