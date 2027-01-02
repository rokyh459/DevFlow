import { db, getKV, setKV } from '../database/db'
import type { GitHub } from '../github/client'
import { github } from '../github/token'
import { splitRepo } from '../github/types'
import { nodesOf, type Login, type Nodes } from '../github/wire/graph'
import type { Place, Project } from '../model/schemas'

/* The deployments GitHub knows of: those of Vercel, Netlify and others, and of workflows with an `environment`. Kept on this device only. */

export type DeployResult = 'succeeded' | 'failed' | 'running' | 'cancelled'
export interface GhDeploy { id: number; result: DeployResult; version: string; branch: string; who: string | null; at: string; site: string; url: string }
export interface GhDeployments { repo: string; at: string; environments: string[]; /** By the environment's name there, the newest first. */ items: Record<string, GhDeploy[]>; error?: string
  /** Of places that have a repo of their own, by its name in small letters. */
  others?: Record<string, GhDeployments>
}

const KEEP = 30, MOST = 50
const RESULT: Record<string, DeployResult> = { ACTIVE: 'succeeded', SUCCESS: 'succeeded', INACTIVE: 'succeeded', FAILURE: 'failed', ERROR: 'failed', ABANDONED: 'cancelled', DESTROYED: 'cancelled' }
interface Node {
  databaseId: number; state?: string | null; createdAt: string; commitOid: string; ref?: { name: string; prefix: string } | null; creator?: Login | null
  latestStatus?: { state: string; environmentUrl?: string | null; logUrl?: string | null } | null
}
const NODE = 'nodes{databaseId state createdAt commitOid ref{name prefix} creator{login} latestStatus{state environmentUrl logUrl}}'
const web = (url?: string | null) => (url && /^https?:\/\//.test(url) ? url : '')
const toDeploy = (repo: string, n: Node): GhDeploy => {
  const tag = n.ref?.prefix === 'refs/tags/'
  return {
    id: n.databaseId, result: RESULT[n.latestStatus?.state ?? n.state ?? ''] ?? 'running', version: tag ? n.ref!.name : n.commitOid.slice(0, 7), branch: tag ? '' : n.ref?.name ?? '',
    who: n.creator?.login ?? null, at: n.createdAt, site: web(n.latestStatus?.environmentUrl), url: web(n.latestStatus?.logUrl) || `https://github.com/${repo}/commit/${n.commitOid}`,
  }
}

/** Each environment is asked for on its own: the previews of a busy repo would hide what went to production. */
export async function readDeployments(repo: string, wanted: readonly string[], client?: GitHub): Promise<GhDeployments> {
  const gh = client ?? await github(), { owner, repo: name } = splitRepo(repo)
  const ask = async (names: readonly string[]) => (await gh.graphql<{ repository: { environments?: Nodes<{ name: string }> } & Record<string, Nodes<Node>> }>(
    `query($owner:String!,$name:String!${names.map((_, i) => `,$e${i}:[String!]`).join('')}){repository(owner:$owner,name:$name){environments(first:${MOST}){nodes{name}}
    ${names.map((_, i) => `d${i}:deployments(environments:$e${i},first:${KEEP},orderBy:{field:CREATED_AT,direction:DESC}){${NODE}}`).join('\n')}}}`,
    { owner, name, ...Object.fromEntries(names.map((e, i) => [`e${i}`, [e]])) })).repository
  // Before anything here is of one of them, all are read: they are what the tab offers to add.
  const first = await ask(wanted), environments = nodesOf(first.environments).map(e => e.name), names = wanted.length ? wanted : environments.slice(0, 10)
  const answer = wanted.length || !names.length ? first : await ask(names)
  return { repo, at: new Date().toISOString(), environments, items: Object.fromEntries(names.map((e, i) => [e, nodesOf(answer[`d${i}`]).map(n => toDeploy(repo, n))])) }
}

const keyOf = (projectId: string) => `deployments:${projectId}`, low = (repo?: string | null) => repo?.toLowerCase() ?? '', MOST_REPOS = 6
/** What was read of the repo a place is deployed from. */
export const readOf = (read: GhDeployments | null | undefined, p: Pick<Place, 'repo'>) => (p.repo && low(p.repo) !== low(read?.repo) ? read?.others?.[low(p.repo)] : read)
/** The deploys there that are of this place. */
export const deploysOf = (read: GhDeployments | null | undefined, p: Pick<Place, 'repo' | 'github'>): GhDeploy[] | undefined => readOf(read, p)?.items[p.github]

/** What was read last. Nothing when that was another repo. */
export async function keptDeployments(project: Pick<Project, 'id' | 'repo'>): Promise<GhDeployments | null> {
  const kept = await getKV<GhDeployments | null>(keyOf(project.id), null)
  return kept && low(kept.repo) === low(project.repo) ? kept : null
}
/** Reads them again, also those of the repos its places have of their own. When that fails, what was there stays, with why. */
export async function refreshDeployments(project: Pick<Project, 'id' | 'repo'>, client?: GitHub): Promise<{ before: GhDeployments | null; now: GhDeployments }> {
  const before = await keptDeployments(project), places = await db.places.where('projectId').equals(project.id).filter(p => !p.deletedAt).toArray()
  const own = project.repo ?? '', read = async (repo: string, was?: GhDeployments | null): Promise<GhDeployments> => {
    const names = places.filter(p => p.github && low(p.repo || own) === low(repo)).map(p => p.github), none = { repo, at: new Date().toISOString(), environments: [], items: {} }
    if (!repo) return none
    try { return await readDeployments(repo, [...new Set(names)].slice(0, 20), client) } catch (e) { return { ...none, ...was, at: none.at, error: (e as Error).message } }
  }
  const others = [...new Map(places.filter(p => p.repo && low(p.repo) !== low(own)).map(p => [low(p.repo), p.repo])).entries()].slice(0, MOST_REPOS)
  const [main, ...rest] = await Promise.all([read(own, before), ...others.map(([key, repo]) => read(repo, before?.others?.[key]))])
  const now: GhDeployments = { ...main, others: Object.fromEntries(rest.map((r, i) => [others[i][0], r])) }, failed = rest.find(r => r.error)
  if (!now.error && failed) now.error = `${failed.repo}: ${failed.error}`
  await setKV(keyOf(project.id), now)
  return { before, now }
}
