import { db } from '../../database/db'
import { isLive } from '../../model/plan'
import type { EntityType } from '../../model/schemas'
import { allOf } from '../../money/owned'
import { ActionError, type ActionContext } from '../registry'
import { descendants } from './shared'

export async function checkRepoFree(repo: string | null | undefined, projectId?: string) {
  if (!repo) return
  const other = (await db.projects.toArray()).find(p => isLive(p) && p.id !== projectId && p.repo?.toLowerCase() === repo.toLowerCase())
  if (other) throw new ActionError(`${repo} is already connected to “${other.name}”.`)
}
export async function checkPhase(ctx: ActionContext, phaseId: string, projectId: string) {
  if ((await ctx.need('phase', phaseId)).projectId !== projectId) throw new ActionError('That phase belongs to another project.')
}
export async function checkFolder(ctx: ActionContext, folderId: string, projectId: string | null) {
  if (!projectId) throw new ActionError('Only what is in a project can be in a folder. Put it in the project first.')
  if ((await ctx.need('folder', folderId)).projectId !== projectId) throw new ActionError('That folder belongs to another project.')
}
/** Folders side by side have different names, whatever their capitals. */
export async function checkFolderName(name: string, projectId: string, parentId: string | null, self?: string) {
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
export async function collectionTree(id: string): Promise<string[]> {
  const out = [id]
  for (let i = 0; i < out.length; i++) for (const c of await db.collections.where('parentId').equals(out[i]).toArray()) if (!out.includes(c.id)) out.push(c.id)
  return out
}
export async function checkNoteTask(ctx: ActionContext, taskId: string | null | undefined, projectId: string | null) {
  if (taskId && (await ctx.need('task', taskId)).projectId !== projectId) throw new ActionError('That task belongs to another project.')
}

/** Everything that goes to Trash with a record. */
export async function dependants(type: EntityType, id: string): Promise<[EntityType, string][]> {
  if (type === 'project') {
    const out: [EntityType, string][] = []
    for (const t of ['phase', 'milestone', 'task', 'folder', 'note', 'doc', 'snippet', 'request', 'collection', 'secret', 'place', 'deploy'] as const) {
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
  if (type === 'place') return (await db.deploys.where('placeId').equals(id).toArray()).map(d => ['deploy', d.id] as [EntityType, string])
  if (type === 'routine') return (await db.habits.where('routineId').equals(id).toArray()).map(h => ['habit', h.id] as [EntityType, string])
  if (type === 'moneyDebt' || type === 'moneyGoal') return (await allOf(id)).map(e => ['moneyEntry', e.id] as [EntityType, string])
  if (type === 'moneyEntry') return ((await db.moneyEntries.get(id))?.receipts ?? []).map(d => ['doc', d] as [EntityType, string])
  if (type === 'task') {
    const tasks = await descendants(id)
    const notes = await db.notes.where('taskId').anyOf([id, ...tasks.map(t => t.id)]).toArray()
    return [...tasks.map(t => ['task', t.id] as [EntityType, string]), ...notes.map(n => ['note', n.id] as [EntityType, string])]
  }
  return []
}
