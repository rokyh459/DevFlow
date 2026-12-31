import { findTask } from '../../query'
import { ActionError } from '../../actions/registry'
import { db } from '../../database/db'
import { isLive } from '../../model/plan'
import type { Sent } from './types'

export const today = () => new Date().toISOString().slice(0, 10)
export const WAIT_MS = 50_000

/* ── Ids: agents may say DF-12 for a task and DF for a project wherever an id goes. ── */

export const TASK_KEY = /^[A-Z][A-Z0-9]{0,4}-\d+$/i
export async function taskId(value: string) {
  if (!TASK_KEY.test(value)) return value
  const task = await findTask(value)
  if (!task) throw new ActionError(`There is no task ${value.toUpperCase()}.`, 'not_found')
  return task.id
}
export async function projectId(value: string) {
  if (await db.projects.get(value)) return value
  const project = (await db.projects.toArray()).find(p => isLive(p) && p.key === value.toUpperCase())
  if (!project) throw new ActionError(`There is no project ${value}. Call overview for the list.`, 'not_found')
  return project.id
}
export async function resolveIds<T>(input: T, idIsTask: boolean): Promise<T> {
  if (!input || typeof input !== 'object') return input
  const out = { ...input } as Sent
  if (typeof out.projectId === 'string') out.projectId = await projectId(out.projectId)
  for (const k of ['taskId', 'parentId', ...(idIsTask ? ['id'] : [])]) { const id = out[k]; if (typeof id === 'string') out[k] = await taskId(id) }
  if (Array.isArray(out.blockedBy)) out.blockedBy = await Promise.all(out.blockedBy.map(b => (typeof b === 'string' ? taskId(b) : b)))
  return out as T
}

/* ── Answers: what an agent needs, without bookkeeping. ── */
