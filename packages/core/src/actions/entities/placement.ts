import { db } from '../../database/db'
import { settleDue } from '../../model/dayBlock'
import { findCycle, isClosed } from '../../model/plan'
import type { Fields, Task } from '../../model/schemas'
import { ActionError, type ActionContext } from '../registry'
import { placeStatus, descendants, nextNumber } from './shared'

/** Checks and fills in what a task's place in the plan implies. Used for both create and update. */
export async function placeTask(ctx: ActionContext, given: Fields, before?: Task) {
  const input: Fields = await placeStatus(ctx, 'task', given)
  const next = { ...(before ?? {}), ...input } as Task
  const patch: Fields = { ...input }

  if (next.parentId) {
    const parent = await ctx.need('task', next.parentId)
    if (before && (parent.id === before.id || (await descendants(before.id)).some(d => d.id === parent.id))) {
      throw new ActionError('A task can’t be a subtask of itself.')
    }
    // A subtask always lives where its parent does.
    if (input.projectId !== undefined && input.projectId !== parent.projectId) throw new ActionError('A subtask has to be in the same project as its parent.')
    patch.projectId = parent.projectId
    patch.milestoneId = parent.milestoneId
  } else if (input.milestoneId) {
    const milestone = await ctx.need('milestone', input.milestoneId)
    if (input.projectId && input.projectId !== milestone.projectId) throw new ActionError('That milestone belongs to another project.')
    patch.projectId = milestone.projectId
  }
  const projectId = patch.projectId !== undefined ? patch.projectId : before?.projectId ?? null
  const project = projectId ? await ctx.need('project', projectId) : null

  // Moving to another project leaves the milestone behind unless a new one was given.
  if (before && projectId !== before.projectId && !patch.milestoneId) patch.milestoneId = null

  // A due time and a part of the day belong to a due day: without one they go too.
  if (!next.dueDate && input.dueTime) throw new ActionError('A due time needs a due date: give dueDate too.')
  if (!next.dueDate && input.dueBlock) throw new ActionError('A part of the day needs a due date: give dueDate too.')
  Object.assign(patch, settleDue(input, before))

  if (input.blockedBy) {
    const ids = [...new Set(input.blockedBy)]
    for (const id of ids) await ctx.need('task', id)
    if (before) {
      const byId = new Map((await db.tasks.toArray()).map(t => [t.id, t]))
      const loop = findCycle(before.id, ids, byId)
      if (loop) throw new ActionError(`Those tasks would wait for each other: ${loop.map(id => byId.get(id)?.title ?? id).join(' → ')}.`)
    }
    patch.blockedBy = ids
  }
  if (project && projectId !== before?.projectId) {
    patch.number = await nextNumber(project)
    if (before?.number && before.projectId) {
      const old = await ctx.get('project', before.projectId)
      if (old) patch.aliases = [...before.aliases, `${old.key}-${before.number}`]
    }
  }
  if (!project && before?.projectId) throw new ActionError('A task that belongs to a project can’t go back to Unsorted. Move it to another project instead.')
  if (input.status !== undefined && input.status !== before?.status) {
    patch.completedAt = input.status === 'Done' ? ctx.now : null
    if (isClosed({ status: next.status })) patch.claim = null
  }
  return patch
}
