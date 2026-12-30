import { describe, expect, it, vi } from 'vitest'
import { setUpBackup } from '@devflow/backend/github/sync/backup'
import { pendingChanges } from '@devflow/backend/github/sync/pending'
import { syncBackup } from '@devflow/backend/github/sync/engine'
import { resolveConflict } from '@devflow/backend/shared/conflicts'
import { useDatabase } from '@devflow/core/database/db'
import { client, ctx, db, execute, getTask, newDevice, project, task } from '../../../tests/support/helpers'

const REPO = 'octo/devflow-backup'
const start = async () => { await setUpBackup(client()); return syncBackup(client()) }
const sync = () => syncBackup(client())
const path = (id: string, table = 'tasks', ext = 'json') => `${table}/${id}.${ext}`
const edit = (p: string, f: (o: any) => void) => { const o = JSON.parse(ctx.gh.files(REPO)[p]); f(o); ctx.gh.push(REPO, { [p]: `${JSON.stringify(o, null, 2)}\n` }) }

describe('setting up', () => {
  it('creates a private repo and fills it', async () => {
    const p = await project({ goal: 'Ship' })
    const t = await task(p.id, 'First')
    expect(await setUpBackup(client())).toEqual({ fullName: REPO, branch: 'main', found: 'new' })
    await sync()
    expect(ctx.gh.repo(REPO).private).toBe(true)
    const files = ctx.gh.files(REPO)
    expect(JSON.parse(files[path(t.id)]).title).toBe('First')
    expect(files['README.md']).toContain('## Dev Flow (DF)')
    expect(files['AGENTS.md']).toContain('MCP tools')
    expect(JSON.stringify(files)).not.toContain('"token"')
  })
  it('never touches a repo that only has the name', async () => {
    ctx.gh.addRepo(REPO, { files: { 'hello.txt': 'mine' } })
    ctx.gh.addRepo('octo/devflow-backup-2', { files: { 'devflow.json': '{"format":1,"workspace":{}}' } })
    expect((await setUpBackup(client())).fullName).toBe('octo/devflow-backup-3')
    expect(ctx.gh.files(REPO)).toEqual({ 'hello.txt': 'mine' })
  })
  it('doesn’t use an empty public repo', async () => {
    ctx.gh.addRepo(REPO, { private: false })
    expect((await setUpBackup(client())).fullName).toBe('octo/devflow-backup-2')
  })
  it('brings everything back on a new computer', async () => {
    const p = await project()
    const t = await task(p.id, 'Task', { blockedBy: [], acceptance: [{ text: 'ok' }] })
    const note = (await execute('note.create', { projectId: p.id, taskId: t.id, title: 'N', body: 'line\n\n---\nmore\n' })).result
    const html = (await execute('doc.create', { projectId: p.id, title: 'a --> b', format: 'page', body: '<!DOCTYPE html>\n<!-- a comment -->\n<p>é</p>\n' })).result
    const erd = (await execute('doc.create', { projectId: p.id, title: 'Data', body: 'x\n\n```erd places="users:10,-20 a%20b:0,3"\n// --- note\nusers { id uuid pk }\n"a b" > users\n```\n' })).result
    const png = Buffer.from([0x89, 0x50, 0, 255, 254, 10])
    const file = (await execute('doc.attach', { projectId: p.id, name: 'a.png', mime: 'image/png', data: png.toString('base64') })).result
    await start()
    expect(ctx.gh.raw(REPO, `files/${file.id}.png`).equals(png)).toBe(true)
    const before = { tasks: await db.tasks.toArray(), notes: await db.notes.toArray(), docs: await db.docs.toArray() }

    await newDevice()
    expect((await setUpBackup(client())).found).toBe('existing')
    const r = await sync()
    expect(r.pushed).toBe(0)
    expect({ tasks: await db.tasks.toArray(), notes: await db.notes.toArray(), docs: await db.docs.toArray() }).toEqual(before)
    expect((await db.notes.get(note.id))!.body).toBe('line\n\n---\nmore\n')
    expect((await db.docs.get(html.id))!.title).toBe('a --> b')
    expect(await db.docs.get(erd.id)).toMatchObject({ format: 'md', body: erd.body })
    expect((await db.files.get(file.id))!.data).toBe(png.toString('base64'))
    expect((await db.activity.count())).toBeGreaterThan(3)
  })
})

describe('staying in step', () => {
  it('does nothing when nothing changed', async () => {
    await project(); await start()
    ctx.gh.calls = []
    expect(await sync()).toEqual({ pulled: 0, pushed: 0, conflicts: 0, rejected: 0 })
    expect(ctx.gh.calls.length).toBe(3)
  })
  it('remembers exactly what is in the repo after a change and a deletion', async () => {
    const p = await project(), t = await task(p.id, 'Stays'), gone = await task(p.id, 'Goes')
    await start()
    const put = vi.spyOn(db.syncBase, 'bulkPut')
    await execute('task.update', { id: t.id, title: 'Changed' })
    await db.tasks.delete(gone.id)
    await sync()
    // What is as it was isn't written again.
    expect((put.mock.calls.at(-1)![0] as unknown as { path: string }[]).map(b => b.path)).not.toContain(path(p.id, 'projects'))
    const bases = await db.syncBase.toArray(), files = ctx.gh.files(REPO)
    expect(bases.map(b => b.path).sort()).toEqual(Object.keys(files).sort())
    expect(bases.find(b => b.path === path(t.id))!.content).toBe(files[path(t.id)])
    ctx.gh.calls = []
    expect(await sync()).toEqual({ pulled: 0, pushed: 0, conflicts: 0, rejected: 0 })
  })
  it('merges different fields, combines lists, and asks about the same field', async () => {
    const p = await project(), t = await task(p.id, 'T', { labels: ['a', 'b'] })
    await start()
    edit(path(t.id), o => { o.priority = 'High'; o.labels = ['a', 'c']; o.title = 'Theirs' })
    await execute('task.update', { id: t.id, size: 'L', title: 'Mine', labels: ['a', 'b', 'd'] })
    const r = await sync()
    expect(r.conflicts).toBe(1)
    const now = await getTask(t.id)
    expect(now).toMatchObject({ priority: 'High', size: 'L', title: 'Mine' })
    expect([...now.labels].sort()).toEqual(['a', 'c', 'd'])
    const [c] = await db.conflicts.toArray()
    await resolveConflict(c.id, 'remote')
    expect((await getTask(t.id)).title).toBe('Theirs')
    expect(await db.conflicts.count()).toBe(0)
  })
  it('keeps an edit made while files were downloading', async () => {
    const p = await project(), t = await task(p.id, 'T')
    await start()
    edit(path(t.id), o => { o.priority = 'High' })
    ctx.gh.onBlob = () => execute('task.update', { id: t.id, title: 'Typed just now' })
    await sync()
    ctx.gh.onBlob = null
    expect(await getTask(t.id)).toMatchObject({ title: 'Typed just now', priority: 'High' })
  })
  it('tries again when someone pushed first', async () => {
    const p = await project(), t = await task(p.id, 'T')
    await start()
    await execute('task.update', { id: t.id, title: 'New' })
    ctx.gh.beforePush = () => { ctx.gh.push(REPO, { 'mine.txt': 'x' }) }
    await sync()
    expect(JSON.parse(ctx.gh.files(REPO)[path(t.id)]).title).toBe('New')
    expect(ctx.gh.files(REPO)['mine.txt']).toBe('x')
  })
  it('renumbers the newer of two tasks numbered the same offline', async () => {
    const p = await project()
    await start()
    const a = db
    const b = await newDevice()
    await setUpBackup(client()); await sync()
    useDatabase(a)
    const onA = await task(p.id, 'From A'); await sync()
    await new Promise(r => setTimeout(r, 3))
    useDatabase(b)
    const onB = await task(p.id, 'From B')
    expect([onA.number, onB.number]).toEqual([1, 1])
    await sync()
    expect(await getTask(onB.id)).toMatchObject({ number: 2, aliases: ['DF-1'] })
    useDatabase(a)
    await sync()
    expect((await db.tasks.toArray()).map(t => t.number).sort()).toEqual([1, 2])
  })
  it('deletes for good on both sides', async () => {
    const p = await project(), t = await task(p.id, 'T')
    await start()
    await execute('task.delete', { id: t.id }); await sync()
    expect(ctx.gh.files(REPO)[path(t.id)]).toContain('"deletedAt": "')
    await execute('trash.empty', {}); await sync()
    expect(ctx.gh.files(REPO)[path(t.id)]).toBeUndefined()
    ctx.gh.push(REPO, { [path(p.id, 'projects')]: null })
    await sync()
    expect(await db.projects.count()).toBe(0)
  })
  it('pauses when the repo becomes public', async () => {
    const p = await project(); await start()
    ctx.gh.repo(REPO).private = false
    await task(p.id, 'Secret')
    await expect(sync()).rejects.toThrow(/is public, so backup is paused/)
    expect(JSON.stringify(ctx.gh.files(REPO))).not.toContain('Secret')
    expect(await db.backup.get('backup')).toMatchObject({ paused: 'public' })
    ctx.gh.repo(REPO).private = true
    await sync()
    expect(await db.backup.get('backup')).toMatchObject({ paused: null, lastError: null })
  })
})

describe('what a backup’s commit says', () => {
  const latest = async () => (await client().recentCommits({ owner: 'octo', repo: 'devflow-backup' }, 'main', 1))[0]
  it('names what changed, its kind and project, and counts the rest', async () => {
    const p = await project()
    await start()
    const a = await task(p.id, 'Write the plan'); await sync()
    expect(await latest()).toMatchObject({ message: 'Added “Write the plan”', about: 'Task · Dev Flow' })
    await execute('task.update', { id: a.id, title: 'Write the whole plan' })
    await task(p.id, 'Second'); await task(p.id, 'Third'); await sync()
    expect(await latest()).toMatchObject({ message: expect.stringMatching(/^Added “(Second|Third)”, “(Second|Third)” and 1 more$/), about: '3 tasks · Dev Flow' })
    await execute('task.delete', { id: a.id }); await sync()
    expect((await latest()).message).toBe('Trashed “Write the whole plan”')
    await execute('trash.empty', {}); await sync()
    expect(await latest()).toMatchObject({ message: 'Deleted “Write the whole plan”', about: 'Task · Dev Flow' })
  })
  it('never closes an issue or mentions someone because of a title', async () => {
    const p = await project()
    await start()
    await task(p.id, 'Fixes octo/app#3 for @mona, see https://github.com/octo/app/issues/4'); await sync()
    const { message } = await latest()
    expect(message).not.toMatch(/#3|@mona|github\.com\//)
    expect(message.replaceAll('\u200b', '')).toContain('Fixes octo/app#3 for @mona')
  })
})

describe('files edited by hand', () => {
  it('takes in a new file, gives it an id and a number', async () => {
    const p = await project(); await start()
    ctx.gh.push(REPO, { 'tasks/fix-login.json': JSON.stringify({ title: 'Fix login', projectId: p.id }) })
    await sync()
    const [t] = await db.tasks.toArray()
    expect(t).toMatchObject({ title: 'Fix login', number: 1, via: 'repo' })
    const files = ctx.gh.files(REPO)
    expect(files['tasks/fix-login.json']).toBeUndefined()
    expect(files[path(t.id)]).toBeTruthy()
  })
  it('keeps what doesn’t fit aside and puts the good version back', async () => {
    const p = await project(), t = await task(p.id, 'T')
    await start()
    edit(path(t.id), o => { o.status = 'Nearly' })
    ctx.gh.push(REPO, { 'docs/x.html': '<script>alert(1)</script>' })
    const r = await sync()
    expect(r.rejected).toBe(2)
    expect((await db.rejected.toArray()).map(x => x.reason).join()).toMatch(/status/)
    expect(JSON.parse(ctx.gh.files(REPO)[path(t.id)]).status).toBe('Todo')
    expect(await db.docs.count()).toBe(0)
    expect((await sync()).rejected).toBe(0)
  })
  it('leaves out docs in the retired “Designed” format, without calling them broken', async () => {
    await project(); await start()
    const front = JSON.stringify({ id: '01JDXDESGNED00000000000000', title: 'Old', format: 'html', template: 'blank', updatedAt: '2026-01-01T00:00:00.000Z' })
    ctx.gh.push(REPO, { 'docs/01JDXDESGNED00000000000000.html': `<!--devflow\n${front}\n-->\n\n<df-hero title="Old"></df-hero>\n` })
    const r = await sync()
    expect(r.rejected).toBe(0)
    expect(await db.docs.count()).toBe(0)
  })
})

describe('sounds of one’s own', () => {
  const sound = (id: string) => ({ id, name: `Sound ${id}`, mime: 'audio/mpeg', ext: 'mp3' as const, start: 0.5, end: 2, volume: 0.7, duration: 3, updatedAt: '2026-12-18T10:00:00.000Z' })
  const bytes = Buffer.from([0x49, 0x44, 0x33, 4, 0, 0, 255, 1, 2, 3])
  it('go to the backup, description and file, and come back on another computer', async () => {
    const { saveCustomSound, customSounds, soundData } = await import('@devflow/core/notify/sounds')
    await saveCustomSound(sound('ding'), new Blob([bytes], { type: 'audio/mpeg' }))
    await start()
    expect(JSON.parse(ctx.gh.files(REPO)['sounds/ding.json'])).toMatchObject({ name: 'Sound ding', start: 0.5, end: 2, ext: 'mp3' })
    expect(ctx.gh.raw(REPO, 'sounds/ding.mp3').equals(bytes)).toBe(true)

    await newDevice()
    await setUpBackup(client())
    expect((await sync()).pushed).toBe(0)
    expect(await customSounds()).toEqual([sound('ding')])
    expect(await soundData('ding')).toBe(bytes.toString('base64'))
  })
  it('deleted on one computer, go from the other', async () => {
    const { saveCustomSound, deleteCustomSound, customSounds } = await import('@devflow/core/notify/sounds')
    await saveCustomSound(sound('pop'), new Blob([bytes], { type: 'audio/mpeg' }))
    await start()
    await deleteCustomSound('pop')
    await sync()
    expect(ctx.gh.files(REPO)['sounds/pop.json']).toBeUndefined()
    expect(ctx.gh.raw(REPO, 'sounds/pop.mp3')).toBeUndefined()
    expect(await customSounds()).toEqual([])
  })
  it('added to the repo from outside, come in on the next backup', async () => {
    const { customSounds, soundData } = await import('@devflow/core/notify/sounds')
    await start()
    ctx.gh.push(REPO, { 'sounds/meme-01.json': `${JSON.stringify(sound('meme-01'), null, 2)}\n`, 'sounds/meme-01.mp3': bytes })
    const r = await sync()
    expect(r.pushed).toBe(0)
    expect(await customSounds()).toEqual([sound('meme-01')])
    expect(await soundData('meme-01')).toBe(bytes.toString('base64'))
  })
  it('renamed in the repo, take the new name', async () => {
    const { customSounds, saveCustomSound } = await import('@devflow/core/notify/sounds')
    await saveCustomSound(sound('meme-02'), new Blob([bytes], { type: 'audio/mpeg' }))
    await start()
    ctx.gh.push(REPO, { 'sounds/meme-02.json': `${JSON.stringify({ ...sound('meme-02'), name: 'Crickets', updatedAt: '2026-12-18T22:30:00.000Z' }, null, 2)}\n` })
    await sync()
    expect((await customSounds())[0].name).toBe('Crickets')
  })
})

it('lists what the backup doesn’t have yet', async () => {
  const p = await project(), kept = await task(p.id, 'Kept'), gone = await task(p.id, 'Gone')
  await start()
  expect(await pendingChanges()).toEqual([])
  await execute('task.update', { id: kept.id, title: 'Renamed' })
  await task(p.id, 'Added')
  await db.tasks.delete(gone.id)
  expect((await pendingChanges()).map(x => `${x.what} ${x.title}`).sort()).toEqual(['changed Renamed', 'deleted Gone', 'new Added'])
  await sync()
  expect(await pendingChanges()).toEqual([])
})
