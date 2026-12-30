import { expect, it } from 'vitest'
import { mentions, refreshRepo } from '@devflow/core/github/automation'
import { freshAuth, renewal } from '@devflow/core/github/token'
import { parseRepo } from '@devflow/core/github/types'
import { cachedSnapshot, parseGitHubUrl } from '@devflow/core/github/repo'
import { refreshDetails, weekRanges } from '@devflow/core/github/details'
import { ctx, project } from '../../../tests/support/helpers'
import { signIn, waitForToken } from '@devflow/core/github/auth'
import { getAuth, setAuth } from '@devflow/core/session'
import { REPO, setup } from './support/github'

it('reads addresses', () => {
  expect(parseRepo('https://github.com/a/b.git')).toBe('a/b')
  expect(parseRepo('git@github.com:a/b.c.git')).toBe('a/b.c')
  expect(parseRepo('a/b')).toBe('a/b')
  expect(parseRepo('https://evil.com/a/b')).toBeNull()
  expect(parseRepo('nope')).toBeNull()
  expect(parseGitHubUrl('https://github.com/a/b/pull/12/files')).toEqual({ repo: 'a/b', kind: 'pr', ref: '12' })
  expect(parseGitHubUrl('https://github.com/a/b/tree/feat/x')).toMatchObject({ kind: 'branch', ref: 'feat/x' })
  expect(parseGitHubUrl('https://github.com/settings/tokens')).toBeNull()
  expect(mentions('df-1-login', ['DF-1'])).toBe(true)
  expect(mentions('PDF-1 and DF-12', ['DF-1'])).toBe(false)
})

it('finds what was read of a repo, however its name is written', async () => {
  await setup()
  expect((await cachedSnapshot('Octo/APP'))?.repo).toBe(REPO)
  expect(await cachedSnapshot('octo/ap')).toBeNull()
  expect(await cachedSnapshot(null)).toBeNull()
})

it('reads the details of a repo, and keeps them through the next refresh', async () => {
  const { refresh } = await setup()
  const real = ctx.gh.now
  ctx.gh.now = () => new Date(Date.now() - 8 * 86_400_000).toISOString()
  ctx.gh.push(REPO, { 'a.txt': '1' }, 'last week')
  ctx.gh.now = real
  ctx.gh.push(REPO, { 'b.txt': '1' }, 'on a branch', 'feature')
  ctx.gh.push(REPO, { 'a.txt': '2' }, 'on main')
  const run = (name: string, conclusion: string | null) => ({ __typename: 'CheckRun', name, status: conclusion ? 'COMPLETED' : 'IN_PROGRESS', conclusion })
  ctx.gh.repo(REPO).checks = [run('skipped', 'SKIPPED'), run('test', 'SUCCESS'), run('deploy', null), run('lint', 'FAILURE'), { __typename: 'StatusContext', context: 'ci/old', state: 'SUCCESS' }]
  await refresh()
  await refreshDetails((await cachedSnapshot(REPO))!)
  const { details } = (await cachedSnapshot(REPO))!
  expect(details!.weeks.map(w => w.commits).slice(-2)).toEqual([1, 2]) // the first commit and "on main" are today's
  expect(details!.branches.feature).toMatchObject({ ahead: 1, behind: 1 })
  expect(details!.checksState).toBe('failing')
  expect(details!.checks.map(c => [c.name, c.state])).toEqual([['lint', 'failing'], ['deploy', 'running'], ['test', 'passing'], ['ci/old', 'passing'], ['skipped', 'skipped']])
  expect(details!.contributors).toMatchObject([{ login: 'octo' }])
  await refresh()
  expect((await cachedSnapshot(REPO))!.details).toEqual(details)
})

it('reads the details of an empty repo', async () => {
  ctx.gh.addRepo(REPO)
  await refreshRepo(await project({ repo: REPO }))
  await refreshDetails((await cachedSnapshot(REPO))!)
  expect((await cachedSnapshot(REPO))!.details).toMatchObject({ weeks: [], checks: [], checksState: null, contributors: [], totalCommits: 0 })
})

it('counts weeks back from tonight without gaps', () => {
  const weeks = weekRanges(new Date(2026, 11, 16, 15))
  expect(weeks).toHaveLength(12)
  expect(weeks[11]).toEqual({ from: new Date(2026, 11, 10), to: new Date(2026, 11, 16, 23, 59, 59) })
  weeks.slice(1).forEach((w, i) => expect(w.from.getTime() - weeks[i].to.getTime()).toBe(1000))
})

it('signs in with a code', async () => {
  let n = 0
  const answers = [{ error: 'authorization_pending' }, { error: 'slow_down' }, { access_token: 'gho_x' }]
  const waits: number[] = []
  const f: typeof fetch = async (url, init) => String(url).includes('access_token') ? new Response(JSON.stringify(answers[n++])) : ctx.gh.fetch(url, init)
  const code = { deviceCode: 'd', userCode: 'u', verificationUri: '', expiresAt: Date.now() + 1e6, interval: 5 }
  await waitForToken(code, new AbortController().signal, f, async ms => { waits.push(ms) })
  expect(waits).toEqual([5000, 5000, 10000])
  expect(await getAuth()).toMatchObject({ login: 'octo', token: 'gho_x', method: 'oauth' })
})

it('keeps waiting for a code through a lost connection, and doesn’t lose the token to one', async () => {
  let n = 0, users = 0
  const f: typeof fetch = async (url, init) => {
    if (String(url).includes('access_token')) {
      if (++n === 1) throw new TypeError('Failed to fetch')
      return n === 2 ? new Response('', { status: 502 }) : new Response(JSON.stringify({ access_token: 'gho_y' }))
    }
    if (String(url).endsWith('/user') && !users++) throw new TypeError('Failed to fetch')
    return ctx.gh.fetch(url, init)
  }
  const code = { deviceCode: 'd', userCode: 'u', verificationUri: '', expiresAt: Date.now() + 1e6, interval: 5 }
  await waitForToken(code, new AbortController().signal, f, async () => {})
  expect([n, users > 1]).toEqual([3, true])
  expect(await getAuth()).toMatchObject({ token: 'gho_y' })
})

it('renews a sign-in that is about to run out, and keeps the rest of it', async () => {
  const gh = (url: any, init: any) => ctx.gh.fetch(url, init)
  await signIn('gho_old', 'oauth', gh, renewal({ refresh_token: 'ghr_1', expires_in: 60 }))
  const sent: any[] = []
  const f: typeof fetch = async (_url, init) => { sent.push(JSON.parse(String(init!.body))); return new Response(JSON.stringify({ access_token: 'gho_new', refresh_token: 'ghr_2', expires_in: 28800 })) }
  expect(await freshAuth(f)).toMatchObject({ token: 'gho_new', refreshToken: 'ghr_2', login: 'octo', method: 'oauth' })
  await freshAuth(f) // good for hours now
  expect(sent).toHaveLength(1)
  expect(sent[0]).toMatchObject({ grant_type: 'refresh_token', refresh_token: 'ghr_1' })
  expect(sent[0]).not.toHaveProperty('client_secret')
  expect(await getAuth()).toMatchObject({ token: 'gho_new', refreshToken: 'ghr_2' })
})

it('says so when a sign-in can no longer be renewed, and waits when offline', async () => {
  const old = { token: 'gho_old', login: 'octo', name: null, avatarUrl: null, method: 'oauth' as const, refreshToken: 'ghr_1', expiresAt: Date.now() - 1 }
  await setAuth(old)
  await expect(freshAuth(async () => new Response(JSON.stringify({ error: 'bad_refresh_token' })))).rejects.toThrow(/sign in again/i)
  await expect(freshAuth(async () => { throw new TypeError('offline') })).rejects.toThrow(/reach GitHub/)
  expect(await getAuth()).toMatchObject({ refreshToken: 'ghr_1' })
})
