import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { joinBackup, setUpBackup } from '@devflow/backend/github/sync/backup'
import { findBackups } from '@devflow/backend/github/sync/findBackups'
import { bringIn, bringInOthers, restoreInstead } from '@devflow/backend/github/sync/bring'
import { syncBackup } from '@devflow/backend/github/sync/engine'
import { signIn } from '@devflow/core/github/auth'
import { getAuth, setAuth } from '@devflow/core/session'
import { createWorkspace, deleteWorkspace, listWorkspaces } from '@devflow/core/workspace/registry'
import { databaseOf, withWorkspace } from '@devflow/core/workspace/scope'
import { TOKEN, client, ctx, db, execute, newDevice } from '../../../tests/support/helpers'

/* Workspaces backed up on GitHub that aren't on this computer: after signing in, and connected by hand. */

let store: Record<string, unknown> = {}
beforeEach(async () => {
  store = {}
  vi.stubGlobal('chrome', { storage: { local: {
    get: async (k: string | string[]) => Object.fromEntries([k].flat().filter(x => x in store).map(x => [x, store[x]])),
    set: async (o: object) => { Object.assign(store, o) }, remove: async (k: string | string[]) => { for (const x of [k].flat()) delete store[x] },
  } } })
  await setAuth(TOKEN)
})
afterEach(() => { vi.unstubAllGlobals() })

const names = async () => (await listWorkspaces()).map(w => w.name)
const idOf = async (name: string) => (await listWorkspaces()).find(w => w.name === name)!.id
const projects = (id: string) => databaseOf(id).projects.toArray().then(l => l.map(p => p.name))
const signedIn = (login: string) => { ctx.gh.login = login; return signIn('ghp_x', 'token', ctx.gh.fetch) }
/** Personal and Work of an account, in one repo; then a computer that has neither. */
async function elsewhere(login: string) {
  await signedIn(login)
  await execute('project.create', { name: `${login} personal` }); await setUpBackup(client()); await syncBackup(client())
  const ws = await createWorkspace({ name: 'Work' })
  await withWorkspace(ws.id, async () => {
    await setAuth({ ...TOKEN, login })
    await execute('project.create', { name: `${login} work` }); await joinBackup(`${login}/devflow-backup`, client()); await syncBackup(client())
  })
  await databaseOf(ws.id).delete()
  await databaseOf(ws.id).open()
  store = {}
  await newDevice()
  store = {}
  return ws.id
}

describe('signing in', () => {
  it('brings in the account’s other workspaces, with what is in them', async () => {
    const work = await elsewhere('octo')
    await signedIn('octo'); await setUpBackup(client())
    expect((await bringInOthers()).map(w => w.id)).toEqual([work])
    expect(await names()).toEqual(['Personal', 'Work'])
    expect((await getAuth(work))?.login).toBe('octo')
    await withWorkspace(work, () => syncBackup(client()))
    expect(await projects(work)).toEqual(['octo work'])
    expect(await bringInOthers()).toEqual([]) // once for each sign-in
  })
  it('again brings in one made elsewhere meanwhile, but not one deleted here', async () => {
    const work = await elsewhere('octo')
    await signedIn('octo'); await setUpBackup(client()); await bringInOthers()
    await deleteWorkspace(work)
    await setAuth(null); await signedIn('octo')
    expect(await bringInOthers()).toEqual([])
    // By hand it still can.
    expect((await bringIn(await findBackups(client()), { from: 'default' })).map(w => w.id)).toEqual([work])
  })
  it('looks again later when GitHub couldn’t be reached', async () => {
    await elsewhere('octo')
    await signedIn('octo'); await setUpBackup(client())
    const real = ctx.gh.fetch
    ctx.gh.fetch = async () => { throw new Error('offline') }
    await expect(bringInOthers()).rejects.toThrow('Can’t reach GitHub')
    ctx.gh.fetch = real
    expect(await bringInOthers()).toHaveLength(1)
  })
})

describe('another account’s workspaces', () => {
  it('come in beside the ones here, its Personal too, each with its own sign-in', async () => {
    const work = await elsewhere('bob')
    await signedIn('octo'); await execute('project.create', { name: 'Mine' }); await setUpBackup(client()); await syncBackup(client())
    await bringInOthers()
    const before = ctx.gh.files('octo/devflow-backup')

    ctx.gh.login = 'bob'
    const found = await findBackups(client())
    const own = found.filter(b => b.fullName === 'bob/devflow-backup')
    expect(own).toHaveLength(2)
    await bringIn(own, { auth: { ...TOKEN, login: 'bob' } })
    expect(await names()).toEqual(['Personal', 'Personal (bob)', 'Work'])
    const personal = await idOf('Personal (bob)')
    expect([(await getAuth())?.login, (await getAuth(personal))?.login, (await getAuth(work))?.login]).toEqual(['octo', 'bob', 'bob'])

    for (const id of [personal, work]) await withWorkspace(id, () => syncBackup(client()))
    expect([await projects(personal), await projects(work)]).toEqual([['bob personal'], ['bob work']])
    // A change goes to bob's repo, which stays the backup of bob's first workspace.
    await withWorkspace(personal, async () => { await execute('project.create', { name: 'More' }); await syncBackup(client()) })
    const files = ctx.gh.files('bob/devflow-backup')
    expect(Object.values(files).some(f => f.includes('More'))).toBe(true)
    expect(JSON.parse(files['devflow.json']).workspace.id).toBe('default')
    expect(ctx.gh.files('octo/devflow-backup')).toEqual(before)
    expect((await db.projects.toArray()).map(p => p.name)).toEqual(['Mine'])
    // Nothing is left to connect.
    expect((await findBackups(client())).filter(b => b.fullName.startsWith('bob/'))).toEqual([])
  })
  it('can take the place of one just made', async () => {
    const work = await elsewhere('bob')
    await signedIn('octo'); await setUpBackup(client())
    const empty = await createWorkspace({ name: 'Work' })
    store.devflow_workspace = empty.id
    await withWorkspace(empty.id, () => signedIn('bob'))
    const b = (await findBackups(client())).find(b => b.meta.workspace?.id === work)!
    await restoreInstead(empty.id, b)
    expect((await listWorkspaces()).map(w => [w.id, w.name])).toEqual([['default', 'Personal'], [work, 'Work']])
    expect((await getAuth(work))?.login).toBe('bob')
    expect(store.devflow_workspace).toBe(work)
  })
})
