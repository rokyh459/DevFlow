import { describe, expect, it } from 'vitest'
import { renameBackupRepo, setUpBackup, backupNames } from '../src/core/sync/backup'
import { syncBackup } from '../src/core/sync/engine'
import { FORMAT_VERSION } from '../src/core/sync/files'
import { createWorkspace, deleteWorkspace, listWorkspaces, updateWorkspace } from '../src/core/workspace/registry'
import { currentWorkspace, databaseOf, DEFAULT_WORKSPACE, withWorkspace } from '../src/core/workspace/scope'
import { setAuth } from '../src/core/session'
import { notify } from '../src/core/notify/notify'
import { DEFAULT_PREFS } from '../src/core/notify/prefs'
import { shared } from '../src/database/shared'
import { TOKEN, client, ctx, db } from './helpers'

const meta = (workspace?: string) => `${JSON.stringify({ app: 'devflow', format: FORMAT_VERSION, ...(workspace ? { workspace: { id: workspace, name: 'Elsewhere' } } : {}) })}\n`

/** A second workspace, signed in to the same GitHub account as the first. */
async function work(name = 'Work') {
  const ws = await createWorkspace({ name })
  await withWorkspace(ws.id, () => setAuth(TOKEN))
  return ws
}

describe('Workspaces', () => {
  it('start with the first one, Personal, in the database DevFlow always had', async () => {
    expect((await listWorkspaces()).map(w => [w.id, w.name])).toEqual([[DEFAULT_WORKSPACE, 'Personal']])
    expect(databaseOf(currentWorkspace())).toBe(db)
  })

  it('keep their own data: a record made in one is not in the other', async () => {
    const ws = await work()
    await db.kv.put({ key: 'here', value: 1 })
    expect(await withWorkspace(ws.id, async () => (await databaseOf(ws.id).kv.get('here'))?.value)).toBeUndefined()
    expect((await db.kv.get('here'))?.value).toBe(1)
  })

})

describe('Backup repos', () => {
  it('are never the same for two workspaces on one account', async () => {
    expect((await setUpBackup(client())).fullName).toBe('octo/devflow-backup')
    const ws = await work()
    expect(backupNames(ws)[0]).toBe('devflow-backup-work')
    expect((await withWorkspace(ws.id, () => setUpBackup(client()))).fullName).toBe('octo/devflow-backup-work')
  })

  it('pass over a repo that is another workspace’s backup, even with the right name', async () => {
    ctx.gh.addRepo('octo/devflow-backup-work', { files: { 'devflow.json': meta('someone-else') } })
    const ws = await work()
    expect((await withWorkspace(ws.id, () => setUpBackup(client()))).fullName).toBe('octo/devflow-backup-work-2')
  })

  it('leave a backup from before workspaces to the first workspace', async () => {
    ctx.gh.addRepo('octo/devflow-backup', { files: { 'devflow.json': meta() } })
    const ws = await work()
    // The second workspace isn't given it…
    expect((await withWorkspace(ws.id, () => setUpBackup(client()))).fullName).toBe('octo/devflow-backup-work')
    // …and the first takes it as its own.
    expect(await setUpBackup(client())).toEqual({ fullName: 'octo/devflow-backup', found: 'existing' })
  })

  it('say in devflow.json whose backup they are', async () => {
    const ws = await work()
    await withWorkspace(ws.id, async () => { await setUpBackup(client()); await syncBackup(client()) })
    expect(JSON.parse(ctx.gh.files('octo/devflow-backup-work')['devflow.json']).workspace).toMatchObject({ id: ws.id, name: 'Work' })
  })

  it('are renamed with their workspace', async () => {
    const ws = await work()
    await withWorkspace(ws.id, () => setUpBackup(client()))
    await updateWorkspace(ws.id, { name: 'Clients' })
    expect(await withWorkspace(ws.id, () => renameBackupRepo(client()))).toEqual({ renamed: 'octo/devflow-backup-clients' })
    expect(await databaseOf(ws.id).backup.get('backup')).toMatchObject({ owner: 'octo', repo: 'devflow-backup-clients' })
  })

  it('are found again after a rename, on a computer that never saw it', async () => {
    const ws = await work()
    await withWorkspace(ws.id, async () => { await setUpBackup(client()); await syncBackup(client()) })
    await updateWorkspace(ws.id, { name: 'Clients' })
    await withWorkspace(ws.id, () => renameBackupRepo(client()))
    // The same workspace under its old name, as another computer still knows it.
    await updateWorkspace(ws.id, { name: 'Work' })
    await databaseOf(ws.id).backup.clear()
    expect(await withWorkspace(ws.id, () => setUpBackup(client()))).toEqual({ fullName: 'octo/devflow-backup-clients', found: 'existing' })
  })

  it('keep their name when the new one is taken', async () => {
    const ws = await work()
    await withWorkspace(ws.id, () => setUpBackup(client()))
    ctx.gh.addRepo('octo/devflow-backup-clients')
    await updateWorkspace(ws.id, { name: 'Clients' })
    const r = await withWorkspace(ws.id, () => renameBackupRepo(client()))
    expect(r.renamed).toBeNull()
    expect(r.error).toContain('already exists')
  })

  it('stay on GitHub when the workspace is deleted here', async () => {
    const ws = await work()
    await withWorkspace(ws.id, () => setUpBackup(client()))
    await deleteWorkspace(ws.id)
    expect((await listWorkspaces()).map(w => w.id)).toEqual([DEFAULT_WORKSPACE])
    expect(ctx.gh.repo('octo/devflow-backup-work')).toBeTruthy()
    await expect(deleteWorkspace(DEFAULT_WORKSPACE)).rejects.toThrow('only workspace')
  })
})

describe('Notifications of several workspaces', () => {
  it('are one row for an account two workspaces use', async () => {
    const ws = await work()
    const row = await notify({ kind: 'github.review_requested', title: 'Review it', dedupeKey: 'gh:9', workspaceIds: [DEFAULT_WORKSPACE, ws.id] })
    expect(row?.workspaceIds).toEqual([DEFAULT_WORKSPACE, ws.id])
    expect(await notify({ kind: 'github.review_requested', title: 'Review it', dedupeKey: 'gh:9', workspaceIds: [DEFAULT_WORKSPACE, ws.id] })).toBeNull()
    expect(await shared.notifications.count()).toBe(1)
  })

  it('follow each workspace’s own settings', async () => {
    const ws = await work()
    await databaseOf(ws.id).kv.put({ key: 'notify:prefs', value: { ...DEFAULT_PREFS, sources: { app: true, github: false, google: true } } })
    const row = await notify({ kind: 'github.review_requested', title: 'Review it', dedupeKey: 'gh:10', workspaceIds: [DEFAULT_WORKSPACE, ws.id] })
    expect(row?.workspaceIds).toEqual([DEFAULT_WORKSPACE])
  })

  it('keep a workspace’s own keys apart from another’s', async () => {
    const ws = await work()
    const one = { kind: 'app.backup_failed', title: 'The backup failed', dedupeKey: 'backup:failed:never' }
    expect(await notify(one)).not.toBeNull()
    expect(await withWorkspace(ws.id, () => notify(one))).not.toBeNull()
    expect((await shared.notifications.toArray()).map(n => n.workspaceIds)).toEqual([[DEFAULT_WORKSPACE], [ws.id]])
  })
})
