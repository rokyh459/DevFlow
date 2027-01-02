import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { answers, checkPlaces, FAILS, keptChecks, nextCheck } from '@devflow/core/deployments/check'
import { askHelperWith } from '@devflow/core/databases/client'
import { shared } from '@devflow/core/database/shared'
import type { Place } from '@devflow/core/model/schemas'
import { downNotices, failedNotices, watchDeployments } from '../src/deployments/watch'
import type { GhDeploy, GhDeployments } from '@devflow/core/deployments/github'
import { execute, project } from '../../../tests/support/helpers'

const allowed = new Set<string>()
beforeEach(() => {
  allowed.clear()
  vi.stubGlobal('location', { protocol: 'chrome-extension:' })
  vi.stubGlobal('chrome', { ...globalThis.chrome, permissions: { contains: async ({ origins }: { origins: string[] }) => origins.every(o => allowed.has(o)) } })
})
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })
const place = async (projectId: string, over: object = {}): Promise<Place> => (await execute('place.create', { projectId, name: 'Website', url: 'https://shop.example', ...over })).result as Place
const told = async () => (await shared.notifications.toArray()).map(n => `${n.kind} ${n.title}`)

it('a page that asks to sign in answers, one that is gone or broken doesn’t', () => {
  expect([200, 204, 302, 401, 403].every(answers)).toBe(true)
  expect([404, 410, 500, 503].some(answers)).toBe(false)
})

it('since when is kept until it changes, and another address starts over', () => {
  const one = nextCheck('a', 500, undefined, '1'), two = nextCheck('a', null, one, '2'), up = nextCheck('a', 200, two, '3')
  expect(two).toEqual({ url: 'a', ok: false, status: null, at: '2', since: '1', fails: 2 })
  expect(up).toMatchObject({ ok: true, since: '3', fails: 0 })
  expect(nextCheck('b', 500, two, '4')).toMatchObject({ since: '4', fails: 1 })
})

it('only an address the person allowed is asked', async () => {
  const p = await project(), site = await place(p.id), other = await place(p.id, { url: 'https://api.example' }), send = vi.fn(async () => 200)
  allowed.add('https://shop.example/*')
  expect(Object.keys(await checkPlaces([site, other], send))).toEqual([site.id])
  expect(send).toHaveBeenCalledTimes(1)
  // What is known of a place that is gone for good goes too.
  await execute('place.delete', { id: site.id })
  await execute('trash.empty', {})
  allowed.add('https://api.example/*')
  expect(Object.keys(await checkPlaces([other], send))).toEqual([other.id])
})

it('when the helper on this computer is what fails, nothing is said of the address', async () => {
  vi.stubGlobal('location', { protocol: 'tauri:' })
  allowed.add('https://shop.example/*')
  let message = 'DevFlow’s helper isn’t installed on this computer.'
  askHelperWith(async () => { throw new Error(message) })
  const site = await place((await project()).id)
  expect(await checkPlaces([site])).toEqual({})
  message = 'Nothing answers at shop.example. Is the server running?'
  expect((await checkPlaces([site]))[site.id]).toMatchObject({ ok: false, status: null })
  askHelperWith(null)
})

it('Production is asked every five minutes, and it is told once that it is down', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-01T10:00:00Z') })
  let status = 500
  const asked: string[] = []
  vi.stubGlobal('fetch', async (url: string) => { asked.push(url); return new Response(null, { status }) })
  allowed.add('https://shop.example/*').add('https://staging.example/*').add('http://localhost/*')
  const p = await project()
  await place(p.id); await place(p.id, { environment: 'staging', url: 'https://staging.example' }); await place(p.id, { url: 'http://localhost:3000' })
  const later = async (minutes: number) => { vi.setSystemTime(Date.now() + minutes * 60_000); await watchDeployments({ read: false }) }
  await later(0)
  await later(1)
  expect(asked).toEqual(['https://shop.example'])
  expect(await told()).toEqual([])
  await later(5)
  await later(5)
  expect(await told()).toEqual(['app.place_down Website doesn’t answer'])
  // Up, and down again: that is another time.
  status = 200; await later(5)
  expect(Object.values(await keptChecks())).toMatchObject([{ ok: true }])
  status = 503; await later(5); await later(5)
  expect(await told()).toHaveLength(2)
})

it('a deploy that failed since the last read is told, for places that are here', async () => {
  const at = (n: number) => `2027-01-0${n}T10:00:00Z`, one = (id: number, result: GhDeploy['result']): GhDeploy =>
    ({ id, result, version: `v${id}`, branch: 'main', who: null, at: at(id), site: '', url: '' })
  const read = (...items: GhDeploy[]): GhDeployments => ({ repo: 'octo/app', at: at(9), environments: ['Production'], items: { Production: items } })
  const p = await project(), site = await place(p.id, { github: 'Production' })
  expect(failedNotices([site], null, read(one(2, 'failed')))).toEqual([])
  expect(failedNotices([site], read(one(1, 'failed')), read(one(2, 'failed'), one(1, 'failed'))))
    .toMatchObject([{ title: 'The deploy of Website failed', body: 'v2 · main', dedupeKey: 'deploy:octo/app:2' }])
  // One that was running then.
  expect(failedNotices([site], read(one(2, 'running'), one(1, 'succeeded')), read(one(2, 'failed'), one(1, 'succeeded')))).toHaveLength(1)
  expect(failedNotices([await place(p.id)], read(), read(one(2, 'failed')))).toEqual([])
  expect(downNotices([site], { [site.id]: { url: site.url, ok: false, status: null, at: '', since: '', fails: FAILS - 1 } })).toEqual([])
})
