import type { Contributor } from './reads'

/* What the Insights view shows, worked out from GitHub's weekly numbers per contributor. */

export const WEEK = 7 * 86_400_000
export interface Week { at: number; commits: number; additions: number; deletions: number }
export interface Person { login: string; commits: number; additions: number; deletions: number; weeks: number[] }
export interface Totals { commits: number; additions: number; deletions: number; people: number }
export interface Insight {
  weeks: Week[]
  people: Person[]
  now: Totals
  /** The same length of time just before, to compare with; null for all time. */
  before: Totals | null
}

const sum = (ws: { commits: number; additions: number; deletions: number }[]) => ws.reduce((t, w) => ({ commits: t.commits + w.commits, additions: t.additions + w.additions, deletions: t.deletions + w.deletions }), { commits: 0, additions: 0, deletions: 0 })

/**
 * The weeks within `days` of `now` (all of them when days is null): the repo's totals each week, each person's
 * share of them, and the period before to compare with.
 */
export function insightOf(list: Contributor[], days: number | null, now = Date.now()): Insight {
  const all = [...new Set(list.flatMap(c => c.weeks.map(w => w.at)))].sort((a, b) => a - b)
  const firstActive = all.find(at => list.some(c => c.weeks.some(w => w.at === at && w.commits))) ?? all[0] ?? now
  const from = days === null ? firstActive : now - days * 86_400_000
  const inRange = (at: number) => at + WEEK > from && at <= now
  const ats = all.filter(inRange)
  const weeks: Week[] = ats.map(at => ({ at, ...sum(list.map(c => c.weeks.find(w => w.at === at) ?? { commits: 0, additions: 0, deletions: 0 })) }))
  const people: Person[] = list.map(c => {
    const mine = c.weeks.filter(w => inRange(w.at))
    return { login: c.login, ...sum(mine), weeks: ats.map(at => mine.find(w => w.at === at)?.commits ?? 0) }
  }).filter(p => p.commits || p.additions || p.deletions)
  const totals = (ps: { commits: number; additions: number; deletions: number }[]): Totals => ({ ...sum(ps), people: ps.filter(p => p.commits).length })
  let before: Totals | null = null
  if (days !== null) {
    const start = from - days * 86_400_000
    before = totals(list.map(c => sum(c.weeks.filter(w => w.at + WEEK > start && w.at + WEEK <= from))))
  }
  return { weeks, people, now: totals(people), before }
}

/** Percent change, rounded; undefined when there is nothing to compare with. */
export const change = (now: number, before: number | undefined) => (before === undefined || before === 0 ? undefined : Math.round(((now - before) / before) * 100))
