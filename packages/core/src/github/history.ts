import { getKV, setKV } from '../database/db'
import { localDay } from '../model/stats'
import { type GitHub } from './client'
import { github } from './token'
import { GitHubError, splitRepo } from './types'
import type { ContributionDay } from './contributions'
import { nodesOf, type Nodes, type RepoAnswer } from './wire/graph'

/** A repo's commits by day, on its default branch, in the person's own days. The last year comes with the repo's details; older years are read as someone scrolls to them. */

const PAGE = `query($owner:String!,$name:String!,$since:GitTimestamp!,$until:GitTimestamp!,$before:GitTimestamp!,$after:String){
  repository(owner:$owner,name:$name){defaultBranchRef{target{... on Commit{
    page:history(first:100,since:$since,until:$until,after:$after){totalCount pageInfo{hasNextPage endCursor} nodes{committedDate}}
    before:history(until:$before){totalCount}
  }}}}
}`
interface Tip<T> { defaultBranchRef?: { target?: T | null } | null }
interface PageNode { page?: Nodes<{ committedDate: string }>; before?: { totalCount: number } }
/** Above this, asking GitHub for each day's number is less than reading every commit. */
const MANY = 1000

const stamp = (d: Date) => d.toISOString().replace(/\.\d+Z$/, 'Z')
const plus = (d: Date, days: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days)
const daysFrom = (from: Date, to: Date) => { const out: Date[] = []; for (let d = from; d < to; d = plus(d, 1)) out.push(d); return out }

/** Commits by day from `from` up to the midnight `to`, and how many are older than that. */
async function countDays(gh: GitHub, repo: string, from: Date, to: Date): Promise<{ counts: Record<string, number>; before: number }> {
  const { owner, repo: name } = splitRepo(repo)
  const end = (midnight: Date) => stamp(new Date(midnight.getTime() - 1000))
  const counts: Record<string, number> = {}
  let before = 0
  for (let after: string | null = null; ;) {
    const data: RepoAnswer<Tip<PageNode>> = await gh.graphql(PAGE, { owner, name, since: stamp(from), until: end(to), before: end(from), after })
    if (!data?.repository) throw new GitHubError('GitHub’s answer was empty.', 502)
    const tip = data.repository.defaultBranchRef?.target
    before = tip?.before?.totalCount ?? 0
    if ((tip?.page?.totalCount ?? 0) > MANY) break
    for (const c of nodesOf(tip?.page)) { const d = localDay(c.committedDate); counts[d] = (counts[d] ?? 0) + 1 }
    if (!tip?.page?.pageInfo?.hasNextPage) return { counts, before }
    after = tip.page.pageInfo.endCursor
  }
  const days = daysFrom(from, to)
  for (let i = 0; i < days.length; i += 31) {
    const part = days.slice(i, i + 31)
    const data: RepoAnswer<Tip<Record<string, { totalCount: number }>>> = await gh.graphql(`query($owner:String!,$name:String!){repository(owner:$owner,name:$name){defaultBranchRef{target{... on Commit{${
      part.map((d, n) => `d${n}:history(since:"${stamp(d)}",until:"${end(plus(d, 1))}"){totalCount}`).join(' ')}}}}}}`, { owner, name })
    part.forEach((d, n) => { const count = data?.repository?.defaultBranchRef?.target?.[`d${n}`]?.totalCount; if (count) counts[localDay(d)] = count })
  }
  return { counts, before }
}

/** Every day with its shade, against the busiest of them. */
function shade(days: Date[], counts: Record<string, number>): ContributionDay[] {
  const list = days.map(d => localDay(d)).map(date => ({ date, count: counts[date] ?? 0 }))
  const top = Math.max(...list.map(d => d.count))
  return list.map(d => ({ ...d, level: d.count ? Math.ceil((d.count / top) * 4) : 0 }))
}

/** The last 365 days, oldest first. */
export async function commitDays(gh: GitHub, repo: string, now = new Date()): Promise<ContributionDay[]> {
  const tomorrow = plus(now, 1), from = plus(tomorrow, -365)
  return shade(daysFrom(from, tomorrow), (await countDays(gh, repo, from, tomorrow)).counts)
}

/** Whole years that are over, so each is read once. They are joined from last year back. */
export interface OlderCommits { branch: string | null; years: Record<string, Record<string, number>>; /** The first commit is in here. */ done: boolean }
const keyOf = (repo: string) => `github-history:${repo.toLowerCase()}`
export const cachedOlder = (repo: string) => getKV<OlderCommits | null>(keyOf(repo), null)

const running = new Map<string, Promise<void>>()
/** Reads the next older year. */
export function readOlder(repo: string, branch: string | null, client?: GitHub, now = new Date()): Promise<void> {
  const key = keyOf(repo)
  const job = running.get(key) ?? (async () => {
    const kept = await cachedOlder(repo), had = kept?.branch === branch ? kept : null
    let year = now.getFullYear() - 1
    while (had?.years[year]) year--
    if (had?.done && had.years[now.getFullYear() - 1]) return
    const { counts, before } = await countDays(client ?? await github(), repo, new Date(year, 0, 1), new Date(year + 1, 0, 1))
    const years: OlderCommits['years'] = { ...had?.years, [year]: counts }
    while (years[year - 1]) year--
    // Git starts in 2005; a commit dated long before that has a broken clock.
    await setKV(key, { branch, years, done: !before || !!had?.done || year <= 1990 } satisfies OlderCommits)
  })().finally(() => running.delete(key))
  running.set(key, job)
  return job
}

/** The older years as days up to the one before `until`, starting at the first commit once that is known. */
export function olderDays(older: OlderCommits | null | undefined, until: string): { days: ContributionDay[]; done: boolean } {
  const days: ContributionDay[] = []
  const last = Number(until.slice(0, 4))
  let year = older?.years[last] ? last : last - 1
  for (; older?.years[year]; year--) days.unshift(...shade(daysFrom(new Date(year, 0, 1), new Date(year + 1, 0, 1)), older.years[year]).filter(d => d.date < until))
  const done = !!older?.done && days.length > 0
  return { days: done ? fromFirst(days) : days, done }
}

/** Without the empty days before anything happened. */
export const fromFirst = (days: ContributionDay[]) => { const i = days.findIndex(d => d.count); return i < 0 ? [] : days.slice(i) }
