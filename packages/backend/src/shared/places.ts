import { db } from '@devflow/core/database/db'
import { nowIso } from '@devflow/core/model/ids'
import { isLive } from '@devflow/core/model/plan'
import type { AnyRecord, EntityRecord, EntityType, Habit, MoneyEntry, Routine } from '@devflow/core/model/schemas'

/*
 * Each device keeps its own data in order, but two of them together can end with a task in a project the other one
 * deleted, or a folder in itself. Nothing would show those any more. After a sync every record gets a place again, by
 * the rules the actions have (core/actions/entities). Every device comes to the same.
 */

/** Records both had that were deleted for good, by `type/id`. */
export type Gone = ReadonlyMap<string, EntityRecord>
export interface Settled { type: EntityType; id: string }

const IN_PROJECT = ['phase', 'milestone', 'task', 'folder', 'note', 'doc', 'snippet', 'request', 'collection', 'secret', 'place', 'deploy'] as const
/** What is in something that can go without it. `same`: only in one of its own project. */
const HOLDERS: { type: EntityType; field: string; in: EntityType; same?: boolean }[] = [
  { type: 'milestone', field: 'phaseId', in: 'phase', same: true },
  { type: 'task', field: 'parentId', in: 'task', same: true }, { type: 'task', field: 'milestoneId', in: 'milestone', same: true },
  { type: 'folder', field: 'parentId', in: 'folder', same: true }, { type: 'note', field: 'folderId', in: 'folder', same: true }, { type: 'doc', field: 'folderId', in: 'folder', same: true },
  { type: 'note', field: 'taskId', in: 'task' }, { type: 'habit', field: 'routineId', in: 'routine' },
  { type: 'request', field: 'collectionId', in: 'collection', same: true }, { type: 'collection', field: 'parentId', in: 'collection', same: true },
  { type: 'task', field: 'customStatus', in: 'status' }, { type: 'project', field: 'customStatus', in: 'status' },
]
type Row = AnyRecord & Record<string, unknown>

/** `look`: only says what it would change. Inside the caller's transaction, unless it only looks. */
export async function settlePlaces(gone: Gone = new Map(), look = false): Promise<Settled[]> {
  const changed = new Map<string, Settled>(), at = nowIso(), held = new Map<EntityType, Map<string, Row>>()
  const rows = async (type: EntityType) => {
    let r = held.get(type)
    if (!r) held.set(type, r = new Map((await db.entityTable(type).toArray()).map(x => [x.id, x as unknown as Row])))
    return r
  }
  const save = async (type: EntityType, row: Row) => {
    const next = { ...row, updatedAt: at };
    (await rows(type)).set(row.id, next)
    changed.set(`${type}/${row.id}`, { type, id: row.id })
    if (!look) await db.entityTable(type).put(next as unknown as EntityRecord)
  }
  /** What something can't be without: when it was deleted for good, it is back. */
  const needed = async (type: EntityType, id: string): Promise<Row | undefined> => {
    const was = gone.get(`${type}/${id}`) as unknown as Row | undefined
    if (!(await rows(type)).has(id) && was) await save(type, was)
    return (await rows(type)).get(id)
  }

  // It goes to Trash with its project, and comes back with it.
  for (const type of IN_PROJECT) for (const r of [...(await rows(type)).values()]) {
    if (!isLive(r) || !r.projectId) continue
    const project = await needed('project', r.projectId)
    if (project?.deletedAt) await save(type, { ...r, deletedAt: project.deletedAt })
  }
  for (const r of [...(await rows('deploy')).values()]) {
    const place = isLive(r) && await needed('place', r.placeId!)
    if (place && place.deletedAt) await save('deploy', { ...r, deletedAt: place.deletedAt })
  }
  for (const r of [...(await rows('moneyEntry')).values()]) {
    if (!isLive(r)) continue
    const m = (r as unknown as MoneyEntry).money, of = m.kind === 'debt' ? await needed('moneyDebt', m.debtId) : m.kind === 'save' ? await needed('moneyGoal', m.goalId) : undefined
    if (of?.deletedAt) { await save('moneyEntry', { ...r, deletedAt: of.deletedAt }); continue }
    // An account that has entries can't be deleted.
    for (const id of [m.accountId, ...(m.kind === 'transfer' ? [m.toAccountId] : [])]) {
      const account = await needed('moneyAccount', id)
      if (account?.deletedAt) await save('moneyAccount', { ...account, deletedAt: null })
    }
  }
  for (const { type, field, in: inside, same } of HOLDERS) for (const r of [...(await rows(type)).values()]) {
    const id = r[field] as string | null
    if (!isLive(r) || !id) continue
    const holder = (await rows(inside)).get(id), was = holder ?? gone.get(`${inside}/${id}`) as unknown as Row | undefined
    // One that never came here may still come: another version of DevFlow made it, or it couldn't be read.
    if (!was || (holder && isLive(holder) && !(same && holder.projectId !== r.projectId))) continue
    // On its own it is for the days its routine was.
    const days = type === 'habit' && !(r as unknown as Habit).schedule ? { schedule: (was as unknown as Routine).schedule } : {}
    await save(type, { ...r, [field]: null, ...days })
  }
  // Two that were each put in the other.
  for (const type of ['task', 'folder', 'collection'] as const) {
    const all = await rows(type)
    for (const id of [...all.keys()].sort()) {
      const seen = new Set<string>()
      for (let r = all.get(id); r && !seen.has(r.id); r = r.parentId ? all.get(r.parentId) : undefined) {
        seen.add(r.id)
        if (r.parentId === id) { await save(type, { ...all.get(id)!, parentId: null }); break }
      }
    }
  }
  return [...changed.values()]
}
