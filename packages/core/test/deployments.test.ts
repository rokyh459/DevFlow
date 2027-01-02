import { expect, it } from 'vitest'
import { ctx, db, execute, project } from '../../../tests/support/helpers'
import { readDeployments, refreshDeployments, keptDeployments } from '../src/deployments/github'
import { failedOf, historyOf, liveOf } from '../src/deployments/history'
import { addressOf, envFor, platformFor } from '../src/deployments/places'
import { ENVS } from '../src/model/environments'
import type { Deploy, Place } from '../src/model/schemas'

const place = async (projectId: string, over: object = {}): Promise<Place> => (await execute('place.create', { projectId, name: 'Website', ...over })).result as Place
const deploy = async (p: Place, over: object = {}): Promise<Deploy> =>
  (await execute('deploy.create', { projectId: p.projectId, placeId: p.id, version: '1.0.0', at: '2026-12-01T10:00:00.000Z', ...over })).result as Deploy
const app = () => {
  ctx.gh.deployments['octo/app'] = {
    Production: [
      { id: 3, state: 'FAILURE', sha: 'c'.repeat(40), ref: 'main', at: '2026-12-03T10:00:00Z', log: 'https://vercel.com/log' },
      { id: 2, state: 'ACTIVE', sha: 'b'.repeat(40), tag: 'v1.2.0', at: '2026-12-02T10:00:00Z', site: 'https://shop.example' },
    ],
    Preview: [{ id: 4, state: 'IN_PROGRESS', sha: 'd'.repeat(40), at: '2026-12-04T10:00:00Z', by: 'octo' }],
  }
}

it('what is live is the last that worked, whoever knows of it', async () => {
  app()
  const p = await project({ repo: 'octo/app' }), site = await place(p.id, { github: 'Production' }), api = await place(p.id, { name: 'API' })
  await deploy(api)
  const { now } = await refreshDeployments(p), history = historyOf([site, api], await db.deploys.toArray(), now)
  expect(history.map(h => [h.place.name, h.version, h.result])).toEqual([['Website', 'ccccccc', 'failed'], ['Website', 'v1.2.0', 'succeeded'], ['API', '1.0.0', 'succeeded']])
  expect(liveOf(history, site.id)?.version).toBe('v1.2.0')
  expect(failedOf(history, site.id)).toMatchObject({ version: 'ccccccc', url: 'https://vercel.com/log', branch: 'main' })
  expect(failedOf(history, api.id)).toBeUndefined()
  // One written down since, by hand, is newer than what GitHub has.
  await deploy(site, { version: '1.3.0', at: '2026-12-05T10:00:00.000Z' })
  const later = historyOf([site], await db.deploys.toArray(), now)
  expect(liveOf(later, site.id)?.version).toBe('1.3.0')
  expect(failedOf(later, site.id)).toBeUndefined()
})

it('GitHub is asked for the environments that are used, or for all while none is', async () => {
  app()
  const all = await readDeployments('octo/app', [])
  expect(all.environments).toEqual(['Production', 'Preview'])
  expect(all.items.Preview).toMatchObject([{ result: 'running', version: 'ddddddd', who: 'octo' }])
  expect(all.items.Production[1].site).toBe('https://shop.example')
  expect(Object.keys((await readDeployments('octo/app', ['Preview'])).items)).toEqual(['Preview'])
})

it('when GitHub can’t be read, what was there stays, with why; another repo has none of it', async () => {
  app()
  const p = await project({ repo: 'octo/app' })
  await refreshDeployments(p)
  const failing = { graphql: async () => { throw new Error('No connection') } } as never
  const { now } = await refreshDeployments(p, failing)
  expect(now.error).toBe('No connection')
  expect(now.items.Production).toHaveLength(2)
  expect(await keptDeployments({ id: p.id, repo: 'octo/other' })).toBeNull()
})

it('a place is in one of the project’s environments, and that one can’t be left out', async () => {
  const p = await project()
  await expect(place(p.id, { environment: 'moon' })).rejects.toThrow('no environment')
  const site = await place(p.id, { environment: 'staging', url: 'shop.example/health' })
  expect(site.url).toBe('https://shop.example/health')
  await expect(execute('project.environments', { id: p.id, environments: [ENVS[2]] })).rejects.toThrow('“Website” runs in')
  await execute('place.update', { id: site.id, environment: 'production' })
  await execute('project.environments', { id: p.id, environments: [ENVS[2]] })
})

it('an address has no password in it, and is one a browser opens', () => {
  expect(addressOf(' localhost:3000 ')).toBe('http://localhost:3000')
  expect(() => addressOf('https://me:secret@shop.example')).toThrow('password')
  expect(() => addressOf('ftp://shop.example')).toThrow('http')
  expect(() => addressOf('https://')).toThrow('isn’t an address')
})

it('deploys go to Trash with their place, and everything with its project; Undo and Restore bring it back', async () => {
  const p = await project(), other = await project({ name: 'Other' }), site = await place(p.id), one = await deploy(site)
  await expect(execute('deploy.create', { projectId: other.id, placeId: site.id, version: '2', at: one.at })).rejects.toThrow('another project')
  await execute('place.delete', { id: site.id })
  expect((await db.deploys.get(one.id))!.deletedAt).toBeTruthy()
  await execute('place.restore', { id: site.id })
  expect((await db.deploys.get(one.id))!.deletedAt).toBeNull()
  await execute('project.delete', { id: p.id })
  expect((await db.places.get(site.id))!.deletedAt).toBeTruthy()
  await execute('trash.empty', {})
  expect(await db.deploys.count() + await db.places.count()).toBe(0)
})

it('an environment on GitHub is matched to one here, and to what it runs on', () => {
  const of = (name: string) => envFor(name, ENVS)?.id
  expect(['Production', 'Production – web', 'github-pages', 'Preview', 'staging', 'dev', 'eu-west'].map(of))
    .toEqual(['production', 'production', 'production', 'staging', 'staging', 'development', undefined])
  expect([platformFor('vercel', 'Production'), platformFor('netlify', ''), platformFor('github-actions', 'github-pages'), platformFor('octo', 'x')]).toEqual(['Vercel', 'Netlify', 'GitHub Pages', ''])
})

it('a place with a repo of its own has the deploys of that one', async () => {
  app()
  ctx.gh.deployments['octo/api'] = { Production: [{ id: 9, state: 'ACTIVE', sha: 'e'.repeat(40), tag: 'api-7', at: '2026-12-06T10:00:00Z' }] }
  const p = await project({ repo: 'octo/app' }), site = await place(p.id, { github: 'Production' }), api = await place(p.id, { name: 'API', repo: 'octo/api', github: 'Production' })
  const { now } = await refreshDeployments(p), history = historyOf([site, api], [], now)
  expect([site, api].map(x => liveOf(history, x.id)?.version)).toEqual(['v1.2.0', 'api-7'])
  // Also when the project has no repo.
  const bare = await project({ name: 'Bare' }), only = await place(bare.id, { repo: 'octo/api', github: 'Production' })
  await refreshDeployments(bare)
  expect(liveOf(historyOf([only], [], await keptDeployments(bare)), only.id)?.version).toBe('api-7')
})
