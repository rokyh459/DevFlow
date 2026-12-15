import { z } from 'zod'
import { db } from '../../database/db'
import { keyFromName, uniqueKey } from '../model/ids'
import { findCycle, isClosed, isLive } from '../model/plan'
import {
  BASE_KEYS, ENTITY_META, ENTITY_SCHEMAS, ENTITY_TYPES, MANAGED, linkSchema, type EntityType, type Project, type Task, type TypeMap,
} from '../model/schemas'
import { checkDoc } from '../docs/validate'
import { ActionError, defineAction, type ActionContext } from './registry'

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

const nextOrder = async (type: EntityType, where: (r: any) => boolean) => {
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

/** Checks and fills in what a task's place in the plan implies. Used for both create and update. */
async function placeTask(ctx: ActionContext, input: Record<string, any>, before?: Task) {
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

async function beforeCreate(type: EntityType, ctx: ActionContext, input: Record<string, any>): Promise<Record<string, any>> {
  if (type === 'project') {
    const taken = (await db.projects.toArray()).map(p => p.key)
    if (input.key && taken.includes(input.key)) throw new ActionError(`The key ${input.key} is already used by another project (or one in Trash).`)
    await checkRepoFree(input.repo)
    return { ...input, repoSince: input.repo ? ctx.now : null, key: input.key ?? uniqueKey(keyFromName(input.name), taken), order: input.order || await nextOrder('project', () => true) }
  }
  if (type === 'task') {
    const placed = await placeTask(ctx, input)
    return { ...placed, order: input.order || await nextOrder('task', t => t.projectId === (placed.projectId ?? null)) }
  }
  if (input.projectId) await ctx.need('project', input.projectId)
  if (type === 'phase') return { ...input, order: input.order || await nextOrder('phase', p => p.projectId === input.projectId) }
  if (type === 'milestone') {
    if (input.phaseId) await checkPhase(ctx, input.phaseId, input.projectId)
    return { ...input, order: input.order || await nextOrder('milestone', m => m.projectId === input.projectId) }
  }
  if (type === 'note') await checkNoteTask(ctx, input.taskId, input.projectId)
  if (type === 'doc') {
    if (input.format === 'file') throw new ActionError('Use doc.attach to add a file.')
    checkDoc(input as any)
    return { ...input, order: input.order || await nextOrder('doc', d => d.projectId === input.projectId) }
  }
  return input
}

async function beforeUpdate(type: EntityType, ctx: ActionContext, before: any, patch: Record<string, any>): Promise<Record<string, any>> {
  if (type === 'task') return placeTask(ctx, patch, before)
  if (type !== 'snippet' && type !== 'project' && patch.projectId && patch.projectId !== before.projectId) {
    throw new ActionError(`A ${ENTITY_META[type].label.toLowerCase()} can’t move to another project.`)
  }
  if (type === 'project') {
    if (patch.key && patch.key !== before.key) throw new ActionError('A project’s key can’t change: branches and PRs already refer to it.')
    if (patch.repo !== undefined && patch.repo !== before.repo) {
      await checkRepoFree(patch.repo, before.id)
      return { ...patch, repoSince: patch.repo ? ctx.now : null }
    }
  }
  if (type === 'snippet' && patch.projectId) await ctx.need('project', patch.projectId)
  if (type === 'milestone' && patch.phaseId) await checkPhase(ctx, patch.phaseId, before.projectId)
  if (type === 'note' && patch.taskId) await checkNoteTask(ctx, patch.taskId, before.projectId)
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
async function checkNoteTask(ctx: ActionContext, taskId: string | null | undefined, projectId: string) {
  if (taskId && (await ctx.need('task', taskId)).projectId !== projectId) throw new ActionError('That task belongs to another project.')
}

/** Everything that goes to Trash with a record. */
async function dependants(type: EntityType, id: string): Promise<[EntityType, string][]> {
  if (type === 'project') {
    const out: [EntityType, string][] = []
    for (const t of ['phase', 'milestone', 'task', 'note', 'doc', 'snippet'] as const) {
      for (const r of await db.entityTable(t).where('projectId').equals(id).toArray()) out.push([t, r.id])
    }
    return out
  }
  if (type === 'task') {
    const tasks = await descendants(id)
    const notes = await db.notes.where('taskId').anyOf([id, ...tasks.map(t => t.id)]).toArray()
    return [...tasks.map(t => ['task', t.id] as [EntityType, string]), ...notes.map(n => ['note', n.id] as [EntityType, string])]
  }
  return []
}

for (const type of ENTITY_TYPES) {
  const { label } = ENTITY_META[type]
  const lower = label.toLowerCase()

  defineAction({
    name: `${type}.create`,
    title: `Create ${lower}`,
    description: `Create a ${lower}. Returns the new record.`,
    input: createInput(type),
    async run(ctx, input: Record<string, any>) {
      const record = await ctx.create(type, await beforeCreate(type, ctx, input))
      return { result: record, summary: `Added ${lower}${titleOf(type, record)}` }
    },
  })

  defineAction({
    name: `${type}.update`,
    title: `Update ${lower}`,
    description: `Change fields of a ${lower}. Only the fields you pass change.`,
    input: updateInput(type),
    async run(ctx, { id, ...fields }: Record<string, any>) {
      const before = await ctx.need(type, id)
      const patch = await beforeUpdate(type, ctx, before, fields)
      const record = await ctx.update(type, id, patch)
      if (type === 'task') await moveSubtasks(ctx, before as Task, record as Task)
      const names = Object.keys(fields)
      const summary = type === 'task' && fields.status && names.length === 1
        ? `Moved${titleOf(type, record)} to ${fields.status}`
        : `Changed ${names.map(n => FIELD_NAMES[n] ?? n).join(', ') || 'nothing'} of ${lower}${titleOf(type, record)}`
      return { result: record, summary }
    },
  })

  defineAction({
    name: `${type}.delete`,
    title: `Move ${lower} to Trash`,
    description: `Move a ${lower} to Trash${type === 'project' ? ', with everything in it' : type === 'task' ? ', with its subtasks and notes' : ''}. It can be restored.`,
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
      for (const [t, child] of await dependants(type, id)) if (isLive((await ctx.get(t, child))!)) await ctx.trash(t, child, ctx.now)
      await ctx.trash(type, id, ctx.now)
      return { result: { id }, summary: `Moved ${lower}${titleOf(type, record)} to Trash` }
    },
  })

  defineAction({
    name: `${type}.restore`,
    title: `Restore ${lower}`,
    description: `Bring a ${lower} back from Trash, with what was trashed along with it.`,
    input: z.object({ id: z.string() }).strict(),
    async run(ctx, { id }) {
      const record: any = await ctx.get(type, id)
      if (!record) throw new ActionError(`There is no ${lower} with id ${id}.`, 'not_found')
      if (!record.deletedAt) throw new ActionError(`That ${lower} isn’t in Trash.`, 'conflict')
      if (type !== 'project' && record.projectId) await ctx.need('project', record.projectId)
      if (type === 'project' && record.repo) await checkRepoFree(record.repo, id)
      for (const [t, child] of await dependants(type, id)) {
        if ((await ctx.get(t, child))?.deletedAt === record.deletedAt) await ctx.trash(t, child, null)
      }
      await ctx.trash(type, id, null)
      return { result: { id }, summary: `Restored ${lower}${titleOf(type, record)}` }
    },
  })
}

const FIELD_NAMES: Record<string, string> = {
  projectId: 'project', milestoneId: 'milestone', parentId: 'parent', phaseId: 'phase', taskId: 'task', blockedBy: 'dependencies',
  dueDate: 'due date', startDate: 'start date', targetDate: 'target date', finishLine: 'finish line', acceptance: 'acceptance list', body: 'text',
}

/** Subtasks follow their parent to another project or milestone. */
async function moveSubtasks(ctx: ActionContext, before: Task, after: Task) {
  if (before.projectId === after.projectId && before.milestoneId === after.milestoneId) return
  const project = after.projectId ? await ctx.get('project', after.projectId) : null
  const old = before.projectId ? await ctx.get('project', before.projectId) : null
  for (const child of await descendants(after.id)) {
    if (!isLive(child)) continue
    const moved = child.projectId !== after.projectId && project
    await ctx.update('task', child.id, {
      projectId: after.projectId, milestoneId: after.milestoneId,
      ...(moved ? { number: await nextNumber(project), aliases: old && child.number ? [...child.aliases, `${old.key}-${child.number}`] : child.aliases } : {}),
    })
  }
}

const reorderInput = z.object({ ids: z.array(z.string()).min(1).describe('Records of one list, in their new order') }).strict()
for (const type of ['project', 'phase', 'milestone', 'task', 'doc'] as const) {
  defineAction({
    name: `${type}.reorder`,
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
    const record = await ctx.create('task', { ...input, title: input.title.slice(0, 300) })
    return { result: record, summary: `Added${quoted(record.title)} to Unsorted` }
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

export const MAX_FILE_BYTES = 5 * 1024 * 1024
defineAction({
  name: 'doc.attach',
  title: 'Attach a file',
  description: 'Add a file (image, PDF, CSV, JSON, text) to a project’s docs, up to 5 MB.',
  input: z.object({
    projectId: z.string(), name: z.string().min(1), mime: z.string().default('application/octet-stream'),
    data: z.string().describe('File contents, base64'),
  }).strict(),
  async run(ctx, { projectId, name, mime, data }) {
    await ctx.need('project', projectId)
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(data)) throw new ActionError('data has to be base64.')
    const size = Math.floor((data.length * 3) / 4) - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0)
    if (size > MAX_FILE_BYTES) throw new ActionError('Files can be up to 5 MB.')
    const doc = await ctx.create('doc', {
      projectId, title: name, format: 'file', file: { name, mime, size }, order: await nextOrder('doc', d => d.projectId === projectId),
    })
    await ctx.put('files', doc.id, { id: doc.id, data })
    return { result: doc, summary: `Attached${quoted(name)}` }
  },
})

defineAction({
  name: 'trash.empty',
  title: 'Delete forever',
  description: 'Permanently delete what is in Trash (all of it, or the given records). Undo can still bring it back for a while.',
  input: z.object({ ids: z.array(z.string()).optional() }).strict(),
  destructive: true,
  internal: true,
  async run(ctx, { ids }) {
    let n = 0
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
