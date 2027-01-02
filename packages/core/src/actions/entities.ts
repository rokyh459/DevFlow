import { z } from 'zod'
import { db } from '../database/db'
import { isLive } from '../model/plan'
import { DAY_TYPES, ENTITY_META, ENTITY_TYPES, forAgents, type AnyRecord, type Fields, type Habit, type Project, type Task, type TypeMap } from '../model/schemas'
import { ActionError, defineAction } from './registry'
import { changedRoutine } from '../routine/history'
import './entities/repeat'
import './entities/tasks'
import './entities/links'
import './entities/files'
import './entities/sources'
import './entities/trash'
import './entities/environments'
import { createInput, titleOf, updateInput, FIELD_NAMES } from './entities/shared'
import { beforeCreate, beforeUpdate, nextOf } from './entities/before'
import { moveSubtasks } from './entities/order'
import { dependants, checkRepoFree } from './entities/checks'
import { checkMoneyDelete, checkMoneyRestore } from '../money/check'

for (const type of ENTITY_TYPES) {
  if (DAY_TYPES.includes(type)) continue // only through the routine's own actions
  const { label } = ENTITY_META[type]
  const lower = label.toLowerCase()
  const internal = !forAgents(type)

  defineAction({
    name: `${type}.create`, internal,
    title: `Create ${lower}`,
    description: `Create a ${lower}. Returns the new record.`,
    input: createInput(type),
    async run(ctx, input: Fields) {
      const record = await ctx.create(type, await beforeCreate(type, ctx, input))
      return { result: record, summary: `Added ${lower}${titleOf(type, record)}` }
    },
  })

  defineAction({
    name: `${type}.update`, internal,
    title: `Update ${lower}`,
    description: `Change fields of a ${lower}. Only the fields you pass change.`,
    input: updateInput(type),
    async run(ctx, { id, ...fields }: Fields & { id: string }) {
      const before = await ctx.need(type, id)
      const patch = await beforeUpdate(type, ctx, before, fields)
      const record = await ctx.update(type, id, patch)
      if (type === 'task') await moveSubtasks(ctx, before as Task, record as Task)
      const names = Object.keys(fields)
      const summary = (type === 'task' || type === 'project') && names.length === 1 && (fields.status || fields.customStatus)
        ? `Moved${titleOf(type, record)} to ${fields.status ?? (await ctx.get('status', (record as Task).customStatus!))?.title}`
        : `Changed ${names.map(n => FIELD_NAMES[n] ?? n).join(', ') || 'nothing'} of ${lower}${titleOf(type, record)}`
      return { result: record, summary: type === 'task' ? summary + await nextOf(ctx, before as Task, record as Task) : summary }
    },
  })

  defineAction({
    name: `${type}.delete`, internal,
    title: `Move ${lower} to Trash`,
    description: `Move a ${lower} to Trash${type === 'project' ? ', with everything in it' : type === 'routine' ? ', with its habits' : type === 'task' ? ', with its subtasks and notes' : type === 'status' ? '. What has it goes back to the built-in one it works like' : ''}. It can be restored.`,
    input: z.object({ id: z.string() }).strict(),
    destructive: true,
    async run(ctx, { id }) {
      const record = await ctx.need(type, id)
      await checkMoneyDelete(type, record)
      if (type === 'phase') {
        for (const m of await db.milestones.where('phaseId').equals(id).toArray()) if (isLive(m)) await ctx.update('milestone', m.id, { phaseId: null })
      }
      if (type === 'milestone') {
        for (const t of await db.tasks.where('milestoneId').equals(id).toArray()) if (isLive(t)) await ctx.update('task', t.id, { milestoneId: null })
      }
      if (type === 'status') {
        for (const t of ['task', 'project'] as const) for (const r of await db.entityTable(t).toArray()) if (isLive(r) && (r as Task | Project).customStatus === id) await ctx.update(t, r.id, { customStatus: null })
      }
      for (const [t, child] of await dependants(type, id)) if (isLive((await ctx.get(t, child))!)) await ctx.trash(t, child, ctx.now)
      await ctx.trash(type, id, ctx.now)
      return { result: { id }, summary: `Moved ${lower}${titleOf(type, record)} to Trash` }
    },
  })

  defineAction({
    name: `${type}.restore`, internal,
    title: `Restore ${lower}`,
    description: `Bring a ${lower} back from Trash, with what was trashed along with it.`,
    input: z.object({ id: z.string() }).strict(),
    async run(ctx, { id }) {
      const record: AnyRecord | undefined = await ctx.get(type, id)
      if (!record) throw new ActionError(`There is no ${lower} with id ${id}.`, 'not_found')
      if (!record.deletedAt) throw new ActionError(`That ${lower} isn’t in Trash.`, 'conflict')
      await checkMoneyRestore(type, ctx, record)
      if (type !== 'project' && type !== 'routine' && type !== 'habit' && type !== 'moneyEntry' && record.projectId) await ctx.need('project', record.projectId)
      if (type === 'project' && record.repo) await checkRepoFree(record.repo, id)
      for (const [t, child] of await dependants(type, id)) {
        if ((await ctx.get(t, child))?.deletedAt === record.deletedAt) await ctx.trash(t, child, null)
      }
      await ctx.trash(type, id, null)
      // Its routine is gone: it comes back on its own.
      if (type === 'habit' && record.routineId && !isLive((await ctx.get('routine', record.routineId)) ?? { deletedAt: 'gone' })) await ctx.update('habit', id, await changedRoutine('habit', ctx, record as Habit, { routineId: null }))
      // Its folder is gone: it comes back at the top of the project.
      if ((type === 'note' || type === 'doc') && record.folderId && !isLive((await ctx.get('folder', record.folderId)) ?? { deletedAt: 'gone' })) await ctx.update(type, id, { folderId: null })
      if (type === 'folder' && record.parentId && !isLive((await ctx.get('folder', record.parentId)) ?? { deletedAt: 'gone' })) await ctx.update('folder', id, { parentId: null })
      return { result: { id }, summary: `Restored ${lower}${titleOf(type, record)}` }
    },
  })
}

export type { TypeMap }
