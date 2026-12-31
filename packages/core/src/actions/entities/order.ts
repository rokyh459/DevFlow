import { z } from 'zod'
import { db } from '../../database/db'
import { isLive } from '../../model/plan'
import { ENTITY_META, forAgents, type Task } from '../../model/schemas'
import { defineAction, type ActionContext } from '../registry'
import { descendants, nextNumber } from './shared'

/** Subtasks follow their parent to another project or milestone, and notes follow their task. */
export async function moveSubtasks(ctx: ActionContext, before: Task, after: Task) {
  if (before.projectId === after.projectId && before.milestoneId === after.milestoneId) return
  const project = after.projectId ? await ctx.get('project', after.projectId) : null
  const old = before.projectId ? await ctx.get('project', before.projectId) : null
  const below = await descendants(after.id)
  if (before.projectId !== after.projectId) {
    for (const n of await db.notes.where('taskId').anyOf([after.id, ...below.map(t => t.id)]).toArray()) if (isLive(n)) await ctx.update('note', n.id, { projectId: after.projectId, folderId: null })
  }
  for (const child of below) {
    if (!isLive(child)) continue
    const moved = child.projectId !== after.projectId && project
    await ctx.update('task', child.id, {
      projectId: after.projectId, milestoneId: after.milestoneId,
      ...(moved ? { number: await nextNumber(project), aliases: old && child.number ? [...child.aliases, `${old.key}-${child.number}`] : child.aliases } : {}),
    })
  }
}

const reorderInput = z.object({ ids: z.array(z.string()).min(1).describe('Records of one list, in their new order') }).strict()
for (const type of ['project', 'phase', 'milestone', 'task', 'folder', 'doc', 'routine', 'habit'] as const) {
  defineAction({
    name: `${type}.reorder`, internal: !forAgents(type),
    title: `Reorder ${ENTITY_META[type].label.toLowerCase()}s`,
    description: `Put ${ENTITY_META[type].label.toLowerCase()}s of one list in a new order.`,
    input: reorderInput,
    async run(ctx, { ids }) {
      for (const [i, id] of ids.entries()) {
        const row = await ctx.need(type, id)
        if (row.order !== i + 1) await ctx.update(type, id, { order: i + 1 })
      }
      return { summary: `Reordered ${ids.length} ${ENTITY_META[type].label.toLowerCase()}s` }
    },
  })
}
