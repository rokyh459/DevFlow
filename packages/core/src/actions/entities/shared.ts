import { BUILT_IN, type StatusOf } from '../../model/status'
import { z } from 'zod'
import { db } from '../../database/db'
import { isLive } from '../../model/plan'
import { BASE_KEYS, ENTITY_META, ENTITY_SCHEMAS, MANAGED, type AnyRecord, type EntityType, type Fields, type Project, type Status, type Task } from '../../model/schemas'
import { ActionError, type ActionContext } from '../registry'

const unwrapDefault = (t: z.ZodType): z.ZodType => (t instanceof z.ZodDefault ? unwrapDefault(t.unwrap() as z.ZodType) : t)

/** Fields an author may set: the schema without what DevFlow manages. Unknown fields are refused, not ignored. */
export const createInput = (type: EntityType): z.ZodObject => {
  const omit = Object.fromEntries([...BASE_KEYS, ...(MANAGED[type] ?? [])].map(k => [k, true])) as Record<string, true>
  const shape = (ENTITY_SCHEMAS[type] as z.ZodObject).omit(omit)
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
export const titleOf = (type: EntityType, record: object) => quoted(String((record as Record<string, unknown>)[ENTITY_META[type].titleField] ?? ''))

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

export const nextOrder = async (type: EntityType, where: (r: AnyRecord) => boolean) => {
  let max = 0
  await db.entityTable(type).each((r: AnyRecord) => { if (where(r)) max = Math.max(max, r.order ?? 0) })
  return max + 1
}

export const descendants = async (id: string) => {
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
export async function placeStatus(ctx: ActionContext, of: StatusOf, input: Fields) {
  if (!input.customStatus) return input.status === undefined ? input : { ...input, customStatus: null }
  const mine = (await db.statuses.toArray()).filter(s => isLive(s) && s.for === of)
  const name = String(input.customStatus).trim().toLowerCase()
  const found = mine.find(s => s.id === input.customStatus) ?? mine.find(s => s.title.toLowerCase() === name)
  if (!found) throw new ActionError(`There is no ${of} status “${input.customStatus}”. ${mine.length ? `There is: ${mine.map(s => s.title).join(', ')}.` : 'None were added yet; use the built-in ones.'}`, 'not_found')
  if (input.status !== undefined && input.status !== found.base) throw new ActionError(`“${found.title}” works like ${found.base}, not ${input.status}. Pass one of the two.`)
  return { ...input, customStatus: found.id, status: found.base }
}

export async function checkStatus(input: Fields, before?: Status) {
  const next = { for: 'task', ...before, ...input } as Status
  if (before && (next.for !== before.for || next.base !== before.base)) throw new ActionError('What a status works like can’t change, because things already have it. Add a new one instead.')
  if (!BUILT_IN[next.for].includes(next.base)) throw new ActionError(`A ${next.for} status works like one of these: ${BUILT_IN[next.for].join(', ')}.`)
  const name = next.title.trim().toLowerCase()
  const others = (await db.statuses.toArray()).filter(s => isLive(s) && s.for === next.for && s.id !== before?.id)
  if ([...BUILT_IN[next.for], ...others.map(s => s.title)].some(t => t.toLowerCase() === name)) throw new ActionError(`There is already a status called “${next.title.trim()}”.`)
}

export const FIELD_NAMES: Record<string, string> = {
  routineId: 'routine', part: 'part of the day', minutes: 'length', remind: 'reminder', checkedBy: 'how it is checked off', endDate: 'last day',
  customStatus: 'status', money: 'amount', pays: 'what it pays', opening: 'opening balance',
  projectId: 'project', folderId: 'folder', milestoneId: 'milestone', parentId: 'parent', phaseId: 'phase', taskId: 'task', blockedBy: 'dependencies',
  dueDate: 'due date', dueTime: 'due time', dueBlock: 'part of the day', startDate: 'start date', targetDate: 'target date', finishLine: 'finish line', acceptance: 'acceptance list', body: 'text',
}
