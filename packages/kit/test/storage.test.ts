import { afterEach, describe, expect, it, vi } from 'vitest'
import { filesUsage, googleUsage, repoParts, repoUsage } from '@devflow/core/storage/usage'
import { fileSize } from '@devflow/kit/data/format'
import { setLocal } from '@devflow/core/session'
import { setUpBackup } from '@devflow/backend/github/sync/backup'
import { syncBackup } from '@devflow/backend/github/sync/engine'
import type { Doc } from '@devflow/core/model/schemas'
import { client, ctx, project } from '../../../tests/support/helpers'

vi.mock('@devflow/core/google/auth', async original => ({ ...(await original<object>()), googleToken: async () => 'token' }))
afterEach(() => vi.unstubAllGlobals())
const doc = (id: string, size: number, more: object = {}) => ({ id, title: id, file: { name: id, mime: 'x', size, ...more } }) as unknown as Doc

it('adds up attached files by where they are kept, without those only linked', () => {
  const u = filesUsage([doc('a', 10), doc('b', 30, { store: 'drive' }), doc('c', 20, { store: 'photos' }), doc('d', 99, { store: 'drive', linked: true }), { id: 'e', file: null } as unknown as Doc], 2)
  expect([u.count, u.size]).toEqual([3, 60])
  expect(u.places.drive).toEqual({ count: 1, size: 30 })
  expect(u.largest.map(l => l.doc.id)).toEqual(['b', 'c'])
})

describe('the backup repo', () => {
  it('sorts its files by what they are', () => {
    const tree = [{ path: 'files/a.png', size: 5 }, { path: 'sounds/x.json', size: 1 }, { path: 'sounds/x.mp3', size: 7 }, { path: 'docs/a.md', size: 2 }, { path: 'notes/a.md', size: 1 }, { path: 'README.md', size: 4 }]
    expect(repoParts(tree, 50).map(p => [p.size, p.count?.n])).toEqual([[5, 1], [8, 1], [3, 2], [4, 1], [30, undefined]])
  })
  it('says its size with the history', async () => {
    expect(await repoUsage()).toBeNull()
    await project(); await setUpBackup(client()); await syncBackup(client())
    ctx.gh.me.settings['octo/devflow-backup'] = { size: 2048 } as any
    const u = (await repoUsage())!
    expect(u.used).toBe(2 * 1024 * 1024)
    expect(u.files).toBe(Object.keys(ctx.gh.files('octo/devflow-backup')).length)
  })
})

describe('the Google account', () => {
  const answer = (storageQuota: object) => vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ storageQuota })))
  const connect = (services: string[]) => setLocal('devflow_google', { email: 'a@example.com', name: null, picture: null, services, agents: {} })
  it('splits what is used', async () => {
    answer({ limit: '1000', usage: '600', usageInDrive: '400', usageInDriveTrash: '50' }); await connect(['drive'])
    expect(await googleUsage()).toMatchObject({ used: 600, limit: 1000, parts: [{ size: 350 }, { size: 50 }, { size: 200 }] })
  })
  it('knows a plan without a limit', async () => {
    answer({ usage: '600', usageInDrive: '600' }); await connect(['docs'])
    expect((await googleUsage())!.limit).toBeNull()
  })
  it('asks nothing without Drive or Docs', async () => { await connect(['gmail']); expect(await googleUsage()).toBeNull() })
})

it('writes big sizes in GB and TB', () => expect([fileSize(15 * 1024 ** 3), fileSize(2 * 1024 ** 4)]).toEqual(['15.0 GB', '2.0 TB']))
