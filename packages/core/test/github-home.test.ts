import { expect, it } from 'vitest'
import { allTime, fetchContributions, fetchContributionYear, streak } from '@devflow/core/github/contributions'
import { GitHub } from '@devflow/core/github/client'
import { cachedOlder, commitDays, olderDays, readOlder } from '@devflow/core/github/history'
import { githubEvents } from '@devflow/core/github/feed'
import { FakeGitHub } from '../../../tests/support/fakeGitHub'

it('reads the year of contributions', async () => {
  const c = await fetchContributions(new GitHub('t', new FakeGitHub().fetch))
  expect(c).toMatchObject({ login: 'octo', commits: 812, pulls: 64 })
  expect(c.days).toHaveLength(365)
  expect(c.total).toBe(c.days.reduce((n, d) => n + d.count, 0))
  expect(Math.max(...c.days.map(d => d.level))).toBe(4)
})

it('a streak survives a day that isn’t over', () => {
  const days = (...counts: number[]) => counts.map((count, i) => ({ date: `2026-01-0${i + 1}`, count, level: 0 }))
  expect(streak(days(1, 1, 1, 0, 2, 3, 0))).toEqual({ now: 2, longest: 3, longestEnd: '2026-01-03' })
  expect(streak(days(1, 0, 0))).toEqual({ now: 0, longest: 1, longestEnd: '2026-01-01' })
  expect(streak([])).toEqual({ now: 0, longest: 0, longestEnd: null })
})

it('the feed joins commits in a row and keeps the newest', () => {
  const commit = (sha: string, date: string, login = 'a') => ({ sha, date, login, author: login, message: `${sha}\n\nmore`, url: 'u' })
  const pull = { number: 3, title: 'P', url: 'u', author: 'b', createdAt: '2026-01-02T10:00:00Z', mergedAt: '2026-01-05T10:00:00Z', closedAt: '2026-01-05T10:00:00Z' }
  const snap: any = { repo: 'o/r', commits: [commit('c4', '2026-01-04T10:00:00Z'), commit('c3', '2026-01-03T10:00:00Z'), commit('c1', '2026-01-01T10:00:00Z', 'z')], pulls: [pull], issues: [] }
  expect(githubEvents([snap], 9).map(e => [e.kind, e.title, e.count])).toEqual([['pull-merged', 'P', 1], ['commit', 'c4', 2], ['pull-opened', 'P', 1], ['commit', 'c1', 1]])
  expect(githubEvents([snap], 2)).toHaveLength(2)
})

it('a repo’s year counts its own commits by day, and a busy repo uses GitHub’s count', async () => {
  const gh = new FakeGitHub()
  gh.addRepo('o/r', { files: { 'a.txt': '1' } })
  gh.push('o/r', { 'a.txt': '2' }, 'two')
  const days = (await commitDays(new GitHub('t', gh.fetch), 'o/r'))!
  expect(days).toHaveLength(365)
  expect(days[364].count).toBe(2)
  expect(days[364].level).toBe(4)
  expect(days.slice(0, 364).every(d => !d.count && !d.level)).toBe(true)

  // Over 1,000: each day's own number is asked for.
  const busy = { graphql: async (query: string) => ({ repository: { defaultBranchRef: { target: query.includes('before:') ? { page: { totalCount: 5000, pageInfo: { hasNextPage: true, endCursor: 'x' }, nodes: [] }, before: { totalCount: 0 } }
    : Object.fromEntries([...query.matchAll(/(d\d+):history\(since:"([^"]+)"/g)].map(([, key, since]) => [key, { totalCount: new Date(since).getDate() === 14 && new Date(since).getMonth() === 11 ? 8 : 0 }])) } } }) } as unknown as GitHub
  const counted = await commitDays(busy, 'o/r', new Date(2026, 11, 17, 12))
  expect(counted.filter(d => d.count)).toEqual([{ date: '2026-12-14', count: 8, level: 4 }])
})

it('older commits are read a year at a time, back to the first one', async () => {
  const fake = new FakeGitHub(), gh = new GitHub('t', fake.fetch), now = new Date(2026, 11, 17, 12)
  fake.addRepo('o/old', { files: { 'a.txt': '1' } })
  fake.push('o/old', { 'a.txt': '2' }, 'two')
  const repo = fake.repos.get('o/old')!, tip = repo.commits.get(repo.refs.get('main')!)!
  tip.date = new Date(2025, 2, 3, 12).toISOString()
  repo.commits.get(tip.parent!)!.date = new Date(2023, 5, 10, 12).toISOString()
  const read = async () => { await readOlder('o/old', 'main', gh, now); return olderDays(await cachedOlder('o/old'), '2025-12-18') }
  const first = await read()
  expect([first.done, first.days[0].date, first.days[first.days.length - 1].date]).toEqual([false, '2025-01-01', '2025-12-17'])
  expect(first.days.filter(d => d.count)).toEqual([{ date: '2025-03-03', count: 1, level: 4 }])
  expect((await read()).done).toBe(false) // 2024 is empty, and there is still something before it
  const all = await read()
  expect([all.done, all.days[0].date]).toEqual([true, '2023-06-10'])
  const calls = fake.calls.length
  await read()
  expect(fake.calls.length).toBe(calls)
})

it('contributions join into one run of days with totals over everything', async () => {
  const gh = new GitHub('t', new FakeGitHub().fetch)
  const recent = await fetchContributions(gh), year = recent.thisYear.year
  expect(allTime(recent)).toMatchObject({ complete: false, commits: 812, total: recent.total })
  const all = allTime({ ...recent, past: { [year - 1]: await fetchContributionYear(year - 1, gh), [year - 2]: await fetchContributionYear(year - 2, gh) } })
  expect(all).toMatchObject({ complete: true, commits: 812 * 3 })
  expect(all.days[0].date.slice(0, 4)).toBe(String(year - 2))
  const dates = all.days.map(d => Date.parse(d.date))
  expect(dates.every((d, i) => !i || d - dates[i - 1] === 86_400_000)).toBe(true)
})
