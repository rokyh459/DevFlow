import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { runBackup, setUpBackup } from '@devflow/backend/github/sync/backup'
import { markDeleted } from '@devflow/backend/github/sync/everywhere'
import { findBackups } from '@devflow/backend/github/sync/findBackups'
import { noteChange } from '@devflow/backend/github/sync/schedule'
import { setAuth } from '@devflow/core/session'
import { createWorkspace, emptyWorkspace, listWorkspaces } from '@devflow/core/workspace/registry'
import { databaseOf, DEFAULT_WORKSPACE, withWorkspace } from '@devflow/core/workspace/scope'
import { TOKEN, client, ctx, execute } from '../../../tests/support/helpers'

/* This computer is the other one: the mark is left in the repo as the first one would, and then it backs up. */

const REPO = 'octo/devflow-backup', NEXT = 'abcdef123456'
let store: Record<string, unknown> = {}
beforeEach(async () => {
  store = {}
  vi.stubGlobal('fetch', ctx.gh.fetch)
  vi.stubGlobal('chrome', { storage: { local: {
    get: async (k: string | string[]) => Object.fromEntries([k].flat().filter(x => x in store).map(x => [x, store[x]])),
    set: async (o: object) => { Object.assign(store, o) }, remove: async (k: string | string[]) => { for (const x of [k].flat()) delete store[x] },
  } } })
  await setAuth(TOKEN)
})
afterEach(() => { vi.unstubAllGlobals() })

const ids = async () => (await listWorkspaces()).map(w => w.id)
const mark = () => JSON.parse(ctx.gh.files(REPO)['devflow.json']).deleted
/** Personal, backed up, with a project in it. */
async function backedUp() {
  await execute('project.create', { name: 'Mine' })
  await setUpBackup(client()); await runBackup()
}

it('the backup is emptied and marked, and what was in it stays in the history', async () => {
  await backedUp()
  const commits = ctx.gh.repo(REPO).commits.size
  await markDeleted(undefined, client())
  expect(Object.keys(ctx.gh.files(REPO)).sort()).toEqual(['README.md', 'devflow.json'])
  expect(mark().at).toBeTruthy()
  expect(ctx.gh.repo(REPO).commits.size).toBe(commits + 1)
  // Twice is once.
  await markDeleted(undefined, client())
  expect(ctx.gh.repo(REPO).commits.size).toBe(commits + 1)
})

it('another computer deletes it at its next backup, and opens one that is left', async () => {
  await backedUp()
  const work = await createWorkspace({ name: 'Work' })
  await markDeleted(undefined, client())
  await runBackup(true)
  expect(await ids()).toEqual([work.id])
  expect(store.devflow_workspace).toBe(work.id)
  // Nothing was sent back.
  expect(Object.keys(ctx.gh.files(REPO)).sort()).toEqual(['README.md', 'devflow.json'])
})

it('where it is the only one, it starts again empty', async () => {
  await backedUp()
  await markDeleted(undefined, client())
  await runBackup()
  const [ws, ...rest] = await listWorkspaces()
  expect(rest).toEqual([])
  expect(ws.name).toBe('Personal')
  expect(ws.id).not.toBe(DEFAULT_WORKSPACE)
  expect(await databaseOf(ws.id).projects.count()).toBe(0)
})

it('after all data is deleted, every computer goes on in the same empty workspace and backup', async () => {
  await backedUp()
  await markDeleted(NEXT, client())
  await runBackup()
  expect(await ids()).toEqual([NEXT])
  const here = await withWorkspace(NEXT, async () => { const at = await setUpBackup(client()); await runBackup(); return at })
  expect(here.fullName).not.toBe(REPO)
  // The first computer, which has the same id, finds that one and makes no other.
  await databaseOf(NEXT).backup.clear()
  expect(await withWorkspace(NEXT, () => setUpBackup(client()))).toMatchObject({ fullName: here.fullName, found: 'existing' })
  // And one that has it already only loses the old one.
  const old = await createWorkspace({ name: 'Old' })
  expect((await emptyWorkspace(old.id, NEXT)).id).toBe(NEXT)
  expect(await ids()).toEqual([NEXT])
})

it('what a computer had not sent yet is in the history before it goes', async () => {
  await backedUp()
  await markDeleted(undefined, client())
  await execute('project.create', { name: 'Never sent' })
  await noteChange()
  await runBackup()
  expect(await ids()).not.toContain(DEFAULT_WORKSPACE)
  expect(Object.keys(ctx.gh.files(REPO)).sort()).toEqual(['README.md', 'devflow.json'])
  expect(mark()).toBeTruthy()
  expect([...ctx.gh.blobs.values()].map(b => b.toString()).join('\n')).toContain('Never sent')
})

it('a deleted one is never offered to restore, nor used again', async () => {
  await backedUp()
  await markDeleted(NEXT, client())
  await runBackup()
  expect(await findBackups(client())).toEqual([])
  expect((await withWorkspace(NEXT, () => setUpBackup(client()))).fullName).not.toBe(REPO)
})

it('nothing is marked when the other devices can’t be told', async () => {
  await expect(markDeleted(undefined, client())).rejects.toThrow('isn’t backed up')
  await backedUp()
  await setAuth({ ...TOKEN, login: 'someone' })
  await expect(markDeleted(undefined, client())).rejects.toThrow('Sign in with that account')
  expect(mark()).toBeUndefined()
})
