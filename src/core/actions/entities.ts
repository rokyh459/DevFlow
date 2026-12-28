import { BUILT_IN, type StatusOf } from '../model/status'
import { z } from 'zod'
import { db } from '../../database/db'
import { keyFromName, uniqueKey } from '../model/ids'
import { findCycle, isClosed, isLive } from '../model/plan'
import {
  BASE_KEYS, DAY_TYPES, ENTITY_META, ENTITY_SCHEMAS, ENTITY_TYPES, forAgents, MANAGED, PRIORITY, SIZE, googleRefSchema, linkSchema, writtenFile, type GoogleRef, type EntityType, type Project, type Status, type Task, type TypeMap,
} from '../model/schemas'
import { bytesToBase64 } from '../github/client'
import { checkDoc } from '../docs/validate'
import { ActionError, defineAction, onUpdate, type ActionContext } from './registry'
import { captureParts } from '../model/capture'
import { carry, nextDue, shifted } from '../model/repeat'
import { base64Size, fileFields, fileOf } from './localFile'
import { changedRoutine, newRoutine } from '../routine/history'

const unwrapDefault = (t: z.ZodType): z.ZodType => (t instanceof z.ZodDefault ? unwrapDefault(t.unwrap() as z.ZodType) : t)

/** Fields an author may set: the schema without what DevFlow manages. Unknown fields are refused, not ignored. */
export const createInput = (type: EntityType): z.ZodObject<any> => {
  const omit = Object.fromEntries([...BASE_KEYS, ...(MANAGED[type] ?? [])].map(k => [k, true])) as Record<string, true>
  const shape = (ENTITY_SCHEMAS[type] as z.ZodObject<any>).omit(omit)
  return (type === 'project' ? shape.extend({ key: ENTITY_SCHEMAS.project.shape.key.optional() }) : shape).strict()
}

/** Every field optional and without defaults, so a patch never overwrites what it doesn't mention. */
export const updateInput = (type: EntityType) => {
  const shape = createInput(type).shape as Record<string, z.ZodType>
  const partial = Object.fromEntries(Object.entries(shape).map(([k, v]) => [k, unwrapDefault(v).optional()]))
  return z.object({ id: z.string().describe('Record id'), ...partial }).strict()
}

export const quoted = (title: string) => {
  const line = title.split('\n')[0].trim()
  return line ? ` “${line.length > 60 ? `${line.slice(0, 57)}…` : line}”` : ''
}
const titleOf = (type: EntityType, record: Record<string, any>) => quoted(String(record[ENTITY_META[type].titleField] ?? ''))

/** Next free task number in a project. Looks at trashed tasks and old keys too, so a number is never reused. */
export async function nextNumber(project: Pick<Project, 'id' | 'key'>) {
  let max = 0
  await db.tasks.each(t => {
    if (t.projectId === project.id && t.number) max = Math.max(max, t.number)
    for (const a of t.aliases) {
      const n = a.startsWith(`${project.key}-`) ? Number(a.slice(project.key.length + 1)) : 0
      if (n) max = Math.max(max, n)
    }
  })
  return max + 1
}

export const nextOrder = async (type: EntityType, where: (r: any) => boolean) => {
  let max = 0
  await db.entityTable(type).each((r: any) => { if (where(r)) max = Math.max(max, r.order ?? 0) })
  return max + 1
}

const descendants = async (id: string) => {
  const out: Task[] = []
  const walk = async (parent: string) => {
    for (const t of await db.tasks.where('parentId').equals(parent).toArray()) {
      if (out.some(o => o.id === t.id)) continue
      out.push(t)
      await walk(t.id)
    }
  }
  await walk(id)
  return out
}

/** One of the person's own statuses, given by id or by name, with the built-in one it works like. Choosing a built-in one leaves it. */
async function placeStatus(ctx: ActionContext, of: StatusOf, input: Record<string, any>) {
  if (!input.customStatus) return input.status === undefined ? input : { ...input, customStatus: null }
  const mine = (await db.statuses.toArray()).filter(s => isLive(s) && s.for === of)
  const name = String(input.customStatus).trim().toLowerCase()
  const found = mine.find(s => s.id === input.customStatus) ?? mine.find(s => s.title.toLowerCase() === name)
  if (!found) throw new ActionError(`There is no ${of} status “${input.customStatus}”. ${mine.length ? `There is: ${mine.map(s => s.title).join(', ')}.` : 'None were added yet; use the built-in ones.'}`, 'not_found')
  if (input.status !== undefined && input.status !== found.base) throw new ActionError(`“${found.title}” works like ${found.base}, not ${input.status}. Pass one of the two.`)
  return { ...input, customStatus: found.id, status: found.base }
}

async function checkStatus(input: Record<string, any>, before?: Status) {
  const next = { for: 'task', ...before, ...input } as Status
  if (before && (next.for !== before.for || next.base !== before.base)) throw new ActionError('What a status works like can’t change, because things already have it. Add a new one instead.')
  if (!BUILT_IN[next.for].includes(next.base)) throw new ActionError(`A ${next.for} status works like one of these: ${BUILT_IN[next.for].join(', ')}.`)
  const name = next.title.trim().toLowerCase()
  const others = (await db.statuses.toArray()).filter(s => isLive(s) && s.for === next.for && s.id !== before?.id)
  if ([...BUILT_IN[next.for], ...others.map(s => s.title)].some(t => t.toLowerCase() === name)) throw new ActionError(`There is already a status called “${next.title.trim()}”.`)
}

/** Checks and fills in what a task's place in the plan implies. Used for both create and update. */
async function placeTask(ctx: ActionContext, given: Record<string, any>, before?: Task) {
  const input: Record<string, any> = await placeStatus(ctx, 'task', given)
  const next = { ...(before ?? {}), ...input } as Task
  const patch: Record<string, any> = { ...input }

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

  // A due time belongs to a due day: without one it goes too.
  if (!next.dueDate && next.dueTime) {
    if (input.dueTime) throw new ActionError('A due time needs a due date: give dueDate too.')
    patch.dueTime = null
  }

  if (input.blockedBy) {
    const ids = [...new Set(input.blockedBy as string[])]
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
    if (isClosed({ status: input.status })) patch.claim = null
  }
  return patch
}

/** A finished task that repeats makes the next one, and hands it the rule: only the newest one goes on. */
onUpdate(async (ctx, type, before: Task, after: Task) => {
  if (type !== 'task' || before.status === 'Done' || after.status !== 'Done' || !after.repeat || after.deletedAt) return
  const live = async (t: EntityType, id: string | null) => (id && isLive((await ctx.get(t, id)) ?? { deletedAt: 'gone' }) ? id : null)
  const due = nextDue(after.dueDate, after.repeat)
  const parentId = await live('task', after.parentId)
  const next = await ctx.create('task', await beforeCreate('task', ctx, {
    title: after.title, description: after.description, priority: after.priority, size: after.size, labels: after.labels,
    projectId: after.projectId, parentId, ...(parentId ? {} : { milestoneId: await live('milestone', after.milestoneId) }),
    acceptance: after.acceptance.map(a => ({ ...a, done: false })), dueDate: due, dueTime: after.dueDate ? after.dueTime : null,
    startDate: after.startDate && after.dueDate ? shifted(after.startDate, after.dueDate, due) : null,
    sourceUrl: after.sourceUrl, order: after.order, repeat: carry(after.repeat, after.dueDate),
  }))
  return ctx.update('task', after.id, { repeat: null, doneFrom: { ...after.doneFrom!, repeat: after.repeat, next: next.id } })
})

const dayText = (day: string) => new Date(`${day}T00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
/** For the message after finishing a task that repeats. */
async function nextOf(ctx: ActionContext, before: Task, after: Task) {
  const id = before.status !== 'Done' && after.status === 'Done' ? after.doneFrom?.next : undefined
  const next = id ? await ctx.get('task', id) : undefined
  return next?.dueDate ? `. The next one is due ${dayText(next.dueDate)}` : ''
}

export async function beforeCreate(type: EntityType, ctx: ActionContext, input: Record<string, any>): Promise<Record<string, any>> {
  if (type === 'project') {
    const taken = (await db.projects.toArray()).map(p => p.key)
    if (input.key && taken.includes(input.key)) throw new ActionError(`The key ${input.key} is already used by another project (or one in Trash).`)
    await checkRepoFree(input.repo)
    input = await placeStatus(ctx, 'project', input)
    return { ...input, repoSince: input.repo ? ctx.now : null, key: input.key ?? uniqueKey(keyFromName(input.name), taken), order: input.order || await nextOrder('project', () => true) }
  }
  if (type === 'task') {
    const placed = await placeTask(ctx, input)
    return { ...placed, order: input.order || await nextOrder('task', t => t.projectId === (placed.projectId ?? null)) }
  }
  if (type === 'status') { await checkStatus(input); return { ...input, order: input.order || await nextOrder('status', s => s.for === (input.for ?? 'task')) } }
  if (input.projectId) await ctx.need('project', input.projectId)
  if (type === 'routine' || type === 'habit') return { ...await newRoutine(type, ctx, input), order: input.order || await nextOrder(type, r => type === 'routine' || r.routineId === (input.routineId ?? null)) }
  if (type === 'phase') return { ...input, order: input.order || await nextOrder('phase', p => p.projectId === input.projectId) }
  if (type === 'milestone') {
    if (input.phaseId) await checkPhase(ctx, input.phaseId, input.projectId)
    return { ...input, order: input.order || await nextOrder('milestone', m => m.projectId === input.projectId) }
  }
  if (type === 'folder') {
    if (input.parentId) await checkFolder(ctx, input.parentId, input.projectId)
    await checkFolderName(input.name, input.projectId, input.parentId ?? null)
    return { ...input, order: input.order || await nextOrder('folder', f => f.projectId === input.projectId && f.parentId === (input.parentId ?? null)) }
  }
  if (type === 'request' || type === 'collection') {
    const up = type === 'request' ? 'collectionId' : 'parentId'
    if (input[up]) await ctx.need('collection', input[up])
    // Folders and requests are in one order: a run goes through them as they are listed.
    const place = input[up] ?? null
    return { ...input, order: input.order || Math.max(await nextOrder('request', r => (r.collectionId ?? null) === place), await nextOrder('collection', c => (c.parentId ?? null) === place)) }
  }
  if ((type === 'note' || type === 'doc') && input.folderId) await checkFolder(ctx, input.folderId, input.projectId ?? null)
  if (type === 'note') await checkNoteTask(ctx, input.taskId, input.projectId)
  if (type === 'doc') {
    if (input.format === 'file') throw new ActionError('Use doc.attach to add a file.')
    checkDoc(input as any)
    return { ...input, order: input.order || await nextOrder('doc', d => d.projectId === input.projectId) }
  }
  return input
}

export async function beforeUpdate(type: EntityType, ctx: ActionContext, before: any, patch: Record<string, any>): Promise<Record<string, any>> {
  if (type === 'task') return placeTask(ctx, patch, before)
  if (type === 'status') { await checkStatus(patch, before); return patch }
  if (type === 'project') patch = await placeStatus(ctx, 'project', patch)
  if (type === 'routine' || type === 'habit') {
    if (patch.projectId && patch.projectId !== before.projectId) await ctx.need('project', patch.projectId)
    if (type === 'habit' && patch.routineId !== undefined && patch.routineId !== before.routineId && patch.order === undefined) patch = { ...patch, order: await nextOrder('habit', h => h.routineId === patch.routineId) }
    return changedRoutine(type, ctx, before, patch)
  }
  if (type === 'folder') {
    if (patch.projectId !== undefined && patch.projectId !== before.projectId) throw new ActionError('A folder can’t move to another project.')
    if (patch.parentId) {
      await checkFolder(ctx, patch.parentId, before.projectId)
      if ((await folderTree(before.id)).includes(patch.parentId)) throw new ActionError('A folder can’t go inside itself.')
    }
    // Only when it gets another name or place: two that already share a name can still be changed otherwise.
    const name = patch.name ?? before.name, parentId = patch.parentId !== undefined ? patch.parentId : before.parentId
    if (name !== before.name || parentId !== before.parentId) await checkFolderName(name, before.projectId, parentId, before.id)
    if (patch.parentId !== undefined && patch.parentId !== before.parentId) patch = { ...patch, order: await nextOrder('folder', f => f.projectId === before.projectId && f.parentId === patch.parentId) }
    return patch
  }
  if ((type === 'note' || type === 'doc') && patch.projectId !== undefined && patch.projectId !== before.projectId && patch.folderId === undefined) patch = { ...patch, folderId: null }
  if ((type === 'note' || type === 'doc') && patch.folderId) await checkFolder(ctx, patch.folderId, patch.projectId !== undefined ? patch.projectId : before.projectId)
  // A file moved into a folder by hand belongs there: listed in it, and no longer one that goes when its text lets it go.
  if (type === 'doc' && before.file && patch.folderId !== undefined && (patch.folderId !== (before.folderId ?? null) || !before.file.listed)) {
    const { embed: _e, ...file } = before.file
    patch = { ...patch, file: { ...file, listed: true } }
  }
  if (type !== 'snippet' && type !== 'request' && type !== 'collection' && type !== 'project' && patch.projectId !== undefined && patch.projectId !== before.projectId) {
    const { label } = ENTITY_META[type]
    // Notes and docs outside a project can be put in one. A note on a task goes where the task goes.
    if (before.projectId !== null) throw new ActionError(`A ${label.toLowerCase()} can’t move to another project.`)
    if (type === 'note' && before.taskId) throw new ActionError('This note belongs to a task. Put the task in the project and the note goes along.')
    await ctx.need('project', patch.projectId)
    if (type === 'doc') patch = { ...patch, order: await nextOrder('doc', d => d.projectId === patch.projectId) }
  }
  if (type === 'project') {
    if (patch.key && patch.key !== before.key) throw new ActionError('A project’s key can’t change: branches and PRs already refer to it.')
    if (patch.repo !== undefined && patch.repo !== before.repo) {
      await checkRepoFree(patch.repo, before.id)
      return { ...patch, repoSince: patch.repo ? ctx.now : null }
    }
  }
  if ((type === 'snippet' || type === 'request' || type === 'collection') && patch.projectId) await ctx.need('project', patch.projectId)
  if (type === 'request' && patch.collectionId) await ctx.need('collection', patch.collectionId)
  if (type === 'collection' && patch.parentId) {
    await ctx.need('collection', patch.parentId)
    if ((await collectionTree(before.id)).includes(patch.parentId)) throw new ActionError('A folder can’t go inside itself.')
  }
  if (type === 'milestone' && patch.phaseId) await checkPhase(ctx, patch.phaseId, before.projectId)
  if (type === 'note' && patch.taskId) await checkNoteTask(ctx, patch.taskId, before.projectId)
  if (type === 'doc' && before.file?.written && patch.body !== undefined) throw new ActionError('This doc is kept in Google Drive. The person has to move it back into DevFlow before its text can change here.')
  if (type === 'doc' && (patch.body !== undefined || patch.template !== undefined || patch.format !== undefined)) {
    if (patch.format && patch.format !== before.format) throw new ActionError('A doc’s format can’t change. Create a new doc in the other format.')
    if (before.format !== 'file') checkDoc({ ...before, ...patch })
  }
  return patch
}

async function checkRepoFree(repo: string | null | undefined, projectId?: string) {
  if (!repo) return
  const other = (await db.projects.toArray()).find(p => isLive(p) && p.id !== projectId && p.repo?.toLowerCase() === repo.toLowerCase())
  if (other) throw new ActionError(`${repo} is already connected to “${other.name}”.`)
}
async function checkPhase(ctx: ActionContext, phaseId: string, projectId: string) {
  if ((await ctx.need('phase', phaseId)).projectId !== projectId) throw new ActionError('That phase belongs to another project.')
}
async function checkFolder(ctx: ActionContext, folderId: string, projectId: string | null) {
  if (!projectId) throw new ActionError('Only what is in a project can be in a folder. Put it in the project first.')
  if ((await ctx.need('folder', folderId)).projectId !== projectId) throw new ActionError('That folder belongs to another project.')
}
/** Folders side by side have different names, whatever their capitals. */
async function checkFolderName(name: string, projectId: string, parentId: string | null, self?: string) {
  const same = (a: string) => a.trim().toLowerCase() === name.trim().toLowerCase()
  const taken = (await db.folders.where('projectId').equals(projectId).toArray()).find(f => f.id !== self && isLive(f) && (f.parentId ?? null) === parentId && same(f.name))
  if (taken) throw new ActionError(`There is already a folder called “${taken.name}” here.`, 'conflict')
}
/** A folder and every folder below it, by id. */
export async function folderTree(id: string): Promise<string[]> {
  const out = [id]
  for (let i = 0; i < out.length; i++) for (const f of await db.folders.where('parentId').equals(out[i]).toArray()) if (!out.includes(f.id)) out.push(f.id)
  return out
}
/** The same for the API page's. */
async function collectionTree(id: string): Promise<string[]> {
  const out = [id]
  for (let i = 0; i < out.length; i++) for (const c of await db.collections.where('parentId').equals(out[i]).toArray()) if (!out.includes(c.id)) out.push(c.id)
  return out
}
async function checkNoteTask(ctx: ActionContext, taskId: string | null | undefined, projectId: string | null) {
  if (taskId && (await ctx.need('task', taskId)).projectId !== projectId) throw new ActionError('That task belongs to another project.')
}

/** Everything that goes to Trash with a record. */
async function dependants(type: EntityType, id: string): Promise<[EntityType, string][]> {
  if (type === 'project') {
    const out: [EntityType, string][] = []
    for (const t of ['phase', 'milestone', 'task', 'folder', 'note', 'doc', 'snippet', 'request', 'collection'] as const) {
      for (const r of await db.entityTable(t).where('projectId').equals(id).toArray()) out.push([t, r.id])
    }
    return out
  }
  if (type === 'folder') {
    const tree = await folderTree(id)
    const out: [EntityType, string][] = tree.slice(1).map(f => ['folder', f])
    for (const t of ['note', 'doc'] as const) for (const r of await db.entityTable(t).where('folderId').anyOf(tree).toArray()) out.push([t, r.id])
    return out
  }
  if (type === 'collection') {
    const tree = await collectionTree(id)
    return [...tree.slice(1).map(c => ['collection', c] as [EntityType, string]), ...(await db.requests.where('collectionId').anyOf(tree).toArray()).map(r => ['request', r.id] as [EntityType, string])]
  }
  if (type === 'routine') return (await db.habits.where('routineId').equals(id).toArray()).map(h => ['habit', h.id] as [EntityType, string])
  if (type === 'task') {
    const tasks = await descendants(id)
    const notes = await db.notes.where('taskId').anyOf([id, ...tasks.map(t => t.id)]).toArray()
    return [...tasks.map(t => ['task', t.id] as [EntityType, string]), ...notes.map(n => ['note', n.id] as [EntityType, string])]
  }
  return []
}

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
    async run(ctx, input: Record<string, any>) {
      const record = await ctx.create(type, await beforeCreate(type, ctx, input))
      return { result: record, summary: `Added ${lower}${titleOf(type, record)}` }
    },
  })

  defineAction({
    name: `${type}.update`, internal,
    title: `Update ${lower}`,
    description: `Change fields of a ${lower}. Only the fields you pass change.`,
    input: updateInput(type),
    async run(ctx, { id, ...fields }: Record<string, any>) {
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
      const record: any = await ctx.get(type, id)
      if (!record) throw new ActionError(`There is no ${lower} with id ${id}.`, 'not_found')
      if (!record.deletedAt) throw new ActionError(`That ${lower} isn’t in Trash.`, 'conflict')
      if (type !== 'project' && type !== 'routine' && type !== 'habit' && record.projectId) await ctx.need('project', record.projectId)
      if (type === 'project' && record.repo) await checkRepoFree(record.repo, id)
      for (const [t, child] of await dependants(type, id)) {
        if ((await ctx.get(t, child))?.deletedAt === record.deletedAt) await ctx.trash(t, child, null)
      }
      await ctx.trash(type, id, null)
      // Its routine is gone: it comes back on its own.
      if (type === 'habit' && record.routineId && !isLive((await ctx.get('routine', record.routineId)) ?? { deletedAt: 'gone' })) await ctx.update('habit', id, await changedRoutine('habit', ctx, record, { routineId: null }))
      // Its folder is gone: it comes back at the top of the project.
      if ((type === 'note' || type === 'doc') && record.folderId && !isLive((await ctx.get('folder', record.folderId)) ?? { deletedAt: 'gone' })) await ctx.update(type, id, { folderId: null })
      if (type === 'folder' && record.parentId && !isLive((await ctx.get('folder', record.parentId)) ?? { deletedAt: 'gone' })) await ctx.update('folder', id, { parentId: null })
      return { result: { id }, summary: `Restored ${lower}${titleOf(type, record)}` }
    },
  })
}

const FIELD_NAMES: Record<string, string> = {
  routineId: 'routine', part: 'part of the day', minutes: 'length', remind: 'reminder', checkedBy: 'how it is checked off', endDate: 'last day',
  customStatus: 'status',
  projectId: 'project', folderId: 'folder', milestoneId: 'milestone', parentId: 'parent', phaseId: 'phase', taskId: 'task', blockedBy: 'dependencies',
  dueDate: 'due date', dueTime: 'due time', startDate: 'start date', targetDate: 'target date', finishLine: 'finish line', acceptance: 'acceptance list', body: 'text',
}

/** Subtasks follow their parent to another project or milestone, and notes follow their task. */
async function moveSubtasks(ctx: ActionContext, before: Task, after: Task) {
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

defineAction({
  name: 'task.capture',
  title: 'Capture to Unsorted',
  description: 'Quickly keep a thought or a web page in Unsorted, to sort into a project later.',
  input: z.object({ title: z.string().trim().min(1), sourceUrl: z.string().nullable().optional(), description: z.string().optional() }).strict(),
  async run(ctx, input) {
    // Too long for a title: the whole text is kept as the description.
    const { title, description } = input.title.length > 300 || input.title.includes('\n') ? captureParts(input.title) : { title: input.title, description: undefined }
    const record = await ctx.create('task', { ...input, title, description: [description, input.description].filter(Boolean).join('\n\n') })
    return { result: record, summary: `Added${quoted(record.title)} to Unsorted` }
  },
})

defineAction({
  name: 'task.reopen',
  title: 'Reopen a task',
  description: 'Put a finished task back to the status it had before it was finished.',
  input: z.object({ id: z.string() }).strict(),
  internal: true, // agents set the status they mean
  async run(ctx, { id }) {
    const task = await ctx.need('task', id)
    if (!isClosed(task)) return { result: task, summary: 'Already open' }
    const was = task.doneFrom
    const status = was && !isClosed(was) ? was.status : 'Todo'
    const own = was?.customStatus ? await ctx.get('status', was.customStatus) : undefined
    const customStatus = own && isLive(own) && own.base === status ? own.id : null
    // The one that came after it goes again, as long as nobody has touched it; the rule comes back with it.
    const next = was?.next ? await ctx.get('task', was.next) : undefined
    const untouched = !!next && isLive(next) && next.updatedAt === next.createdAt && !(await dependants('task', next.id)).length
    if (untouched) await ctx.trash('task', next.id, ctx.now)
    const record = await ctx.update('task', id, { status, customStatus, completedAt: null, ...(untouched && was?.repeat ? { repeat: was.repeat } : {}) })
    return { result: record, summary: `Reopened${quoted(record.title)}` }
  },
})

defineAction({
  name: 'task.link',
  title: 'Link a task to GitHub',
  description: 'Link a task to an issue, pull request, branch or commit. PRs and branches that mention the task’s key link themselves.',
  input: z.object({ id: z.string(), link: linkSchema }).strict(),
  async run(ctx, { id, link }) {
    const task = await ctx.need('task', id)
    if (task.links.some(l => sameLink(l, link))) return { result: task, summary: 'Already linked' }
    const record = await ctx.update('task', id, { links: [...task.links, link] })
    return { result: record, summary: `Linked${quoted(task.title)} to ${linkLabel(link)}` }
  },
})

defineAction({
  name: 'task.unlink',
  title: 'Remove a GitHub link',
  description: 'Remove a link between a task and something on GitHub. Nothing on GitHub changes.',
  input: z.object({ id: z.string(), link: linkSchema }).strict(),
  async run(ctx, { id, link }) {
    const task = await ctx.need('task', id)
    const record = await ctx.update('task', id, { links: task.links.filter(l => !sameLink(l, link)) })
    return { result: record, summary: `Removed the link from${quoted(task.title)} to ${linkLabel(link)}` }
  },
})

const REF_NAME = { mail: 'an email', event: 'an event', file: 'a Drive file' } as const
export const sameRef = (a: Pick<GoogleRef, 'kind' | 'id'>, b: Pick<GoogleRef, 'kind' | 'id'>) => a.kind === b.kind && a.id === b.id
const LINKS_GOOGLE = {
  task: { what: 'a task', also: '' },
  note: { what: 'a note', also: ' Notes taken in a meeting or about an email carry it, so the event or email shows them.' },
  project: { what: 'a project', also: ' A conversation or event can be in several projects; each shows it among its mail or meetings.' },
} as const
for (const type of ['task', 'note', 'project'] as const) {
  const { what, also } = LINKS_GOOGLE[type]
  defineAction({
    name: `${type}.google.link`,
    title: `Link ${what} to Google`,
    description: `Link ${what} to a Gmail conversation (threadId), a Calendar event (eventId with calendarId) or a Drive file (fileId). The title is kept with the link so it reads well anywhere; nothing in Google changes.${also}`,
    input: z.object({ id: z.string(), ref: googleRefSchema }).strict(),
    async run(ctx, { id, ref }) {
      const record = await ctx.need(type, id) as { google?: GoogleRef[] }
      const name = titleOf(type, record as never)
      if (ref.kind === 'event' && !ref.calendarId) throw new ActionError('An event needs its calendarId.')
      const list = record.google ?? []
      if (list.some(r => sameRef(r, ref))) return { result: record, summary: 'Already linked' }
      const next = await ctx.update(type, id, { google: [...list, ref] } as never)
      return { result: next, summary: `Linked${name} to ${REF_NAME[ref.kind]}${quoted(ref.title)}` }
    },
  })
  defineAction({
    name: `${type}.google.unlink`,
    title: 'Remove a Google link',
    description: `Remove a link between ${what} and a Gmail conversation, event or Drive file. Nothing in Google changes.`,
    input: z.object({ id: z.string(), ref: googleRefSchema.pick({ kind: true, id: true }) }).strict(),
    async run(ctx, { id, ref }) {
      const record = await ctx.need(type, id) as { google?: GoogleRef[] }
      const list = record.google ?? []
      const gone = list.find(r => sameRef(r, ref))
      const next = await ctx.update(type, id, { google: list.filter(r => !sameRef(r, ref)) } as never)
      return { result: next, summary: `Removed the link from${titleOf(type, record as never)} to ${REF_NAME[ref.kind]}${gone ? quoted(gone.title) : ''}` }
    },
  })
}

export const sameLink = (a: TaskLinkLike, b: TaskLinkLike) => a.kind === b.kind && a.ref === b.ref && a.repo.toLowerCase() === b.repo.toLowerCase()
type TaskLinkLike = z.infer<typeof linkSchema>
export const linkLabel = (l: TaskLinkLike) =>
  l.kind === 'branch' ? l.ref : l.kind === 'commit' ? l.ref.slice(0, 7) : `${l.kind === 'pr' ? 'PR' : 'issue'} #${l.ref}`

defineAction({
  name: 'milestone.complete',
  title: 'Finish or reopen a milestone',
  description: 'Mark a milestone as finished once its finish line is reached, or reopen it.',
  input: z.object({ id: z.string(), done: z.boolean().default(true) }).strict(),
  async run(ctx, { id, done }) {
    const m = await ctx.update('milestone', id, { completedAt: done ? ctx.now : null })
    return { result: m, summary: `${done ? 'Finished' : 'Reopened'} milestone${quoted(m.title)}` }
  },
})

/** What goes to the GitHub backup. A file kept in Google Drive may be as big as media: only a copy stays on this computer. */
export const MAX_FILE_BYTES = 5 * 1024 * 1024
/** Audio and video, already compressed on this device (core/media/compress.ts), may be bigger. */
export const MAX_MEDIA_BYTES = 20 * 1024 * 1024
defineAction({
  name: 'doc.attach',
  title: 'Attach a file',
  description: 'Add a file (image, PDF, CSV, JSON, text, audio, video) to a project’s docs, up to 5 MB (audio, video and with store "drive" up to 20 MB; compress media first). Give localPath for a file on this computer, or data (base64) with name and mime. Leave projectId out to keep it in Unsorted.',
  input: z.object({
    projectId: z.string().nullable().default(null), folderId: z.string().nullable().default(null).describe('A folder of the project to put it in'), ...fileFields, mime: z.string().default('application/octet-stream'),
    store: z.enum(['github', 'drive', 'photos']).optional().describe('Left out: kept in the GitHub backup'),
    driveId: z.string().optional().describe('With store "drive": the Google Drive file it was uploaded as (DevFlow uploads it first)'),
    photosId: z.string().optional().describe('With store "photos": the Google Photos item it was added as (DevFlow adds it first)'),
    from: z.enum(['photos']).optional().describe('"photos" when it was picked from Google Photos'),
    embed: z.boolean().optional().describe('Shown in a doc or note, not listed'),
  }).strict(),
  async run(ctx, { projectId, folderId, mime, store, driveId, photosId, from, embed, ...file }) {
    const { name, data } = fileOf(file)
    if (folderId) await checkFolder(ctx, folderId, projectId)
    if (store === 'photos' && !photosId) throw new ActionError('A file kept in Google Photos needs its photosId.')
    if (store === 'drive' && !driveId) throw new ActionError('A file kept in Google Drive needs its driveId.')
    if (projectId) await ctx.need('project', projectId)
    const size = base64Size(data)
    const media = /^(audio|video)\//.test(mime) || !!store && store !== 'github'
    if (size > (media ? MAX_MEDIA_BYTES : MAX_FILE_BYTES)) throw new ActionError(media ? 'Audio, video and files kept in Google can be up to 20 MB.' : 'Files can be up to 5 MB, or 20 MB in Google Drive.')
    const doc = await ctx.create('doc', {
      projectId, folderId, title: name, format: 'file', file: { name, mime, size, ...(store === 'drive' ? { store, driveId } : store === 'photos' ? { store, photosId } : {}), ...(embed ? { embed } : {}) }, ...(from ? { from } : {}), order: await nextOrder('doc', d => d.projectId === projectId),
    })
    await ctx.put('files', doc.id, { id: doc.id, data })
    return { result: doc, summary: `Attached${quoted(name)}` }
  },
})

defineAction({
  name: 'doc.link',
  title: 'Add a Drive file to a project',
  description: 'Show a file that is in Google Drive (a Doc, a Sheet, a PDF …) among a project’s docs, by its fileId. Only the link is kept: the file stays in Drive, and removing the doc leaves it there. Leave projectId out for Unsorted.',
  input: z.object({ projectId: z.string().nullable().default(null), fileId: z.string().min(1), name: z.string().trim().min(1), mime: z.string().min(1) }).strict(),
  async run(ctx, { projectId, fileId, name, mime }) {
    if (projectId) await ctx.need('project', projectId)
    const there = (await db.docs.toArray()).find(d => isLive(d) && d.projectId === projectId && d.file?.driveId === fileId)
    if (there) return { result: there, summary: `${quoted(name).trim()} is already there` }
    const doc = await ctx.create('doc', {
      projectId, title: name, format: 'file', file: { name, mime, size: 0, store: 'drive', driveId: fileId, linked: true }, order: await nextOrder('doc', d => d.projectId === projectId),
    })
    return { result: doc, summary: `Added${quoted(name)} from Google Drive` }
  },
})

const newTask = z.object({
  title: z.string().trim().min(1), description: z.string().optional(), done: z.boolean().optional(),
  priority: z.enum(PRIORITY).optional(), size: z.enum(SIZE).nullable().optional(), dueDate: z.string().nullable().optional(), dueTime: z.string().nullable().optional(),
}).strict()
type NewTask = z.infer<typeof newTask> & { subtasks?: NewTask[] }
/** A task and the ones under it, as deep as they go. */
const newTaskTree: z.ZodType<NewTask> = z.lazy(() => newTask.extend({ subtasks: z.array(newTaskTree).default([]) }))
defineAction({
  name: 'task.createMany',
  title: 'Make several tasks',
  description: 'Tasks with their subtasks, in order: all of them or none, and one undo takes them away.',
  input: z.object({ projectId: z.string().nullable(), tasks: z.array(newTaskTree).min(1).max(500) }).strict(),
  internal: true, // agents pass task_create a list
  async run(ctx, { projectId, tasks }) {
    let count = 0
    const make = async ({ done, ...t }: z.infer<typeof newTask>, more: object) => {
      count++
      return ctx.create('task', await beforeCreate('task', ctx, { ...t, ...(done ? { status: 'Done' } : {}), ...more }))
    }
    const made: string[] = []
    const tree = async ({ subtasks = [], ...t }: NewTask, more: object): Promise<string> => {
      const task = await make(t, more)
      for (const s of subtasks) await tree(s, { parentId: task.id })
      return task.id
    }
    for (const t of tasks) made.push(await tree(t, { projectId }))
    return { result: { ids: made }, summary: `Made ${count} task${count === 1 ? '' : 's'}` }
  },
})

defineAction({
  name: 'doc.replaceFile',
  title: 'Change an attached file',
  description: 'Put new contents in a file kept in the GitHub backup, such as a drawing saved again.',
  input: z.object({ id: z.string(), data: z.string().min(1), mime: z.string().optional() }).strict(),
  internal: true,
  async run(ctx, { id, data, mime }) {
    const doc = await ctx.need('doc', id)
    if (doc.format !== 'file' || !doc.file) throw new ActionError('That doc isn’t a file.')
    if ((doc.file.store ?? 'github') !== 'github') throw new ActionError('Only a file kept in the GitHub backup can be changed here.')
    const size = base64Size(data)
    if (size > MAX_FILE_BYTES) throw new ActionError('Files can be up to 5 MB.')
    const next = await ctx.update('doc', id, { file: { ...doc.file, size, ...(mime ? { mime } : {}) } })
    await ctx.put('files', id, { id, data })
    return { result: next, summary: `Changed${quoted(doc.title)}` }
  },
})

defineAction({
  name: 'doc.store',
  title: 'Move a doc or file between GitHub, Google Drive and Google Photos',
  description: 'Record where a doc or an attached file is kept. DevFlow uploads it first; this only notes the place.',
  input: z.object({
    id: z.string(), store: z.enum(['github', 'drive', 'photos']), driveId: z.string().optional(), photosId: z.string().optional(),
    body: z.string().optional().describe('For a doc written in DevFlow: the text that was uploaded, or that came back'),
  }).strict(),
  internal: true,
  async run(ctx, { id, store, driveId, photosId, body }) {
    const doc = await ctx.need('doc', id)
    if (doc.format !== 'file') {
      if (store !== 'drive') throw new ActionError('That doc is already in the GitHub backup.')
      if (!driveId) throw new ActionError('A doc kept in Google Drive needs its driveId.')
      if (body !== doc.body) throw new ActionError('The doc changed while it was being moved. Try again.', 'conflict')
      const bytes = new TextEncoder().encode(doc.body)
      const next = await ctx.update('doc', id, { format: 'file', body: '', file: { ...writtenFile(doc), size: bytes.byteLength, store, driveId, written: doc.format } })
      await ctx.put('files', id, { id, data: bytesToBase64(bytes) })
      return { result: next, summary: `Moved${quoted(doc.title)} to Google Drive` }
    }
    if (!doc.file) throw new ActionError('That doc isn’t a file.')
    if (doc.file.written && store === 'github') {
      if (body === undefined) throw new ActionError('The doc’s text from Google Drive is missing.')
      const next = await ctx.update('doc', id, { format: doc.file.written, body, file: null })
      await ctx.remove('files', id)
      return { result: next, summary: `Moved${quoted(doc.title)} back into DevFlow` }
    }
    if (doc.file.linked) throw new ActionError('That file lives in Google Drive; DevFlow only links to it.')
    if (store === 'drive' && !driveId) throw new ActionError('A file kept in Google Drive needs its driveId.')
    if (store === 'photos' && !photosId) throw new ActionError('A file kept in Google Photos needs its photosId.')
    if (store === 'github' && doc.file.size > MAX_FILE_BYTES && !/^(audio|video)\//.test(doc.file.mime) && (doc.file.store ?? 'github') !== 'github') throw new ActionError('The GitHub backup takes files up to 5 MB. This one stays where it is.')
    const { store: _s, driveId: _d, photosId: _p, ...rest } = doc.file
    const next = await ctx.update('doc', id, { file: store === 'drive' ? { ...rest, store, driveId } : store === 'photos' ? { ...rest, store, photosId } : rest, ...(store === 'photos' ? { from: 'photos' } : {}) })
    return { result: next, summary: `Moved${quoted(doc.title)} to ${store === 'drive' ? 'Google Drive' : store === 'photos' ? 'Google Photos' : 'the GitHub backup'}` }
  },
})

/** Records in Trash, and what went there together with them. */
async function withTrashed(ids: string[]) {
  const rows = (await Promise.all(ENTITY_TYPES.map(t => db.entityTable(t).filter(r => !!r.deletedAt).toArray()))).flat() as Record<string, any>[]
  const at = new Map(rows.map(r => [r.id, r.deletedAt]))
  const out = new Set(ids)
  for (let size = -1; size !== out.size;) {
    size = out.size
    for (const r of rows) if ([r.projectId, r.parentId, r.taskId, r.folderId, r.routineId].some(id => id && out.has(id) && at.get(id) === r.deletedAt)) out.add(r.id)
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

export type { TypeMap }
