import { afterEach, describe, expect, it, vi } from 'vitest'
import { joinBackup, newBackupRepo, setUpBackup } from '@devflow/backend/github/sync/backup'
import { backupRepos } from '@devflow/backend/github/sync/findBackups'
import { canKeepBackup, keepBackup } from '@devflow/backend/github/sync/keepBackup'
import { accountChanged } from '@devflow/backend/github/account'
import { syncBackup } from '@devflow/backend/github/sync/engine'
import { GitHub } from '@devflow/core/github/client'
import { getAuth, moveAuth, setAuth, shareAuth } from '@devflow/core/session'
import { createWorkspace } from '@devflow/core/workspace/registry'
import { withWorkspace } from '@devflow/core/workspace/scope'
import { TOKEN, client, ctx, db, execute, newDevice } from '../../../tests/support/helpers'

/* The backup repo gone, moved or another account's: nothing here is lost, and no two accounts' work is put together. */

const REPO = 'octo/devflow-backup'
const sync = () => syncBackup(client())
const names = async () => (await db.projects.toArray()).map(p => p.name).sort()
const holds = (repo: string, text: string, branch = 'main') => Object.values(ctx.gh.files(repo, branch)).some(f => f.includes(text))
const start = async (name = 'Mine') => { await execute('project.create', { name }); await setUpBackup(client()); await sync() }
const signInAs = async (login: string) => { ctx.gh.login = login; await setAuth({ ...TOKEN, login }) }
/** Bob's Personal, backed up from another computer; then back to a computer of octo's. */
async function bobsBackup() {
  await signInAs('bob'); await start('Bobs')
  await newDevice(); ctx.gh.login = 'octo'
}

describe('a backup that is no longer there', () => {
  const gone: Record<string, () => void> = {
    'the repo made again, empty': () => { ctx.gh.repos.delete(REPO); ctx.gh.addRepo(REPO) },
    'the repo made again, with a README': () => { ctx.gh.repos.delete(REPO); ctx.gh.addRepo(REPO, { files: { 'README.md': 'hi' } }) },
    'its branch deleted': () => { const r = ctx.gh.repo(REPO).refs; r.set('other', r.get('main')!); r.delete('main') },
  }
  for (const [what, make] of Object.entries(gone)) it(`is sent again, and nothing here is deleted: ${what}`, async () => {
    await start(); make(); await sync()
    expect(await names()).toEqual(['Mine'])
    expect(holds(REPO, 'Mine')).toBe(true)
  })
  it('can be left for a new repo of the same name', async () => {
    await start(); ctx.gh.repos.delete(REPO)
    await expect(sync()).rejects.toThrow('is gone, or @octo can’t see it')
    expect((await newBackupRepo(client())).fullName).toBe(REPO)
    await sync()
    expect(await names()).toEqual(['Mine'])
    expect(holds(REPO, 'Mine')).toBe(true)
  })
  it('still takes in real deletions', async () => {
    await start()
    const [p] = await db.projects.toArray()
    ctx.gh.push(REPO, { [`projects/${p.id}.json`]: null })
    await sync()
    expect(await names()).toEqual([])
  })
})

it('moved while a backup runs, goes to the new place whole', async () => {
  await start(); await execute('project.create', { name: 'Second' })
  ctx.gh.addRepo('octo/spare')
  let moved = false
  const during: typeof fetch = async (u, i) => {
    if (!moved && i?.method === 'PATCH' && String(u).includes('/git/refs/heads')) { moved = true; await joinBackup('octo/spare', client()) }
    return ctx.gh.fetch(u, i)
  }
  await syncBackup(new GitHub('t', during)); await sync()
  expect(moved).toBe(true)
  expect(await names()).toEqual(['Mine', 'Second'])
  expect(holds('octo/spare', 'Mine') && holds('octo/spare', 'Second')).toBe(true)
  expect(await db.backup.get('backup')).toMatchObject({ repo: 'spare', lastError: null })
})

it('says when the account can’t write to the repo', async () => {
  await start(); ctx.gh.repo(REPO).canPush = false
  await expect(sync()).rejects.toThrow('@octo can’t write to the backup repo')
})

describe('another account signs in', () => {
  it('and nothing is sent until it is said where to', async () => {
    await start(); await signInAs('bob')
    await execute('project.create', { name: 'Later' })
    await expect(sync()).rejects.toThrow('but @bob is signed in')
    expect(holds(REPO, 'Later')).toBe(false)
    expect(accountChanged((await db.backup.get('backup'))!, 'bob')).toBe(true)
    expect(accountChanged((await db.backup.get('backup'))!, 'Octo')).toBe(false)
    await signInAs('octo'); await sync()
    expect(await db.backup.get('backup')).toMatchObject({ paused: null, lastError: null })
  })
  it('and the workspace can move there, or stay when that account may write to the repo', async () => {
    await start(); await signInAs('bob')
    expect(await canKeepBackup(client())).toBe(true)
    await keepBackup(client()); await sync()
    expect((await db.backup.get('backup'))!.account).toBe('bob')
    await signInAs('eve')
    expect((await newBackupRepo(client())).fullName).toBe('eve/devflow-backup')
    await sync()
    expect(holds('eve/devflow-backup', 'Mine')).toBe(true)
  })
  it('and it is noticed for a backup from before the account was kept', async () => {
    await start(); await db.backup.update('backup', { account: undefined }); ctx.gh.repos.delete(REPO); await signInAs('bob')
    expect(accountChanged((await db.backup.get('backup'))!, 'bob')).toBe(false)
    await expect(sync()).rejects.toThrow('@bob can’t see it')
    expect(accountChanged((await db.backup.get('backup'))!, 'bob')).toBe(true)
  })
  it('and its own first workspace is never put together with this one', async () => {
    await bobsBackup(); await start(); await signInAs('bob')
    expect((await backupRepos(client())).find(r => r.fullName === 'bob/devflow-backup')!.own).toBeUndefined()
    expect(await joinBackup('bob/devflow-backup', client())).toMatchObject({ branch: 'workspace/personal', found: 'new' })
    await sync()
    expect(await names()).toEqual(['Mine'])
    expect(holds('bob/devflow-backup', 'Mine')).toBe(false)
    expect(holds('bob/devflow-backup', 'Mine', 'workspace/personal')).toBe(true)
  })
})

it('never takes the first workspace of someone whose repo this account can write to', async () => {
  await bobsBackup()
  expect(await setUpBackup(client())).toMatchObject({ fullName: REPO, found: 'new' })
})

it('makes no second repo because GitHub couldn’t be reached', async () => {
  await start(); await newDevice()
  const flaky: typeof fetch = async (u, i) => { if (String(u).includes('devflow.json')) throw new Error('offline'); return ctx.gh.fetch(u, i) }
  await expect(setUpBackup(new GitHub('t', flaky))).rejects.toThrow('Can’t reach GitHub')
  expect([...ctx.gh.repos.keys()]).toEqual([REPO])
})

describe('a sign-in several workspaces use', () => {
  afterEach(() => { vi.unstubAllGlobals() })
  async function three() {
    const store: Record<string, unknown> = {}
    vi.stubGlobal('chrome', { storage: { local: {
      get: async (k: string | string[]) => Object.fromEntries([k].flat().filter(x => x in store).map(x => [x, store[x]])),
      set: async (o: object) => { Object.assign(store, o) }, remove: async (k: string | string[]) => { for (const x of [k].flat()) delete store[x] },
    } } })
    await setAuth(TOKEN)
    const [a, b] = [await createWorkspace({ name: 'Work' }), await createWorkspace({ name: 'Side' })]
    await withWorkspace(a.id, () => shareAuth('default'))
    await withWorkspace(b.id, () => shareAuth(a.id)) // through one that uses another's itself
    return [a.id, b.id]
  }
  const login = async (id?: string) => (await getAuth(id))?.login ?? null
  it('stays for the others when the one that signed in signs out, or in with another account', async () => {
    const [a, b] = await three()
    expect([await login(a), await login(b)]).toEqual(['octo', 'octo'])
    await setAuth(null)
    expect([await login(), await login(a), await login(b)]).toEqual([null, 'octo', 'octo'])
    await setAuth({ ...TOKEN, login: 'bob' })
    expect([await login(), await login(a), await login(b)]).toEqual(['bob', 'octo', 'octo'])
  })
  it('can be moved to a workspace of its own', async () => {
    const [a, b] = await three()
    const c = await createWorkspace({ name: 'Bob' })
    await moveAuth(c.id)
    expect([await login(), await login(a), await login(b), await login(c.id)]).toEqual([null, 'octo', 'octo', 'octo'])
  })
})
