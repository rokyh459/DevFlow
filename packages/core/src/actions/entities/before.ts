import { db } from '../../database/db'
import { keyFromName, uniqueKey } from '../../model/ids'
import { ENTITY_META, type AnyRecord, type Doc, type EntityRecord, type EntityType, type Fields, type Status, type Task } from '../../model/schemas'
import { checkDoc } from '../../docs/validate'
import { ActionError, type ActionContext } from '../registry'
import { changedRoutine, newRoutine } from '../../routine/history'
import { checkRepoFree, checkPhase, checkFolder, checkFolderName, checkNoteTask, folderTree, collectionTree } from './checks'
import { placeStatus, nextOrder, checkStatus } from './shared'
import { placeTask } from './placement'
import { beforeMoney } from '../../money/check'
import { checkDeployment } from '../../deployments/places'

const dayText = (day: string) => new Date(`${day}T00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
/** For the message after finishing a task that repeats. */
export async function nextOf(ctx: ActionContext, before: Task, after: Task) {
  const id = before.status !== 'Done' && after.status === 'Done' ? after.doneFrom?.next : undefined
  const next = id ? await ctx.get('task', id) : undefined
  return next?.dueDate ? `. The next one is due ${dayText(next.dueDate)}` : ''
}

export async function beforeCreate(type: EntityType, ctx: ActionContext, input: Fields): Promise<Fields> {
  if (type === 'project') {
    const taken = (await db.projects.toArray()).map(p => p.key)
    if (input.key && taken.includes(input.key)) throw new ActionError(`The key ${input.key} is already used by another project (or one in Trash).`)
    await checkRepoFree(input.repo)
    input = await placeStatus(ctx, 'project', input)
    return { ...input, repoSince: input.repo ? ctx.now : null, key: input.key ?? uniqueKey(keyFromName(input.name!), taken), order: input.order || await nextOrder('project', () => true) }
  }
  if (type === 'task') {
    const placed = await placeTask(ctx, input)
    return { ...placed, order: input.order || await nextOrder('task', t => t.projectId === (placed.projectId ?? null)) }
  }
  if (type === 'status') { await checkStatus(input); return { ...input, order: input.order || await nextOrder('status', s => s.for === (input.for ?? 'task')) } }
  if (type === 'moneyEntry') return beforeMoney(type, ctx, input)
  if (type === 'moneyAccount') return { ...input, order: input.order || await nextOrder(type, () => true) }
  if (type === 'moneyCategory') return { ...input, order: input.order || await nextOrder(type, r => r.kind === (input.kind ?? 'expense')) }
  if (input.projectId) await ctx.need('project', input.projectId)
  if (type === 'deploy') return checkDeployment(type, ctx, input)
  if (type === 'place') return { ...await checkDeployment(type, ctx, input), order: input.order || await nextOrder(type, p => p.projectId === input.projectId) }
  if (type === 'routine' || type === 'habit') return { ...await newRoutine(type, ctx, input), order: input.order || await nextOrder(type, r => type === 'routine' || r.routineId === (input.routineId ?? null)) }
  if (type === 'phase') return { ...input, order: input.order || await nextOrder('phase', p => p.projectId === input.projectId) }
  if (type === 'milestone') {
    if (input.phaseId) await checkPhase(ctx, input.phaseId, input.projectId!)
    return { ...input, order: input.order || await nextOrder('milestone', m => m.projectId === input.projectId) }
  }
  if (type === 'folder') {
    if (input.parentId) await checkFolder(ctx, input.parentId, input.projectId!)
    await checkFolderName(input.name!, input.projectId!, input.parentId ?? null)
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
  if (type === 'note') await checkNoteTask(ctx, input.taskId, input.projectId ?? null)
  if (type === 'doc') {
    if (input.format === 'file') throw new ActionError('Use doc.attach to add a file.')
    checkDoc(input)
    return { ...input, order: input.order || await nextOrder('doc', d => d.projectId === input.projectId) }
  }
  return input
}

export async function beforeUpdate(type: EntityType, ctx: ActionContext, record: EntityRecord, patch: Fields): Promise<Fields> {
  if (type === 'task') return placeTask(ctx, patch, record as Task)
  if (type === 'status') { await checkStatus(patch, record as Status); return patch }
  const before: AnyRecord = record
  if (type === 'moneyEntry' || type === 'moneyAccount' || type === 'moneyCategory' || type === 'moneyDebt') return beforeMoney(type, ctx, patch, before)
  if (type === 'place' || type === 'deploy') patch = await checkDeployment(type, ctx, patch, before)
  if (type === 'project') patch = await placeStatus(ctx, 'project', patch)
  if (type === 'routine' || type === 'habit') {
    if (patch.projectId && patch.projectId !== before.projectId) await ctx.need('project', patch.projectId)
    if (type === 'habit' && patch.routineId !== undefined && patch.routineId !== before.routineId && patch.order === undefined) patch = { ...patch, order: await nextOrder('habit', h => h.routineId === patch.routineId) }
    return changedRoutine(type, ctx, record, patch)
  }
  if (type === 'folder') {
    if (patch.projectId !== undefined && patch.projectId !== before.projectId) throw new ActionError('A folder can’t move to another project.')
    if (patch.parentId) {
      await checkFolder(ctx, patch.parentId, before.projectId!)
      if ((await folderTree(before.id)).includes(patch.parentId)) throw new ActionError('A folder can’t go inside itself.')
    }
    // Only when it gets another name or place: two that already share a name can still be changed otherwise.
    const name = patch.name ?? before.name, parentId = patch.parentId !== undefined ? patch.parentId : before.parentId
    if (name !== before.name || parentId !== before.parentId) await checkFolderName(name!, before.projectId!, parentId ?? null, before.id)
    if (patch.parentId !== undefined && patch.parentId !== before.parentId) patch = { ...patch, order: await nextOrder('folder', f => f.projectId === before.projectId && f.parentId === patch.parentId) }
    return patch
  }
  if ((type === 'note' || type === 'doc') && patch.projectId !== undefined && patch.projectId !== before.projectId && patch.folderId === undefined) patch = { ...patch, folderId: null }
  if ((type === 'note' || type === 'doc') && patch.folderId) await checkFolder(ctx, patch.folderId, patch.projectId !== undefined ? patch.projectId : before.projectId ?? null)
  // A file moved into a folder by hand belongs there: listed in it, and no longer one that goes when its text lets it go.
  const kept = type === 'doc' ? (record as Doc).file : null
  if (kept && patch.folderId !== undefined && (patch.folderId !== (before.folderId ?? null) || !kept.listed)) {
    const { embed: _e, ...file } = kept
    patch = { ...patch, file: { ...file, listed: true } }
  }
  if (type !== 'snippet' && type !== 'request' && type !== 'collection' && type !== 'project' && patch.projectId !== undefined && patch.projectId !== before.projectId) {
    const { label } = ENTITY_META[type]
    // Notes and docs outside a project can be put in one. A note on a task goes where the task goes.
    if (before.projectId !== null) throw new ActionError(`A ${label.toLowerCase()} can’t move to another project.`)
    if (type === 'note' && before.taskId) throw new ActionError('This note belongs to a task. Put the task in the project and the note goes along.')
    await ctx.need('project', patch.projectId!)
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
  if (type === 'milestone' && patch.phaseId) await checkPhase(ctx, patch.phaseId, before.projectId!)
  if (type === 'note' && patch.taskId) await checkNoteTask(ctx, patch.taskId, before.projectId ?? null)
  if (kept?.written && patch.body !== undefined) throw new ActionError('This doc is kept in Google Drive. The person has to move it back into DevFlow before its text can change here.')
  if (type === 'doc' && (patch.body !== undefined || patch.template !== undefined || patch.format !== undefined)) {
    if (patch.format && patch.format !== before.format) throw new ActionError('A doc’s format can’t change. Create a new doc in the other format.')
    if (before.format !== 'file') checkDoc({ ...before, ...patch })
  }
  return patch
}
