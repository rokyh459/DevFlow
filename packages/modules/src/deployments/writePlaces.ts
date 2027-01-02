import { z } from 'zod'
import { ActionError } from '@devflow/core/actions/registry'
import type { ToolKit } from '@devflow/core/agent/kit'
import type { Agent } from '@devflow/core/agent/tools'
import { db } from '@devflow/core/database/db'
import { environmentsOf } from '@devflow/core/model/environments'
import { isLive } from '@devflow/core/model/plan'
import type { Place, Project } from '@devflow/core/model/schemas'

const change = z.object({
  do: z.enum(['add', 'change', 'delete']), id: z.string().min(1).optional().describe('From deployments; not for add'),
  environment: z.string().max(40).optional().describe('Default: Production'),
  name: z.string().trim().min(1).max(100).optional(), url: z.string().max(2000).optional(),
  platform: z.string().max(60).optional(), repo: z.string().max(200).optional().describe('If not the project’s own'),
  branch: z.string().max(250).optional(), githubEnvironment: z.string().max(255).optional().describe('See onGitHub in deployments'),
  howToDeploy: z.string().max(20_000).optional(),
}).strict()
export const writeInput = z.object({ projectId: z.string().min(1), changes: z.array(change).min(1).max(20) }).strict()
type Change = z.infer<typeof change>

function environment(project: Project, name: string): string {
  const said = name.trim().toLowerCase(), envs = environmentsOf(project), env = envs.find(e => e.id === name || e.name.toLowerCase() === said)
  if (!env) throw new ActionError(`This project has no environment “${name}”. It has: ${envs.map(e => e.name).join(', ')}.`, 'not_found')
  return env.id
}
async function mine(project: Project, id?: string): Promise<Place> {
  const place = id ? await db.places.get(id) : undefined
  if (!place || !isLive(place) || place.projectId !== project.id) throw new ActionError('There is no such place in this project. See deployments.', 'not_found')
  return place
}

async function run(c: Change, project: Project, kit: ToolKit, agent: Agent) {
  const { do: what, id, environment: env, githubEnvironment, howToDeploy, ...rest } = c
  const input = { ...rest, ...(env ? { environment: environment(project, env) } : {}),
    ...(githubEnvironment === undefined ? {} : { github: githubEnvironment }), ...(howToDeploy === undefined ? {} : { how: howToDeploy }) }
  if (what !== 'add') {
    const place = await mine(project, id), { runId } = await kit.perform(what === 'delete' ? 'place.delete' : 'place.update', what === 'delete' ? { id: place.id } : { id: place.id, ...input }, agent)
    return { id: place.id, name: c.name ?? place.name, runId }
  }
  if (id) throw new ActionError('id is for change and delete.')
  if (!c.name) throw new ActionError('A new place needs a name.')
  const at = input.environment ?? environmentsOf(project).find(e => e.id === 'production')?.id ?? environmentsOf(project).at(-1)!.id
  // Sent twice, it would be there twice.
  const same = (await db.places.where({ projectId: project.id }).toArray()).find(p => isLive(p) && p.environment === at && p.name.toLowerCase() === c.name!.toLowerCase())
  if (same) throw new ActionError(`There is already a “${same.name}” there, with id ${same.id}. Change that one.`, 'conflict')
  const { result, runId } = await kit.perform('place.create', { projectId: project.id, ...input, environment: at }, agent)
  return { id: (result as Place).id, name: c.name, runId }
}

/** One after the other. What went before one that fails is saved, and it says so. */
export async function writePlaces({ projectId, changes }: z.infer<typeof writeInput>, kit: ToolKit, agent: Agent) {
  const project = await db.projects.get(projectId), done: object[] = []
  if (!project || !isLive(project)) throw new ActionError('There is no such project.', 'not_found')
  for (const c of changes) {
    try { done.push({ do: c.do, ...await run(c, project, kit, agent) }) } catch (e) {
      if (!done.length) throw e
      return { ok: false, done, error: `${c.do} ${c.name ?? c.id ?? ''}: ${(e as Error).message}`, note: 'Those in done are saved; this one and what follows aren’t.' }
    }
  }
  return { ok: true, done }
}
