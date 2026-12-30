import type { GitHub } from '../client'
import { nodesOf, type GitAuthor, type Nodes, type RepoAnswer } from '../wire/graph'
import type { RestContributorStats } from '../wire/safety'
import { gh } from './cache'
import { commits } from './code'

/* ── Insights ── */

export interface Contributor { login: string; avatar: string | null; commits: number; additions: number; deletions: number; weeks: { at: number; commits: number; additions: number; deletions: number }[] }
/**
 * Who wrote the default branch: each person's commits and lines added and removed, as GitHub counts them.
 * GitHub works the numbers out the first time they're asked for (202), so this asks again for a while.
 */
export async function contributorStats(repo: string, client?: GitHub, wait = (ms: number) => new Promise(r => setTimeout(r, ms))): Promise<Contributor[] | null> {
  const g = await gh(client)
  for (let attempt = 0; attempt < 6; attempt++) {
    const r = await g.call<RestContributorStats[] | object>('GET', `/repos/${repo}/stats/contributors`)
    if (Array.isArray(r)) {
      return (r as RestContributorStats[]).flatMap(c => c?.author ? [{ ...c, author: c.author }] : []).map(c => ({
        login: c.author.login, avatar: c.author.avatar_url ?? null, commits: c.total ?? 0,
        additions: (c.weeks ?? []).reduce((n, w) => n + (w.a ?? 0), 0),
        deletions: (c.weeks ?? []).reduce((n, w) => n + (w.d ?? 0), 0),
        weeks: (c.weeks ?? []).map(w => ({ at: w.w * 1000, commits: w.c ?? 0, additions: w.a ?? 0, deletions: w.d ?? 0 })),
      })).sort((a, b) => b.additions - a.additions)
    }
    await wait(1500 * (attempt + 1))
  }
  return null
}

/** Who made the commits of any branch, from its latest commits (up to 500): for branches GitHub has no stats for. */
export async function branchAuthors(repo: string, ref: string, client?: GitHub): Promise<{ login: string; commits: number }[]> {
  const counts = new Map<string, number>()
  for (let page = 1; page <= 5; page++) {
    const r = await commits(repo, ref, page, undefined, client)
    for (const c of r.items) { const who = c.author ?? 'Someone'; counts.set(who, (counts.get(who) ?? 0) + 1) }
    if (!r.more) break
  }
  return [...counts].map(([login, n]) => ({ login, commits: n })).sort((a, b) => b.commits - a.commits)
}

/* ── The last commit of each file in a folder, as GitHub's file list shows it ── */

export interface LastCommit { sha: string; message: string; date: string; author: string | null; login: string | null }
export interface FolderCommits { head: LastCommit | null; total: number; byPath: Record<string, LastCommit> }
const LAST = 'oid messageHeadline committedDate author{name user{login}}'
interface LastNode { oid: string; messageHeadline?: string; committedDate: string; author?: GitAuthor | null }
/** `top`, and `f0`, `f1` … for the paths asked for. */
type FolderNode = Record<string, Nodes<LastNode> | undefined>
const toLast = (n?: LastNode): LastCommit | null => n ? { sha: n.oid, message: n.messageHeadline ?? '', date: n.committedDate, author: n.author?.user?.login ?? n.author?.name ?? null, login: n.author?.user?.login ?? null } : null

/**
 * For a folder at a ref: its latest commit, how many commits touched it, and the latest commit of each path in it.
 * One GraphQL request for every 60 paths.
 */
export async function folderCommits(repo: string, ref: string, folder: string, paths: string[], client?: GitHub): Promise<FolderCommits> {
  const [owner, name] = repo.split('/')
  const g = await gh(client)
  const byPath: Record<string, LastCommit> = {}
  let head: LastCommit | null = null, total = 0
  const chunks: string[][] = []
  for (let i = 0; i < Math.max(paths.length, 1); i += 60) chunks.push(paths.slice(i, i + 60))
  await Promise.all(chunks.map(async (chunk, ci) => {
    const fields = chunk.map((p, i) => `f${i}:history(first:1,path:${JSON.stringify(p)}){nodes{${LAST}}}`).join(' ')
    const here = ci === 0 ? `top:history(first:1${folder ? `,path:${JSON.stringify(folder)}` : ''}){totalCount nodes{${LAST}}}` : ''
    const q = `query($owner:String!,$name:String!,$ref:String!){repository(owner:$owner,name:$name){object(expression:$ref){... on Commit{${here} ${fields}}}}}`
    const d = await g.graphql<RepoAnswer<{ object?: FolderNode | null }>>(q, { owner, name, ref })
    const o = d?.repository?.object
    if (!o) return
    if (o.top) { head = toLast(nodesOf(o.top)[0]); total = o.top.totalCount ?? 0 }
    chunk.forEach((p, i) => { const c = toLast(nodesOf(o[`f${i}`])[0]); if (c) byPath[p] = c })
  }))
  return { head, total, byPath }
}

/** The languages of the code, in bytes, biggest first. */
export async function languages(repo: string, client?: GitHub): Promise<{ name: string; bytes: number }[]> {
  const r = (await (await gh(client)).call<Record<string, number>>('GET', `/repos/${repo}/languages`)) ?? {}
  return Object.entries(r).map(([name, bytes]) => ({ name, bytes })).sort((a, b) => b.bytes - a.bytes)
}
