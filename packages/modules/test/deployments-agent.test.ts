import { expect, it } from 'vitest'
import { toolList } from '@devflow/core/agent/tools'
import type { Place } from '@devflow/core/model/schemas'
import { agentTools, runTool } from '../../../tests/support/agentTools'
import { ctx, db, execute, project } from '../../../tests/support/helpers'

const tools = agentTools({ openPage() {} }), agent = { name: 'Claude Code', session: 's' }
const call = async (name: string, input: object) => (await runTool(tools, name, input, agent)).content[0].text
const place = async (projectId: string, over: object = {}) => (await execute('place.create', { projectId, name: 'Website', url: 'https://shop.example', how: 'Push to main', ...over })).result as Place

it('an agent sees what is live, and what it writes down is in the history under its name', async () => {
  ctx.gh.deployments['octo/app'] = { Production: [{ id: 1, state: 'ACTIVE', sha: 'a'.repeat(40), tag: 'v1.0.0', at: '2026-12-01T10:00:00Z' }] }
  const p = await project({ repo: 'octo/app' }), site = await place(p.id, { github: 'Production' })
  expect(await call('deployments', { projectId: p.id, environment: 'production' })).toContain('v1.0.0')
  await call('deployment_add', { placeId: site.id, version: '1.1.0', note: 'By hand' })
  expect(await db.deploys.toArray()).toMatchObject([{ placeId: site.id, projectId: p.id, version: '1.1.0', result: 'succeeded', createdBy: 'Claude Code' }])
  const now = await call('deployments', { projectId: p.key })
  expect(now).toContain('Push to main')
  expect(now).toMatch(/live[^[]*1\.1\.0/)
})

it('it is told what there is when it asks for something else', async () => {
  const p = await project()
  expect(await call('deployments', { projectId: p.id, environment: 'moon' })).toContain('Development, Staging, Production')
  expect(await call('deployment_add', { placeId: 'nothing', version: '1' })).toContain('no such place')
})

it('no tool deploys, and none of these speaks of credentials', async () => {
  const own = toolList(tools).filter(t => t.name.startsWith('deployment'))
  expect(own.map(t => t.name)).toEqual(['deployments', 'deployment_place_write', 'deployment_add'])
  expect(JSON.stringify(own)).not.toMatch(/credential|password|secret/i)
  const p = await project()
  await place(p.id)
  expect(await call('deployments', { projectId: p.id })).not.toMatch(/credential|password|secret/i)
})

it('an agent adds places by the environment’s name, changes one and puts one in Trash; undo brings it back', async () => {
  const p = await project({ repo: 'octo/app' }), write = async (...changes: object[]) => JSON.parse(await call('deployment_place_write', { projectId: p.key, changes }))
  const made = await write(
    { do: 'add', name: 'Website', url: 'shop.example', repo: 'https://github.com/octo/web', branch: 'main', howToDeploy: 'Push' },
    { do: 'add', name: 'API', environment: 'Staging', url: 'https://api.example' },
  )
  expect(made.ok).toBe(true)
  const [site, api] = made.done as { id: string }[]
  expect(await db.places.get(site.id)).toMatchObject({ environment: 'production', url: 'https://shop.example', repo: 'octo/web', branch: 'main', how: 'Push' })
  expect(await db.places.get(api.id)).toMatchObject({ environment: 'staging', repo: '' })
  await call('deployment_add', { placeId: site.id, version: '1.0.0' })
  await write({ do: 'change', id: site.id, environment: 'development', branch: '' })
  expect(await db.places.get(site.id)).toMatchObject({ name: 'Website', environment: 'development', branch: '', repo: 'octo/web' })
  const gone = await write({ do: 'delete', id: api.id })
  expect((await db.places.get(api.id))!.deletedAt).toBeTruthy()
  await call('undo', { runId: gone.done[0].runId })
  expect((await db.places.get(api.id))!.deletedAt).toBeNull()
})

it('what an agent can’t write is said, with what was saved before it', async () => {
  const p = await project(), other = await project({ name: 'Other' }), theirs = await place(other.id)
  const write = (...changes: object[]) => call('deployment_place_write', { projectId: p.id, changes })
  for (const [change, says] of [[{ do: 'add' }, 'needs a name'], [{ do: 'add', name: 'A', environment: 'moon' }, 'Development, Staging, Production'],
    [{ do: 'add', name: 'A', repo: 'no repo' }, 'owner/name'],
    [{ do: 'add', name: 'A', url: 'https://me:pw@a.example' }, 'password in it'], [{ do: 'delete', id: theirs.id }, 'no such place'], [{ do: 'change', name: 'A' }, 'no such place']] as const) {
    expect(await write(change)).toContain(says)
  }
  expect((await db.places.toArray()).map(x => x.id)).toEqual([theirs.id])
  const half = await write({ do: 'add', name: 'Website' }, { do: 'add', name: 'website' })
  expect(JSON.parse(half)).toMatchObject({ ok: false, done: [{ name: 'Website' }] })
  expect(half).toContain('already')
})
