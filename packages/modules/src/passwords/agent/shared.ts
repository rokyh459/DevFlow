import { ActionError } from '@devflow/core/actions/registry'
import { db } from '@devflow/core/database/db'
import type { AgentMay } from '@devflow/core/secrets/entry'
import type { Env } from '@devflow/core/model/environments'
import { envsEntry, envsOf } from '@devflow/core/secrets/envs'
import type { Keys } from '@devflow/core/secrets/ring'
import { liveRings } from '@devflow/core/secrets/rings'
import { getRings } from '@devflow/core/secrets/store'
import { openRecords, type Item } from '../store/entries'
import { borrowKeys } from '../store/lock'

const LOCKED = 'Credentials are locked. Ask the person to unlock them in DevFlow (the project’s Deployments tab) and keep it open, then try again.'
const NOT_SHARED = 'The person doesn’t share this project’s credentials with agents. Only they can turn that on, in the project’s Deployments tab.'
const DOING: Record<AgentMay, string> = { read: 'read the values of', add: 'add', change: 'change', delete: 'delete' }

export interface Shared { keys: Keys; project: { id: string; name: string }; items: Item[]; envs: readonly Env[]; may: readonly AgentMay[] }

/** What a project has, when the person shares it and Passwords is open. Looked at again for each call. */
export async function shared(projectId: string): Promise<Shared> {
  const project = await db.projects.get(projectId)
  if (!project || project.deletedAt) throw new ActionError('There is no such project.', 'not_found')
  const keys = await borrowKeys()
  if (!keys || !liveRings(await getRings()).some(r => r.id === keys.ring)) throw new ActionError(LOCKED)
  const records = await db.secrets.filter(s => s.projectId === projectId && !s.deletedAt).toArray(), { items } = await openRecords(keys, records)
  const may = envsEntry(items)?.entry.agentsMay ?? []
  if (!may.length) throw new ActionError(NOT_SHARED)
  return { keys, project, items: items.filter(i => i.entry.type === 'entry'), envs: envsOf(project, items), may }
}

export function need(may: readonly AgentMay[], what: AgentMay) {
  if (!may.includes(what)) throw new ActionError(`The person doesn’t let agents ${DOING[what]} this project’s credentials. Only they can allow it, in its Deployments tab.`)
}

/** The first when none is said. */
export function envNamed(envs: readonly Env[], name?: string): Env {
  const said = name?.trim().toLowerCase(), env = said ? envs.find(e => e.name.toLowerCase() === said || e.id === said) : envs[0]
  if (!env) throw new ActionError(`There is no environment “${name}”. Use: ${envs.map(e => e.name).join(', ')}.`)
  return env
}
