import { describe, expect, it, vi } from 'vitest'
import { bytesToBase64 } from '@devflow/core/b64'
import type { DevFlowDB } from '@devflow/core/database/db'
import { getPrefs, PREFS_KEY } from '@devflow/core/notify/prefs'
import { getShortcuts, SHORTCUTS_KEY } from '@devflow/core/shortcuts/prefs'
import { client, ctx, db, execute, project, task } from '../../../tests/support/helpers'
import { device, everything, lost, meet, on, syncNow } from '../../../tests/support/devices'

/* What two devices with one backup do to each other. */

vi.setConfig({ testTimeout: 20_000 }) // several devices, each with a database of its own
const REPO = 'octo/devflow-backup'
const data = (text: string) => bytesToBase64(new TextEncoder().encode(text))
const attach = async () => (await execute('doc.attach', { projectId: (await project()).id, name: 'a.txt', mime: 'text/plain', data: data('one') })).result.id as string
/** Two devices that have the same. */
async function two(fill: () => Promise<unknown> = async () => {}): Promise<[DevFlowDB, DevFlowDB]> {
  const a = await device()
  await fill(); await syncNow()
  return [a, await device()]
}
/** They end the same, with nothing out of sight, and then stay quiet. */
async function agree(...devices: DevFlowDB[]) {
  await meet(...devices, ...devices)
  const [first, ...rest] = await Promise.all([]).then(async () => { const out = []; for (const d of devices) out.push(await everything(d)); return out })
  for (const r of rest) expect(r).toEqual(first)
  for (const d of devices) {
    expect(await lost(d)).toEqual([])
    expect(await on(d, () => db.rejected.toArray())).toEqual([])
  }
  const commits = ctx.gh.repo(REPO)!.commits.size
  await meet(...devices)
  expect(ctx.gh.repo(REPO)!.commits.size).toBe(commits)
}
/** Changes a file of the backup as another program would. */
async function edit(path: string, change: (file: Record<string, unknown>) => void) {
  const gh = client(), ref = { owner: 'octo', repo: 'devflow-backup' }, head = (await gh.getHead(ref, 'main'))!
  const file = JSON.parse(ctx.gh.files(REPO)[path]) as Record<string, unknown>
  change(file)
  await gh.commit(ref, 'main', head, [{ path, content: `${JSON.stringify(file, null, 2)}\n` }], 'by hand')
}

describe('settings', () => {
  const kv = (key: string, value: unknown) => db.kv.put({ key, value })
  const keys = async (change: (keys: Awaited<ReturnType<typeof getShortcuts>>['keys']) => void) => {
    const prefs = await getShortcuts(), next = { ...prefs.keys }
    change(next)
    await kv(SHORTCUTS_KEY, { ...prefs, keys: next })
  }
  it('one that is taken away on one device goes from the other, and doesn’t come back', async () => {
    const [a, b] = await two(async () => {
      await kv(PREFS_KEY, { ...await getPrefs(), kinds: { 'task.due': { sound: 'off' } } })
      await keys(k => { k['nav.home'] = ['G H']; k['nav.tasks'] = ['G T'] })
    })
    expect(await on(b, async () => [(await getShortcuts()).keys, (await getPrefs()).kinds['task.due']?.sound])).toEqual([{ 'nav.home': ['G H'], 'nav.tasks': ['G T'] }, 'off'])
    await on(a, async () => { await keys(k => { delete k['nav.home'] }); await kv(PREFS_KEY, { ...await getPrefs(), kinds: {} }) })
    await agree(a, b)
    for (const d of [a, b]) {
      expect(await on(d, async () => (await getShortcuts()).keys)).toEqual({ 'nav.tasks': ['G T'] })
      expect(await on(d, async () => (await getPrefs()).kinds['task.due']?.sound)).toBeUndefined()
    }
  })
  it('each device’s own change stays, and one changed there survives being taken away here', async () => {
    const [a, b] = await two(() => keys(k => { k['nav.home'] = ['G H']; k['nav.tasks'] = ['G T'] }))
    await on(a, () => keys(k => { delete k['nav.home']; k['nav.notes'] = ['G N'] }))
    await on(b, () => keys(k => { k['nav.home'] = ['G X'] }))
    await agree(a, b)
    expect(await on(a, async () => (await getShortcuts()).keys)).toEqual({ 'nav.home': ['G X'], 'nav.tasks': ['G T'], 'nav.notes': ['G N'] })
  })
})

describe('deleted on one, used on the other', () => {
  it('what was added to a project that went to Trash goes there with it, and comes back with it', async () => {
    let id = ''
    const [a, b] = await two(async () => { id = (await project()).id; await task(id, 'Old') })
    await on(a, () => execute('project.delete', { id }))
    const made = await on(b, () => task(id, 'New'))
    await agree(a, b)
    await on(b, () => execute('project.restore', { id }))
    await agree(b, a)
    expect(await on(a, async () => (await db.tasks.toArray()).filter(t => !t.deletedAt).map(t => t.title).sort())).toEqual(['New', 'Old'])
    expect(made.id).toBeTruthy()
  })
  it.each([['the one that deleted syncs first', true], ['the other syncs first', false]])('a project deleted forever stays when something was added to it: %s', async (_, first) => {
    let id = ''
    const [a, b] = await two(async () => { id = (await project()).id; await task(id, 'Old') })
    await on(a, async () => { await execute('project.delete', { id }); await execute('trash.empty', {}) })
    await on(b, async () => { await task(id, 'New'); await execute('note.create', { projectId: id, title: 'Note', body: 'x' }) })
    await (first ? agree(a, b) : agree(b, a))
    for (const d of [a, b]) expect(await on(d, async () => [(await db.projects.get(id))?.name, (await db.tasks.toArray()).map(t => t.title)])).toEqual(['Dev Flow', ['New']])
  })
  it('a note put in a folder that went to Trash is at the top of the project', async () => {
    let p = '', f = ''
    const [a, b] = await two(async () => { p = (await project()).id; f = (await execute('folder.create', { projectId: p, name: 'F' })).result.id })
    await on(a, () => execute('folder.delete', { id: f }))
    const n = await on(b, async () => (await execute('note.create', { projectId: p, folderId: f, title: 'N', body: '' })).result)
    await agree(a, b)
    for (const d of [a, b]) expect(await on(d, () => db.notes.get(n.id))).toMatchObject({ folderId: null, deletedAt: null })
  })
  it('a subtask added to a task that went to Trash is a task of its own', async () => {
    let p = '', t = ''
    const [a, b] = await two(async () => { p = (await project()).id; t = (await task(p, 'Parent')).id })
    await on(a, () => execute('task.delete', { id: t }))
    const kid = await on(b, () => task(p, 'Kid', { parentId: t }))
    await agree(a, b)
    for (const d of [a, b]) expect(await on(d, () => db.tasks.get(kid.id))).toMatchObject({ parentId: null, deletedAt: null })
  })
})

describe('the same thing done on both', () => {
  it('a repeating task finished on both comes back once', async () => {
    let id = ''
    const [a, b] = await two(async () => { id = (await task((await project()).id, 'Water', { dueDate: '2099-01-01', repeat: { every: 1, unit: 'week' } })).id })
    for (const d of [a, b]) await on(d, () => execute('task.update', { id, status: 'Done' }))
    await agree(a, b)
    expect(await on(a, async () => (await db.tasks.toArray()).filter(t => t.status !== 'Done').length)).toBe(1)
  })
  it('it can still be finished, opened again and finished', async () => {
    await device()
    const { id } = await task((await project()).id, 'Water', { dueDate: '2099-01-01', repeat: { every: 1, unit: 'week' } })
    await execute('task.update', { id, status: 'Done' })
    await execute('task.reopen', { id })
    await execute('task.update', { id, status: 'Done' })
    const open = (await db.tasks.toArray()).filter(t => t.status !== 'Done' && !t.deletedAt)
    expect(open).toMatchObject([{ dueDate: '2099-01-08', repeat: { every: 1, unit: 'week' } }])
  })
  it('projects with the same key and tasks with the same number are told apart the same everywhere', async () => {
    const [a, b] = await two()
    for (const d of [a, b]) await on(d, async () => { const p = await project(); await task(p.id, 'One'); await task(p.id, 'Two') })
    await agree(a, b)
    expect(new Set(await on(b, async () => (await db.projects.toArray()).map(p => p.key))).size).toBe(2)
  })
})

describe('devices with another version of DevFlow', () => {
  it('a field this one doesn’t know isn’t taken out of the backup', async () => {
    let id = ''
    const [a] = await two(async () => { id = (await project()).id })
    await edit(`projects/${id}.json`, f => { f.future = 'kept'; f.updatedAt = new Date().toISOString() })
    await meet(a)
    expect(JSON.parse(ctx.gh.files(REPO)[`projects/${id}.json`]).future).toBe('kept')
  })
  it('one that doesn’t know a field yet doesn’t empty it here', async () => {
    let id = ''
    const [a] = await two(async () => { id = (await project({ goal: 'Win' })).id; await execute('project.update', { id, pinned: true }) })
    await edit(`projects/${id}.json`, f => { delete f.pinned; f.name = 'Renamed there'; f.updatedAt = new Date().toISOString() })
    await meet(a)
    expect(await on(a, () => db.projects.get(id))).toMatchObject({ name: 'Renamed there', pinned: true, goal: 'Win' })
  })
})

describe('files and texts', () => {
  it('text comes back as it was written', async () => {
    const odd = ['a\r\nb', 'ends\n', '\n\nstarts', '---\nid: x\n---\n', 'a\r', '', ' ', '\t', '-->\n<!--devflow', 'é🙂\u2028x']
    let p = ''
    const [a, b] = await two(async () => {
      p = (await project()).id
      for (const [i, body] of odd.entries()) {
        await execute('note.create', { projectId: p, title: ['null', '2026-01-01', '# x: y', '"', '- a', '\u2028', '~', '{', 'yes', '|'][i], body })
        await execute('snippet.create', { title: `s${i}`, body })
      }
    })
    await agree(a, b)
    const bodies = (d: DevFlowDB) => on(d, async () => [...await db.notes.toArray(), ...await db.snippets.toArray()].map(n => [n.title, n.body]).sort())
    expect(await bodies(b)).toEqual(await bodies(a))
    expect((await bodies(b)).filter(([t]) => t.startsWith('s')).map(([, x]) => x)).toEqual(odd)
  })
  it('a file renamed on one device while its contents changed on the other keeps both', async () => {
    let id = ''
    const [a, b] = await two(async () => { id = await attach() })
    await on(a, () => execute('doc.update', { id, title: 'Better' }))
    await on(b, () => execute('doc.replaceFile', { id, data: data('two') }))
    await agree(a, b)
    expect(await on(a, async () => [(await db.docs.get(id))!.title, (await db.files.get(id))!.data])).toEqual(['Better', data('two')])
  })
  it('a file deleted forever on one while it was changed on the other stays', async () => {
    let id = ''
    const [a, b] = await two(async () => { id = await attach() })
    await on(a, async () => { await execute('doc.delete', { id }); await execute('trash.empty', {}) })
    await on(b, () => execute('doc.replaceFile', { id, data: data('two, longer') }))
    await agree(a, b)
    expect(await on(a, async () => (await db.files.get(id))?.data)).toBe(data('two, longer'))
  })
})

describe('when something goes wrong halfway', () => {
  it('an answer that got lost asks nothing about one’s own change', async () => {
    let id = ''
    const [a, b] = await two(async () => { id = (await project()).id })
    await on(a, () => execute('project.update', { id, name: 'First' }))
    const real = ctx.gh.fetch
    let cut = false
    ctx.gh.fetch = (async (...args: Parameters<typeof real>) => {
      const r = await real(...args)
      if (cut || args[1]?.method !== 'PATCH') return r
      cut = true
      throw new TypeError('Failed to fetch')
    }) as typeof real
    await expect(on(a, syncNow)).rejects.toThrow()
    ctx.gh.fetch = real
    await on(a, () => execute('project.update', { id, name: 'Second' }))
    await agree(a, b)
    expect(await on(b, async () => (await db.projects.get(id))!.name)).toBe('Second')
    expect(await on(a, () => db.conflicts.count())).toBe(0)
  })
  it('three devices that push at the same time all get through', async () => {
    const [a, b] = await two(() => project()), c = await device()
    for (const [i, d] of [a, b, c].entries()) await on(d, () => execute('note.create', { title: `n${i}`, body: '' }))
    await agree(a, b, c)
    expect(await on(c, () => db.notes.count())).toBe(3)
  })
})
