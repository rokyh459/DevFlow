import { getKV, setKV } from '../database/db'
import { type GitHub } from './client'
import { github } from './token'
import { GitHubError } from './types'
import { fromFirst } from './history'
import type { Login, ViewerAnswer } from './wire/graph'

/** Everything the person did on GitHub: the calendar on their profile, over every repo, not only the connected ones. Kept on this device. */

export interface ContributionDay { date: string; count: number; /** 0 to 4, as GitHub shades it. */ level: number }
interface Totals { commits: number; pulls: number; issues: number; reviews: number }
interface Span extends Totals { total: number; /** Oldest first. */ days: ContributionDay[] }
export interface Contributions extends Span {
  login: string; at: string
  /** This calendar year so far: added to the years before it, that is everything. */
  thisYear: Totals & { year: number }
  /** The first year with anything in it. */
  since: number
  /** Years that are over, each read once. */
  past: Record<string, Span>
}

const TOTALS = 'totalCommitContributions totalPullRequestContributions totalIssueContributions totalPullRequestReviewContributions'
const SPAN = `${TOTALS} contributionCalendar{totalContributions weeks{contributionDays{date contributionCount contributionLevel}}}`
const RECENT = `query($from:DateTime!){viewer{login contributionsCollection{contributionYears ${SPAN}} thisYear:contributionsCollection(from:$from){${TOTALS}}}}`
const YEAR = `query($from:DateTime!,$to:DateTime!){viewer{contributionsCollection(from:$from,to:$to){${SPAN}}}}`
const LEVELS = ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE']

interface TotalsNode { totalCommitContributions: number; totalPullRequestContributions: number; totalIssueContributions: number; totalPullRequestReviewContributions: number }
interface DayNode { date: string; contributionCount: number; contributionLevel: string }
interface SpanNode extends TotalsNode { contributionCalendar?: { totalContributions: number; weeks: { contributionDays: DayNode[] }[] }; contributionYears?: number[] }
interface RecentNode extends Login { contributionsCollection?: SpanNode; thisYear: TotalsNode }

const totalsOf = (c: TotalsNode): Totals => ({ commits: c.totalCommitContributions, pulls: c.totalPullRequestContributions, issues: c.totalIssueContributions, reviews: c.totalPullRequestReviewContributions })
function spanOf(c?: SpanNode): Span {
  if (!c?.contributionCalendar) throw new GitHubError('GitHub’s answer was empty.', 502)
  return {
    ...totalsOf(c), total: c.contributionCalendar.totalContributions,
    days: c.contributionCalendar.weeks.flatMap(w => w.contributionDays).map(d => ({ date: d.date, count: d.contributionCount, level: Math.max(0, LEVELS.indexOf(d.contributionLevel)) })),
  }
}

/** The last year, and which years came before it. */
export async function fetchContributions(client?: GitHub, now = new Date()): Promise<Contributions> {
  const year = now.getUTCFullYear()
  const viewer = (await (client ?? await github()).graphql<ViewerAnswer<RecentNode>>(RECENT, { from: `${year}-01-01T00:00:00Z` }))?.viewer
  const recent = spanOf(viewer?.contributionsCollection)
  const { login, thisYear, contributionsCollection } = viewer!
  return { ...recent, login, at: now.toISOString(), thisYear: { ...totalsOf(thisYear), year }, since: Math.min(year, ...(contributionsCollection?.contributionYears ?? [])), past: {} }
}

export const fetchContributionYear = async (year: number, client?: GitHub): Promise<Span> =>
  spanOf((await (client ?? await github()).graphql<ViewerAnswer<{ contributionsCollection?: SpanNode }>>(YEAR, { from: `${year}-01-01T00:00:00Z`, to: `${year}-12-31T23:59:59Z` }))?.viewer?.contributionsCollection)

/** All of it as one run of days, with totals over everything. `complete` once every year is here; until then the totals are the last year's. */
export function allTime(c: Contributions): Span & { complete: boolean } {
  const years = Object.keys(c.past).map(Number).sort((a, b) => a - b), first = c.days[0]?.date ?? ''
  let from = c.thisYear.year
  while (c.past[from - 1]) from--
  const complete = from <= c.since
  // Only years without a gap between them and today: the rest shows once the gap is read.
  const older = years.filter(y => y >= from).flatMap(y => c.past[y].days).filter(d => d.date < first)
  const days = [...(complete ? fromFirst(older) : older), ...c.days]
  if (!complete) return { ...c, days, complete }
  const sum = (key: keyof Totals) => years.reduce((n, y) => n + c.past[y][key], c.thisYear[key])
  return { days, complete, total: days.reduce((n, d) => n + d.count, 0), commits: sum('commits'), pulls: sum('pulls'), issues: sum('issues'), reviews: sum('reviews') }
}

const keyOf = (login: string) => `github-contributions-all:${login.toLowerCase()}`
export const cachedContributions = (login: string) => getKV<Contributions | null>(keyOf(login), null)

let running: Promise<void> | null = null
/** Reads the last year again when what is kept is older than `maxAge`, then the years before it that aren't here yet, newest first. */
export function refreshContributions(login: string, maxAge = 15 * 60_000): Promise<void> {
  running ??= (async () => {
    let kept = await cachedContributions(login)
    if (!kept || Date.now() - Date.parse(kept.at) >= maxAge) {
      kept = { ...await fetchContributions(), past: kept?.past ?? {} }
      await setKV(keyOf(login), kept)
    }
    for (let year = kept.thisYear.year - 1; year >= kept.since; year--) {
      if (kept.past[year]) continue
      kept = { ...kept, past: { ...kept.past, [year]: await fetchContributionYear(year) } }
      await setKV(keyOf(login), kept)
    }
  })().finally(() => { running = null })
  return running
}

/** Days in a row with something on them, up to today. Today may still be empty without ending it. */
export function streak(days: ContributionDay[]): { now: number; longest: number; /** The last day of the longest one. */ longestEnd: string | null } {
  let run = 0, longest = 0, longestEnd: string | null = null
  for (const d of days) { run = d.count ? run + 1 : 0; if (run > longest) { longest = run; longestEnd = d.date } }
  const past = days.length && !days[days.length - 1].count ? days.slice(0, -1) : days
  let now = 0
  while (now < past.length && past[past.length - 1 - now].count) now++
  return { now, longest, longestEnd }
}
