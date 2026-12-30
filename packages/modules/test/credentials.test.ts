import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setUpBackup } from '@devflow/backend/github/sync/backup'
import { syncBackup } from '@devflow/backend/github/sync/engine'
import { holdsSecret } from '@devflow/modules/data/ui/sql'
import { client, ctx, execute, project } from '../../../tests/support/helpers'

/** A saved database password is only ever readable in DevFlow itself: not in storage, not in the backup. */
const SECRET = 'S3cret-9fQz-marker', KEY = Buffer.alloc(32, 7).toString('base64')
const plain = { id: 'a', name: 'Shop', engine: 'postgres', host: 'db.example.com', port: 5432, user: 'app', password: SECRET, database: 'shop', source: 'manual', createdAt: '2026-01-01T00:00:00Z' }

let local: Record<string, any>, helper: { key?: string } | null
const area = (get: () => Record<string, any>) => ({
  get: async (k?: string | string[] | null) => structuredClone(k == null ? get() : Object.fromEntries([k].flat().filter(x => x in get()).map(x => [x, get()[x]]))),
  set: async (o: object) => { Object.assign(get(), structuredClone(o)) }, remove: async (k: string | string[]) => { for (const x of [k].flat()) delete get()[x] },
})
const stored = () => JSON.stringify(local)
/** A fresh page: nothing remembered. */
const page = async (keep = {}) => { vi.resetModules(); const session: Record<string, any> = keep; vi.stubGlobal('chrome', { runtime: { sendMessage: async (m: any) => (m.request.op === 'secretKey' && helper ? { ok: true, result: helper } : { ok: true, failure: { message: 'no helper', code: 'no-helper' } }) }, storage: { local: area(() => local), session: area(() => session) } }); return import('@devflow/core/databases/client') }

describe('saved passwords', () => {
  beforeEach(() => { local = {}; helper = { key: KEY } })

  it('are stored encrypted and come back whole', async () => {
    const one = await page(), { id: _, createdAt: __, ...given } = plain
    const saved = await one.saveServer(given as any)
    expect(stored()).not.toContain(SECRET)
    expect((await (await page()).loadServers())[0]).toEqual({ ...given, id: saved.id, createdAt: saved.createdAt })
    await one.saveServers([{ ...given, host: 'other', password: 'é😀' } as any], [{ ...saved, password: 'second' }])
    expect((await one.loadServers()).map(s => s.password)).toEqual(['second', 'é😀'])
    expect(stored()).not.toMatch(/second/)
  })
  it('stay sealed when a connection is put in a project, which saving it and the scan keep', async () => {
    const c = await page(), { id: _, createdAt: __, ...given } = plain, a = await c.saveServer(given as any), b = await c.saveServer({ ...given, name: 'B', projects: ['p2'] } as any)
    helper = null
    const locked = await page() // needs no key
    await locked.linkServers([{ server: a.id, project: 'p1' }, { server: a.id, project: 'p2' }], [{ server: b.id, project: 'p2' }])
    expect(stored()).not.toContain(SECRET)
    helper = { key: KEY }
    const again = await page()
    await again.saveServer({ ...a, name: 'Renamed' }) // from a form opened before
    await again.saveServers([], [{ ...a, port: 1 }])
    expect((await again.loadServers()).map(s => [s.port, s.projects, s.password])).toEqual([[1, ['p1', 'p2'], SECRET], [5432, [], SECRET]])
  })
  it('a project can use some of a server’s databases, which saving, the scan and other projects keep', async () => {
    const c = await page(), { id: _, createdAt: __, ...given } = plain, a = await c.saveServer(given as any), at = { server: a.id, project: 'p1' }
    const used = async () => { const [s] = await c.loadServers(); return [c.usedBy(s, 'p1'), c.usedBy(s, 'p2')] }
    await c.linkServers([{ ...at, databases: ['shop', 'audit'] }, { server: a.id, project: 'p2' }], [])
    expect(await used()).toEqual([['shop', 'audit'], [null]])
    await c.saveServer({ ...a, name: 'Renamed' })
    await c.saveServers([], [{ ...a, port: 1 }])
    await c.linkServers([at], []) // as the scan does: what was chosen stays
    expect(await used()).toEqual([['shop', 'audit'], [null]])
    await c.linkServers([{ ...at, databases: [] }], [])
    expect(await used()).toEqual([[null], [null]])
    await c.linkServers([{ ...at, databases: ['shop'] }], [])
    await c.linkServers([], [at])
    expect(await used()).toEqual([[], [null]])
    expect((await c.loadServers())[0].only).toBeUndefined()
  })
  it('left in the clear by an earlier version are sealed when they are next read', async () => {
    local = { devflow_db_servers: [plain] }
    const c = await page()
    expect((await c.loadServers())[0].password).toBe(SECRET)
    await vi.waitFor(() => { expect(stored()).not.toContain(SECRET); expect(Object.keys(local)).toEqual(['devflow_db_servers']) }, 20_000)
    expect((await (await page()).loadServers())[0]).toEqual(plain)
  }, 30_000)
  it('can’t be opened without the key, or as another connection’s, and aren’t lost by that', async () => {
    const c = await page(); await c.saveServer({ ...plain, id: undefined } as any)
    helper = null
    const locked = await page(), [server] = await locked.loadServers()
    expect(server.password).toBe('')
    await locked.saveServer({ ...server, name: 'Renamed' })
    await expect(locked.saveServer({ ...plain, id: undefined } as any)).rejects.toThrow()
    expect(stored()).not.toContain(SECRET)
    helper = { key: KEY }
    expect((await (await page()).loadServers())[0]).toMatchObject({ name: 'Renamed', password: SECRET })
    local.devflow_db_servers[0].id = 'another'
    expect((await (await page()).loadServers())[0].password).toBe('')
    helper = {}
    await locked.removeServer('another')
    expect(local.devflow_db_servers).toEqual([])
  })
})

it('the GitHub backup has nothing of the connections', async () => {
  const set = (chrome as any)?.storage?.local?.set
  if (set) await (chrome as any).storage.local.set({ devflow_db_servers: [plain] })
  const { db } = await import('@devflow/core/database/db')
  await db.kv.put({ key: 'local:devflow_db_servers', value: [plain] } as any)
  const p = await project({ goal: 'Ship' })
  await execute('doc.create', { projectId: p.id, title: 'Data', body: '```erd\nusers { id uuid pk }\n```\n' })
  await setUpBackup(client()); await syncBackup(client())
  const all = JSON.stringify(ctx.gh.files('octo/devflow-backup'))
  expect(all).toContain('users { id uuid pk }')
  for (const part of [SECRET, 'db.example.com', 'devflow_db']) expect(all).not.toContain(part)
})

it('statements that set a password aren’t kept in the history', () => {
  for (const sql of ["CREATE USER a WITH PASSWORD 'x'", "alter user a identified by 'x'", "SET PASSWORD FOR a = 'x'", "ALTER ROLE a ENCRYPTED PASSWORD 'x'"]) expect(holdsSecret(sql)).toBe(true)
  for (const sql of ['SELECT password FROM users', 'SELECT id, password_hash FROM users']) expect(holdsSecret(sql)).toBe(false)
})
