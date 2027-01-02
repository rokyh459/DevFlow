import { describe, expect, it } from 'vitest'
import { joinBackup, newBackupRepo, renameBackupRepo, setUpBackup } from '@devflow/backend/github/sync/backup'
import { backupNames, backupRepos, findBackups } from '@devflow/backend/github/sync/findBackups'
import { syncBackup } from '@devflow/backend/github/sync/engine'
import { FORMAT_VERSION } from '@devflow/core/sync/files'
import { activeWorkspaceId, createWorkspace, deleteWorkspace, emptyWorkspace, listWorkspaces, removedHere, updateWorkspace, workspaceColor, workspaceInk } from '@devflow/core/workspace/registry'
import { currentWorkspace, databaseOf, DEFAULT_WORKSPACE, withWorkspace } from '@devflow/core/workspace/scope'
import { setAuth } from '@devflow/core/session'
import { notify } from '@devflow/core/notify/notify'
import { DEFAULT_PREFS } from '@devflow/core/notify/prefs'
import { shared } from '@devflow/core/database/shared'
import { TOKEN, client, ctx, db, execute } from '../../../tests/support/helpers'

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

describe('The colour of a workspace', () => {
  it('is one of those to choose from or any other, and nothing else', async () => {
    const colorAfter = async (color: string) => { await updateWorkspace(DEFAULT_WORKSPACE, { color }); return (await listWorkspaces())[0].color }
    expect(await colorAfter('teal')).toBe('teal')
    expect(await colorAfter('#FFE066')).toBe('#ffe066')
    expect(workspaceColor({ color: '#ffe066' })).toBe('#ffe066')
    expect(await colorAfter('red;background:url(x)')).toBe('blue')
  })

  it('is written on in dark when it is light', () => {
    expect(['blue', '#ffe066', '#ffffff', '#1d4ed8', '#000000'].map(color => workspaceInk({ color }))).toEqual(['light', 'dark', 'dark', 'light', 'light'])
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
    expect(await setUpBackup(client())).toEqual({ fullName: 'octo/devflow-backup', branch: 'main', found: 'existing' })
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
    expect(await withWorkspace(ws.id, () => setUpBackup(client()))).toEqual({ fullName: 'octo/devflow-backup-clients', branch: 'main', found: 'existing' })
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

  it('are emptied: nothing is left or comes back, the name, backup and other workspaces stay', async () => {
    const other = await work()
    await withWorkspace(other.id, () => execute('project.create', { name: 'Theirs' }))
    await execute('project.create', { name: 'Mine' })
    await setUpBackup(client())
    await syncBackup(client())
    const before = ctx.gh.files('octo/devflow-backup')

    const fresh = await emptyWorkspace(DEFAULT_WORKSPACE)
    expect((await listWorkspaces()).map(w => w.name)).toEqual(['Personal', 'Work'])
    expect([fresh.id === DEFAULT_WORKSPACE, fresh.backupId, await activeWorkspaceId()]).toEqual([false, undefined, fresh.id])
    expect(await databaseOf(fresh.id).projects.count()).toBe(0)
    expect(await databaseOf(fresh.id).backup.count()).toBe(0)
    expect(await removedHere()).toHaveLength(1)
    expect(ctx.gh.files('octo/devflow-backup')).toEqual(before)
    expect(await databaseOf(other.id).projects.count()).toBe(1)
    await expect(emptyWorkspace(DEFAULT_WORKSPACE)).rejects.toThrow('gone')
  })
})

describe('A backup repo shared by workspaces', () => {
  /** The first workspace, backed up with a project in it: the repo a new workspace may join. */
  async function personalBackup() {
    await execute('project.create', { name: 'Mine' })
    await setUpBackup(client())
    await syncBackup(client())
    return ctx.gh.files('octo/devflow-backup')
  }

  it('give a workspace that joins a branch of its own, and leave the first one’s files as they are', async () => {
    const before = await personalBackup()
    const ws = await work()
    expect(await withWorkspace(ws.id, () => joinBackup('octo/devflow-backup', client()))).toEqual({ fullName: 'octo/devflow-backup', branch: 'workspace/work', found: 'new' })
    await withWorkspace(ws.id, async () => { await execute('project.create', { name: 'Theirs' }); await syncBackup(client()) })
    expect(ctx.gh.files('octo/devflow-backup')).toEqual(before)
    const theirs = ctx.gh.files('octo/devflow-backup', 'workspace/work')
    expect(JSON.parse(theirs['devflow.json']).workspace).toMatchObject({ id: ws.id, name: 'Work' })
    expect(Object.values(theirs).some(f => f.includes('Theirs'))).toBe(true)
    expect(Object.values(theirs).some(f => f.includes('Mine'))).toBe(false)
    // The first workspace backs up on, as before.
    await execute('project.create', { name: 'Mine too' })
    await syncBackup(client())
    expect(Object.values(ctx.gh.files('octo/devflow-backup')).some(f => f.includes('Mine too'))).toBe(true)
    expect(Object.values(ctx.gh.files('octo/devflow-backup', 'workspace/work')).some(f => f.includes('Mine too'))).toBe(false)
  })

  it('are found again on their branch, on a computer that never saw them', async () => {
    await personalBackup()
    const ws = await work()
    await withWorkspace(ws.id, async () => { await joinBackup('octo/devflow-backup', client()); await syncBackup(client()) })
    await databaseOf(ws.id).backup.clear()
    expect(await withWorkspace(ws.id, () => setUpBackup(client()))).toEqual({ fullName: 'octo/devflow-backup', branch: 'workspace/work', found: 'existing' })
  })

  it('list each workspace in them, to restore one', async () => {
    await personalBackup()
    const ws = await work()
    await withWorkspace(ws.id, async () => { await joinBackup('octo/devflow-backup', client()); await syncBackup(client()) })
    expect(await backupRepos(client())).toEqual([{ fullName: 'octo/devflow-backup', defaultBranch: 'main', workspaces: ['Personal', 'Work'], own: true }])
    // Another computer, where only Personal is: Work's branch is offered to restore.
    await databaseOf(ws.id).backup.clear()
    await deleteWorkspace(ws.id)
    expect((await findBackups(client())).map(b => [b.fullName, b.branch, b.meta.workspace?.name])).toEqual([['octo/devflow-backup', 'workspace/work', 'Work']])
  })

  it('back up an empty repo on its default branch', async () => {
    ctx.gh.addRepo('octo/devflow-backup-spare')
    const ws = await work()
    expect(await withWorkspace(ws.id, () => joinBackup('octo/devflow-backup-spare', client()))).toMatchObject({ branch: 'main', found: 'new' })
  })

  it('aren’t renamed with one of their workspaces', async () => {
    await personalBackup()
    const ws = await work()
    await withWorkspace(ws.id, async () => { await joinBackup('octo/devflow-backup', client()); await syncBackup(client()) })
    await updateWorkspace(ws.id, { name: 'Clients' })
    expect(await withWorkspace(ws.id, () => renameBackupRepo(client()))).toEqual({ renamed: null })
    expect(ctx.gh.repo('octo/devflow-backup')).toBeTruthy()
  })

  it('refuse a public repo', async () => {
    ctx.gh.addRepo('octo/devflow-backup-open', { private: false })
    const ws = await work()
    await expect(withWorkspace(ws.id, () => joinBackup('octo/devflow-backup-open', client()))).rejects.toThrow('public')
  })

  it('can be left for a new repo of its own', async () => {
    await personalBackup()
    const ws = await work()
    await withWorkspace(ws.id, () => joinBackup('octo/devflow-backup', client()))
    expect(await withWorkspace(ws.id, () => newBackupRepo(client()))).toEqual({ fullName: 'octo/devflow-backup-work', branch: 'main', found: 'new' })
    expect(await databaseOf(ws.id).backup.get('backup')).toMatchObject({ repo: 'devflow-backup-work', branch: 'main', lastCommit: null })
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
