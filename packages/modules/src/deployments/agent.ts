import { z } from 'zod'
import { ActionError } from '@devflow/core/actions/registry'
import type { ToolKit } from '@devflow/core/agent/kit'
import { db } from '@devflow/core/database/db'
import { checkText, keptChecks } from '@devflow/core/deployments/check'
import { refreshDeployments } from '@devflow/core/deployments/github'
import { historyOf, liveOf, type Past } from '@devflow/core/deployments/history'
import { environmentsOf } from '@devflow/core/model/environments'
import { isLive } from '@devflow/core/model/plan'
import { DEPLOY_RESULT } from '@devflow/core/model/schemas/deployments'
import { isOn } from '@devflow/core/modules/flags'
import { getAuth } from '@devflow/core/session'
import { writePlaces, writeInput } from './writePlaces'

/* Agents see where a project runs, keep that list, and write down what they deployed. Nothing here deploys, and nothing is said of its credentials. */

const PAGE = 20
const read = z.object({ projectId: z.string().min(1), environment: z.string().optional().describe('Id or name; all without it') }).strict()
const add = z.object({
  placeId: z.string().min(1).describe('From deployments'), version: z.string().trim().min(1).max(100), result: z.enum(DEPLOY_RESULT).default('succeeded'),
  at: z.iso.datetime({ offset: true }).optional().describe('Now without it'), note: z.string().max(2000).optional(), url: z.string().max(2000).optional(),
}).strict()

const filled = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v !== null && v !== undefined))
const told = (p: Past) => filled({ version: p.version, result: p.result, at: p.at, by: p.who, branch: p.branch, note: p.note, url: p.url })

export async function readPlaces({ projectId, environment }: z.infer<typeof read>) {
  const project = await db.projects.get(projectId)
  if (!project || !isLive(project)) throw new ActionError('There is no such project.', 'not_found')
  const said = environment?.trim().toLowerCase(), envs = environmentsOf(project), asked = envs.filter(e => !said || e.id === said || e.name.toLowerCase() === said)
  if (!asked.length) throw new ActionError(`This project has no environment “${environment}”. It has: ${envs.map(e => e.name).join(', ')}.`, 'not_found')
  const places = (await db.places.where({ projectId }).toArray()).filter(p => isLive(p) && asked.some(e => e.id === p.environment)).sort((a, b) => a.order - b.order)
  const deploys = (await db.deploys.where({ projectId }).toArray()).filter(isLive)
  const github = (project.repo || places.some(p => p.repo)) && isOn('github.repos') && await getAuth() ? (await refreshDeployments(project)).now : null
  const history = historyOf(places, deploys, github), checks = await keptChecks()
  const onGitHub = [github, ...Object.values(github?.others ?? {})].flatMap(r => (r?.environments.length ? [{ repo: r.repo, environments: r.environments }] : []))
  return {
    environments: asked.map(e => ({ id: e.id, name: e.name, places: places.filter(p => p.environment === e.id).map(p => {
      const live = liveOf(history, p.id), check = checks[p.id]?.url === p.url ? checks[p.id] : undefined
      return {
        ...filled({ id: p.id, name: p.name, platform: p.platform, url: p.url, repo: p.repo, branch: p.branch, githubEnvironment: p.github, howToDeploy: p.how }), ...(live ? { live: told(live) } : {}),
        ...(check ? { check: { says: checkText(check), at: check.at, since: check.since } } : {}), history: history.filter(h => h.place.id === p.id).slice(0, PAGE).map(told),
      }
    }) })),
    ...(onGitHub.length ? { onGitHub } : {}), ...(github?.error ? { githubNotRead: github.error } : {}),
  }
}

export function addDeploymentTools(kit: ToolKit) {
  kit.add('deployments', 'Where a project runs', 'By environment: what runs there, its address, what is live, how to deploy it, and the last deploys.', read,
    { readOnlyHint: true, openWorldHint: true }, async i => readPlaces(await kit.resolveIds(i, false)))
  kit.add('deployment_place_write', 'Change where a project runs',
    'Add, change or delete places in a project’s Deployments tab. Only what you pass changes; an empty text clears it. It deploys nothing.',
    writeInput, { destructiveHint: true, openWorldHint: false }, async (i, agent) => writePlaces(await kit.resolveIds(i, false), kit, agent), ['place.create', 'place.update', 'place.delete'])
  kit.add('deployment_add', 'Write down a deploy', 'After you deployed something outside GitHub, or when the person says so. It deploys nothing.', add, { destructiveHint: false, openWorldHint: false },
    async ({ at, ...i }, agent) => {
      const place = await db.places.get(i.placeId)
      if (!place || !isLive(place)) throw new ActionError('There is no such place. See deployments.', 'not_found')
      return (await kit.perform('deploy.create', { ...i, projectId: place.projectId, at: at ? new Date(at).toISOString() : new Date().toISOString() }, agent)).summary
    }, ['deploy.create'])
}
