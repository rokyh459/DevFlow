import { beforeEach, describe, expect, it, vi } from 'vitest'
import { backend } from '@devflow/backend'
import { runBackup, setUpBackup } from '@devflow/backend/github/sync/backup'
import { forgetSyncState, noteChange } from '@devflow/backend/github/sync/schedule'
import { currentLogin, setAuth, setWho } from '@devflow/core/session'
import { forgetFlags } from '@devflow/core/modules/flags'
import { GitHub } from '@devflow/core/github/client'
import { setGitHubFactory } from '@devflow/core/github/token'
import { setKV, useDatabase } from '@devflow/core/database/db'
import { client, ctx, db, newDevice, project, task, TOKEN } from '../../../tests/support/helpers'

const signedIn = async () => backend.entry(await backend.account())

describe('who is signed in', () => {
  it('is asked of the backend, and is not the GitHub connection', async () => {
    const account = await backend.account()
    expect(account).toEqual({ login: 'octo', name: null, avatarUrl: null })
    expect(account).not.toHaveProperty('token')
    setWho(async () => ({ login: 'someone' }))
    expect(await currentLogin()).toBe('someone')
    setWho(() => backend.account())
  })
  it('lets nobody in before the backup is set up, and asks first when another account signs in', async () => {
    expect(await signedIn()).toBe('signin')
    await setUpBackup(client())
    expect(await signedIn()).toBe('in')
    await setAuth({ ...TOKEN, login: 'bob' })
    expect(await signedIn()).toBe('changed')
    await setAuth(null)
    expect(await signedIn()).toBe('signin')
  })
  it('knows its own key in any workspace, and no other', () =>
    expect(['devflow_auth', 'devflow_auth@w1', 'devflow_google'].map(backend.isAccountKey)).toEqual([true, true, false]))
})

describe('a sync when nothing changed', () => {
  const tree = () => ctx.gh.calls.filter(c => c.includes('/git/trees')).length
  /** What it costs here: whether everything was read, and how many files were hashed. */
  const costs = async (run: () => Promise<unknown>) => {
    const read = vi.spyOn(db.tasks, 'toArray'), hash = vi.spyOn(crypto.subtle, 'digest')
    await run()
    const out = { read: read.mock.calls.length, hashed: hash.mock.calls.length }
    read.mockRestore(); hash.mockRestore()
    return out
  }
  beforeEach(async () => {
    forgetSyncState(); forgetFlags()
    const p = await project()
    for (let i = 0; i < 20; i++) await task(p.id, `Task ${i}`)
    await setUpBackup(client())
    await runBackup()
  })

  it('reads nothing here and says all is in step', async () => {
    const before = (await db.backup.get('backup'))!, trees = tree()
    await new Promise(r => setTimeout(r, 5))
    expect(await costs(() => runBackup(true))).toEqual({ read: 0, hashed: 0 })
    expect(tree()).toBe(trees)
    const after = (await db.backup.get('backup'))!
    expect(after.lastSyncAt! > before.lastSyncAt!).toBe(true)
    expect(after).toMatchObject({ lastCommit: before.lastCommit, comparedAt: before.comparedAt, lastError: null })
  })
  it('looks at everything when asked to, hashing only what isn’t as it was', async () => {
    const { read, hashed } = await costs(() => runBackup())
    expect(read).toBeGreaterThan(0)
    // The activity and the files DevFlow writes itself; not the project and its 20 tasks.
    const rows = await db.syncBase.toArray()
    expect(hashed).toBe(rows.filter(r => !r.content).length)
    expect(rows.length - hashed).toBeGreaterThan(20)
  })
  it('sends a change that was noted', async () => {
    await task(null, 'New'); await noteChange()
    expect((await runBackup(true)).pushed).toBeGreaterThan(0)
  })
  it('finds a change nobody noted, a setting at once and the rest within the hour', async () => {
    await setKV('modules', { snippets: false })
    expect((await runBackup(true)).pushed).toBeGreaterThan(0)
    await task(null, 'Not noted')
    expect((await runBackup(true)).pushed).toBe(0)
    await db.backup.update('backup', { comparedAt: new Date(Date.now() - 61 * 60_000).toISOString() })
    expect((await runBackup(true)).pushed).toBeGreaterThan(0)
  })
  it('looks at everything again after one that failed', async () => {
    await task(null, 'Not noted')
    const { fetch } = ctx.gh
    setGitHubFactory(t => new GitHub(t, async () => { throw new Error('offline') }))
    await expect(runBackup(true)).rejects.toThrow()
    setGitHubFactory(t => new GitHub(t, fetch))
    expect((await runBackup(true)).pushed).toBeGreaterThan(0)
  })
  it('takes in what another device sent', async () => {
    const here = db
    await newDevice(); await setUpBackup(client()); await runBackup()
    await task(null, 'From there'); await runBackup()
    useDatabase(here)
    forgetSyncState()
    expect((await runBackup(true)).pulled).toBeGreaterThan(0)
  })
})
