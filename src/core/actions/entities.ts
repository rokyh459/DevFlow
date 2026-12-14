import { z } from 'zod'
import { db } from '../../database/db'
import { keyFromName, newId, nowIso } from '../model/ids'
import {
  BASE_KEYS, ENTITY_META, ENTITY_SCHEMAS, ENTITY_TYPES, memberSchema, ROLES, workspaceSchema, type EntityType,
} from '../model/schemas'
import { ActionError, defineAction } from './registry'
import { FOCUS_MINUTES, armFocusAlarm, focusEndsAt, focusMinutes } from '../time'

const unwrapDefault = (t: z.ZodType): z.ZodType => (t instanceof z.ZodDefault ? unwrapDefault(t.unwrap() as z.ZodType) : t)

/** Fields an author may set: the schema without DevFlow-managed base fields. */
export const createInput = (type: EntityType) => {
  const omit = Object.fromEntries(BASE_KEYS.map(k => [k, true])) as Record<string, true>
  return (ENTITY_SCHEMAS[type] as z.ZodObject<any>).omit(omit)
}

/** Every field optional and without defaults, so a patch never overwrites what it doesn't mention. */
export const updateInput = (type: EntityType) => {
  const shape = createInput(type).shape as Record<string, z.ZodType>
  const partial = Object.fromEntries(Object.entries(shape).map(([k, v]) => [k, unwrapDefault(v).optional()]))
  return z.object({ id: z.string().describe('Record id (ULID)'), ...partial }).strict()
}

/** ` “Title”` for summaries, or nothing when the record has no title (time entries). */
const titleOf = (type: EntityType, record: Record<string, any>) => {
  const raw = String(record[ENTITY_META[type].titleField] ?? '').split('\n')[0].trim()
  if (!raw) return ''
  return ` “${raw.length > 60 ? `${raw.slice(0, 57)}…` : raw}”`
}

const mentionsIn = (body: string) => [...new Set([...body.matchAll(/(?:^|\s)@([a-zA-Z0-9-]{1,39})/g)].map(m => m[1]))]

for (const type of ENTITY_TYPES) {
  const { label } = ENTITY_META[type]
  const lower = label.toLowerCase()

  defineAction({
    name: `${type}.create`,
    title: `Create ${lower}`,
    description: `Create a ${lower} in the active workspace. Returns the new record.`,
    input: createInput(type),
    role: 'member',
    async run(ctx, input: Record<string, any>) {
      let data = type === 'comment' ? { ...input, mentions: mentionsIn(input.body ?? '') } : input
      if (type === 'task' && input.status === 'Done' && !input.completedAt) data = { ...data, completedAt: nowIso() }
      const record = await ctx.create(type, data)
      return { result: record, summary: `Created ${lower}${titleOf(type, record)}` }
    },
  })

  defineAction({
    name: `${type}.update`,
    title: `Update ${lower}`,
    description: `Change fields of a ${lower}. Only the fields you pass are changed.`,
    input: updateInput(type),
    role: 'member',
    async run(ctx, { id, ...patch }: Record<string, any>) {
      if (type === 'task' && patch.status) {
        const before = await ctx.get('task', id)
        if (before && before.status !== patch.status) patch.completedAt = patch.status === 'Done' ? nowIso() : null
      }
      if (type === 'comment' && patch.body) patch.mentions = mentionsIn(patch.body)
      const record = await ctx.update(type, id, patch)
      const fields = Object.keys(patch).filter(k => k !== 'completedAt').join(', ')
      return { result: record, summary: `Updated ${lower}${titleOf(type, record)} (${fields})` }
    },
  })

  defineAction({
    name: `${type}.delete`,
    title: `Move ${lower} to Trash`,
    description: `Move a ${lower} to Trash. It can be restored with ${type}.restore.`,
    input: z.object({ id: z.string() }),
    role: 'member',
    destructive: true,
    async run(ctx, { id }) {
      const record = await ctx.update(type, id, {})
      await ctx.put(ENTITY_META[type].table, id, { ...record, deletedAt: nowIso() })
      // Subtasks go with their parent.
      if (type === 'task') {
        const children = await db.tasks.where('parentId').equals(id).filter(t => !t.deletedAt).toArray()
        for (const child of children) await ctx.put('tasks', child.id, { ...child, deletedAt: nowIso(), updatedAt: nowIso() })
      }
      return { result: { id }, summary: `Moved ${lower}${titleOf(type, record)} to Trash` }
    },
  })

  defineAction({
    name: `${type}.restore`,
    title: `Restore ${lower}`,
    description: `Bring a ${lower} back from Trash.`,
    input: z.object({ id: z.string() }),
    role: 'member',
    async run(ctx, { id }) {
      const record = await ctx.update(type, id, {})
      await ctx.put(ENTITY_META[type].table, id, { ...record, deletedAt: null })
      return { result: { id }, summary: `Restored ${lower}${titleOf(type, record)}` }
    },
  })
}

defineAction({
  name: 'task.capture',
  title: 'Capture to Inbox',
  description: 'Quickly add a task to the Inbox, optionally with the page it came from.',
  input: z.object({ title: z.string().min(1), sourceUrl: z.string().nullable().optional(), description: z.string().optional() }),
  role: 'member',
  async run(ctx, input) {
    const record = await ctx.create('task', { ...input, title: input.title.slice(0, 300), inbox: true, status: 'Todo' })
    return { result: record, summary: `Captured${titleOf('task', record)} to Inbox` }
  },
})

defineAction({
  name: 'timer.start',
  title: 'Start timer',
  description: 'Start tracking time, optionally on a task. Stops any timer already running. '
    + `A focus session (kind "focus") ends by itself after \`minutes\` (default ${FOCUS_MINUTES}) and notifies you. `
    + 'Starting again on the same task continues its counter; timer.reset starts it from zero.',
  input: z.object({
    taskId: z.string().nullable().optional(), projectId: z.string().nullable().optional(), note: z.string().optional(),
    kind: z.enum(['timer', 'focus']).optional(),
    minutes: z.number().int().min(1).max(480).optional().describe('Length of a focus session'),
  }),
  role: 'member',
  async run(ctx, { minutes, ...input }) {
    const running = await db.timeEntries.where('workspaceId').equals(ctx.workspaceId)
      .filter(e => !e.endAt && !e.deletedAt && e.createdBy === ctx.actor).toArray()
    for (const entry of running) await ctx.update('timeEntry', entry.id, { endAt: nowIso() })
    let projectId = input.projectId ?? null
    if (input.taskId && !projectId) projectId = (await ctx.get('task', input.taskId))?.projectId ?? null
    const kind = input.kind ?? 'timer'
    const entry = await ctx.create('timeEntry', {
      ...input, projectId, startAt: nowIso(), endAt: null, kind, minutes: kind === 'focus' ? minutes ?? FOCUS_MINUTES : null,
    })
    if (kind === 'focus') armFocusAlarm(entry)
    return { result: entry, summary: kind === 'focus' ? `Started ${focusMinutes(entry)} minutes of focus` : 'Started timer' }
  },
})

export { FOCUS_MINUTES }

defineAction({
  name: 'timer.reset',
  title: 'Reset task timer',
  description: 'Set a task’s timer counter back to zero. Tracked time entries are kept (reports still count them); '
    + 'a timer running on the task keeps running from zero.',
  input: z.object({ taskId: z.string() }),
  role: 'member',
  async run(ctx, { taskId }) {
    const task = await ctx.update('task', taskId, { timerResetAt: nowIso() })
    return { result: { taskId }, summary: `Reset the timer of${titleOf('task', task) || ' a task'}` }
  },
})

defineAction({
  name: 'focus.finish',
  title: 'Finish focus sessions that are due',
  description: 'End your focus sessions that have run their planned minutes, at exactly that length. Run automatically.',
  input: z.object({}),
  role: 'member',
  async run(ctx) {
    const due = await db.timeEntries.where('workspaceId').equals(ctx.workspaceId)
      .filter(e => e.kind === 'focus' && !e.endAt && !e.deletedAt && e.createdBy === ctx.actor && Date.now() >= focusEndsAt(e)).toArray()
    for (const entry of due) {
      await ctx.update('timeEntry', entry.id, { endAt: new Date(focusEndsAt(entry)).toISOString() })
    }
    return {
      result: { finished: due.map(e => e.id) },
      summary: due.length ? `Finished a ${focusMinutes(due[0])}-minute focus session` : 'No focus session was due',
    }
  },
})

defineAction({
  name: 'timer.stop',
  title: 'Stop timer',
  description: 'Stop your running timer.',
  input: z.object({}),
  role: 'member',
  async run(ctx) {
    const running = await db.timeEntries.where('workspaceId').equals(ctx.workspaceId)
      .filter(e => !e.endAt && !e.deletedAt && e.createdBy === ctx.actor).toArray()
    if (!running.length) throw new ActionError('No timer is running', 'not_found')
    for (const entry of running) await ctx.update('timeEntry', entry.id, { endAt: nowIso() })
    return { result: { stopped: running.length }, summary: 'Stopped timer' }
  },
})

defineAction({
  name: 'workspace.create',
  title: 'Create workspace',
  description: 'Create a workspace. Each workspace can sync to its own GitHub repo.',
  input: z.object({ name: z.string().min(1), key: workspaceSchema.shape.key.optional(), description: z.string().optional() }),
  role: 'admin',
  global: true,
  async run(ctx, input) {
    const now = nowIso()
    const workspace = workspaceSchema.parse({
      id: newId(), name: input.name, key: input.key ?? keyFromName(input.name), description: input.description ?? '',
      createdAt: now, updatedAt: now,
    })
    await ctx.put('workspaces', workspace.id, workspace)
    return { result: workspace, summary: `Created workspace “${workspace.name}”` }
  },
})

defineAction({
  name: 'workspace.update',
  title: 'Rename workspace',
  description: 'Change the workspace name, key or description.',
  input: z.object({ name: z.string().min(1).optional(), key: workspaceSchema.shape.key.optional(), description: z.string().optional() }),
  role: 'admin',
  async run(ctx, input) {
    const current = await db.workspaces.get(ctx.workspaceId)
    if (!current) throw new ActionError('Workspace not found', 'not_found')
    const next = workspaceSchema.parse({ ...current, ...Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)), updatedAt: nowIso() })
    await ctx.put('workspaces', next.id, next)
    return { result: next, summary: `Updated workspace “${next.name}”` }
  },
})

defineAction({
  name: 'member.set',
  title: 'Set member role',
  description: 'Add a member by GitHub login or change their role (viewer, member, admin).',
  input: z.object({ login: z.string().min(1), role: z.enum(ROLES) }),
  role: 'admin',
  async run(ctx, { login, role }) {
    const key = [ctx.workspaceId, login]
    const current = await db.members.get(key as [string, string])
    const members = await db.members.where('workspaceId').equals(ctx.workspaceId).count()
    // The first member added to a solo workspace must be its owner, or they'd lock themselves out.
    if (!members && ctx.actor && login !== ctx.actor) {
      await ctx.put('members', [ctx.workspaceId, ctx.actor], { workspaceId: ctx.workspaceId, login: ctx.actor, role: 'admin', name: null, avatarUrl: null })
    }
    await ctx.put('members', key, { workspaceId: ctx.workspaceId, login, role, name: current?.name ?? null, avatarUrl: current?.avatarUrl ?? null })
    return { result: { login, role }, summary: `Set @${login} as ${role}` }
  },
})

defineAction({
  name: 'member.remove',
  title: 'Remove member',
  description: 'Remove a member from the workspace.',
  input: z.object({ login: z.string().min(1) }),
  role: 'admin',
  destructive: true,
  async run(ctx, { login }) {
    const admins = await db.members.where('workspaceId').equals(ctx.workspaceId).filter(m => m.role === 'admin').toArray()
    if (admins.length === 1 && admins[0].login === login) throw new ActionError('Cannot remove the last admin', 'conflict')
    await ctx.remove('members', [ctx.workspaceId, login])
    return { result: { login }, summary: `Removed @${login}` }
  },
})

defineAction({
  name: 'conflict.resolve',
  title: 'Resolve sync conflict',
  description: 'Pick which version of a conflicting field to keep: local, remote, or a custom value.',
  input: z.object({ id: z.string(), pick: z.enum(['local', 'remote', 'custom']), value: z.unknown().optional() }),
  role: 'member',
  async run(ctx, { id, pick, value }) {
    const conflict = await db.conflicts.get(id)
    if (!conflict) throw new ActionError('Conflict not found', 'not_found')
    const chosen = pick === 'local' ? conflict.local : pick === 'remote' ? conflict.remote : value
    await ctx.update(conflict.type, conflict.recordId, { [conflict.field]: chosen })
    await db.conflicts.delete(id)
    return { result: { id }, summary: `Resolved conflict on ${conflict.field} (kept ${pick})` }
  },
})

defineAction({
  name: 'rejected.accept',
  title: 'Accept refused repo change',
  description: 'Apply a repo change that sync refused because its author lacked the role. Admins only.',
  input: z.object({ id: z.string() }),
  role: 'admin',
  async run(ctx, { id }) {
    const item = await db.rejected.get(id)
    if (!item || item.workspaceId !== ctx.workspaceId) throw new ActionError('Refused change not found', 'not_found')
    if (item.kind !== 'permission' || !item.entityType || !item.record) {
      throw new ActionError('Only changes refused for permissions can be accepted; fix invalid files in the repo instead.', 'conflict')
    }
    if (item.entityType === 'members') {
      const list = z.array(memberSchema).parse(item.record)
      for (const m of list) await ctx.put('members', [ctx.workspaceId, m.login], { ...m, workspaceId: ctx.workspaceId })
    } else {
      const schema = ENTITY_SCHEMAS[item.entityType]
      const record = schema.parse({ ...(item.record as object), workspaceId: ctx.workspaceId })
      await ctx.put(ENTITY_META[item.entityType].table, record.id, record)
    }
    await db.rejected.delete(id)
    return { result: { id }, summary: `Accepted @${item.author ?? 'unknown'}’s change to ${item.path}` }
  },
})

defineAction({
  name: 'rejected.dismiss',
  title: 'Dismiss refused repo change',
  description: 'Remove an entry from the Rejected changes list without applying it.',
  input: z.object({ id: z.string() }),
  role: 'member',
  async run(ctx, { id }) {
    await ctx.remove('rejected', id)
    return { result: { id }, summary: 'Dismissed a refused repo change' }
  },
})
