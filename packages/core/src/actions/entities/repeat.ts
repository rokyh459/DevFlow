import { isLive } from '../../model/plan'
import type { EntityType, Task } from '../../model/schemas'
import { onUpdate } from '../registry'
import { carry, nextDue, shifted } from '../../model/repeat'
import { idFor } from '../../model/ids'
import { beforeCreate } from './before'

/** A finished task that repeats makes the next one, and hands it the rule: only the newest one goes on. */
onUpdate(async (ctx, type, was, now) => {
  const before = was as Task, after = now as Task
  if (type !== 'task' || before.status === 'Done' || after.status !== 'Done' || !after.repeat || after.deletedAt) return
  const live = async (t: EntityType, id: string | null) => (id && isLive((await ctx.get(t, id)) ?? { deletedAt: 'gone' }) ? id : null)
  const due = nextDue(after.dueDate, after.repeat)
  // Finished on two devices before they hear of each other, it still comes back once.
  const id = idFor(after.id, Date.parse(after.createdAt) + 1), again = !!await ctx.get('task', id)
  const parentId = await live('task', after.parentId)
  const next = await ctx.create('task', await beforeCreate('task', ctx, {
    title: after.title, description: after.description, priority: after.priority, size: after.size, labels: after.labels,
    projectId: after.projectId, parentId, ...(parentId ? {} : { milestoneId: await live('milestone', after.milestoneId) }),
    acceptance: after.acceptance.map(a => ({ ...a, done: false })), dueDate: due, dueTime: after.dueDate ? after.dueTime : null,
    ...(after.dueDate && after.dueBlock ? { dueBlock: after.dueBlock } : {}),
    startDate: after.startDate && after.dueDate ? shifted(after.startDate, after.dueDate, due) : null,
    sourceUrl: after.sourceUrl, order: after.order, repeat: carry(after.repeat, after.dueDate),
  }), again ? undefined : id)
  return ctx.update('task', after.id, { repeat: null, doneFrom: { ...after.doneFrom!, repeat: after.repeat, next: next.id } })
})
