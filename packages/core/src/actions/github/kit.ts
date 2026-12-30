import { z } from 'zod'
import { db, type Approval } from '../../database/db'
import { type GitHub } from '../../github/client'
import { splitRepo } from '../../github/types'
import type { RepoSnapshot } from '../../github/repo'
import type { Project } from '../../model/schemas'
import { ActionError, execute } from '../registry'

/** What every repo action is made of, and the helpers they share (repoActions.ts runs them through the gate). */

export interface Env { project: Project; repo: string; gh: GitHub; snap: RepoSnapshot | null; via: 'ui' | 'agent'; actor: string | null }
export type Detail = Approval['items'][number]['details'][number]
export interface Preview<I> { title: string; details: Detail[]; /** The checked input, with anything pinned that must not change before approval. */ input?: I }

export interface RepoActionDef<I = unknown> {
  name: string
  title: string
  description: string
  input: z.ZodType<I>
  /** Ask every time, even when this kind was allowed for an hour. */
  always(input: I, env: Env): boolean
  preview(input: I, env: Env): Promise<Preview<I>> | Preview<I>
  run(input: I, env: Env): Promise<{ result: unknown; summary: string }>
}

export const defs = new Map<string, RepoActionDef>()
export const define = <I>(def: Omit<RepoActionDef<I>, 'always'> & { always?: RepoActionDef<I>['always'] }) => {
  defs.set(def.name, { always: () => false, ...def } as RepoActionDef)
}
export const listRepoActions = () => [...defs.values()]
export const getRepoAction = (name: string) => defs.get(name)

export const base = { projectId: z.string() }
export const num = z.number().int().positive()
export const text = (label: string, value: string | undefined | null): Detail[] => (value ? [{ label, text: value }] : [])
export const path = (env: Env) => `/repos/${env.repo}`
export const defaultBranch = async (env: Env) => env.snap?.defaultBranch ?? (await env.gh.getRepo(splitRepo(env.repo)))?.defaultBranch ?? 'main'
export const isDefault = (branch: string, env: Env) => !env.snap?.defaultBranch || branch.toLowerCase() === env.snap.defaultBranch.toLowerCase()
export const issueName = (n: number, env: Env) => {
  const item = env.snap?.issues.find(i => i.number === n) ?? env.snap?.pulls.find(p => p.number === n)
  return `#${n}${item ? ` “${item.title}”` : ''}`
}
export const linkTask = async (env: Env, taskId: string | undefined, kind: 'issue' | 'pr' | 'branch', ref: string) => {
  if (taskId) await execute('task.link', { id: taskId, link: { kind, repo: env.repo, ref } }, { via: env.via, actor: env.actor })
}
export const ownTask = async (id: string | undefined, env: Env) => {
  if (!id) return null
  const task = await db.tasks.get(id)
  if (!task || task.deletedAt || task.projectId !== env.project.id) throw new ActionError('That task isn’t in this project.')
  return task
}

export const makeBranch = async (env: Env, name: string, from?: string) => {
  const source = from ?? await defaultBranch(env)
  const head = await env.gh.getHead(splitRepo(env.repo), source)
  if (!head) throw new ActionError(`There is no branch “${source}” to start from.`, 'not_found')
  await env.gh.call('POST', `${path(env)}/git/refs`, { ref: `refs/heads/${name}`, sha: head.commitSha })
  return head
}
