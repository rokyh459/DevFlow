import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { execute, undoRun } from '@devflow/core/actions/registry'
import { agentTools, runTool } from '@devflow/core/agent/tools'
import { autoOf, everyOf, getUsual, setUsual, sources, USUAL_KEY } from '@devflow/core/local/sources'
import { setLocal } from '@devflow/core/session'
import { look } from '@devflow/modules/docs/sources/auto'
import { addFrom } from '@devflow/modules/docs/sources/connect'
import { docsWorker } from '@devflow/modules/docs/worker'
import { addModuleTools } from '@devflow/modules/system/agent'
import { db, project } from '../../../tests/support/helpers'
import { computer, helperHere } from '../../../tests/support/helper'

/* How docs that listen follow the defaults in Settings, apply by themselves, and what agents can set. */

let pc: ReturnType<typeof computer>
beforeEach(() => { pc = computer(); pc.use(); helperHere() })
afterEach(async () => { await setLocal(USUAL_KEY, null); rmSync(pc.home, { recursive: true, force: true }) })
const at = (name: string) => path.join(pc.home, 'notes', name)
const write = (name: string, text: string) => { mkdirSync(path.dirname(at(name)), { recursive: true }); writeFileSync(at(name), text) }
/** A folder with a.md and b.md that listens. */
const start = async () => { write('a.md', 'a'); write('b.md', 'b'); return (await addFrom([path.join(pc.home, 'notes')], { projectId: (await project()).id, folderId: null })).ids[0] }
const now = async () => (await sources.links()).map(l => [everyOf(l), autoOf(l)])
const left = async (id: string) => { const all = await sources.links(); return (await look(all.find(l => l.link === id)!, all))!.changes.map(c => [c.path, c.side]) }
const doc = async (title: string) => (await db.docs.toArray()).find(d => d.title === title)!

it('follows the defaults, until it has a choice of its own, and again without it', async () => {
  const id = await start()
  expect(await now()).toEqual([[5, false]])
  await setUsual({ every: 900 }); await setUsual({ auto: true })
  expect(await now()).toEqual([[900, true]])
  await sources.every(id, 30); await sources.auto(id, false)
  expect(await now()).toEqual([[30, false]])
  await sources.every(id, null); await sources.auto(id, null)
  expect(await now()).toEqual([[900, true]])
})

it('takes no default from storage that can’t be chosen', async () => {
  await setLocal(USUAL_KEY, { every: 1, auto: 'yes' })
  expect(await getUsual()).toEqual({ every: 5, auto: false, autoWrite: false, gone: 'ask' })
})

it('says the helper is too old to go back to the default', async () => {
  const runtime = (globalThis as unknown as { chrome: { runtime: { sendMessage: unknown } } }).chrome.runtime
  runtime.sendMessage = async () => ({ ok: false, error: 'Choose how often to check.' })
  await expect(sources.every('x', null)).rejects.toThrow(/older than DevFlow/)
  await expect(sources.every('x', 7)).rejects.toThrow('Choose how often')
})

it('asks about everything while applying by itself is off', async () => {
  const id = await start()
  write('a.md', 'A')
  expect([await left(id), (await doc('a')).body]).toEqual([[['a.md', 'in']], 'a'])
})

it('takes in edited and new files by itself, and still asks about deleted ones and both sides', async () => {
  const id = await start()
  await sources.auto(id, true)
  write('a.md', 'A'); write('new.md', 'n')
  expect(await left(id)).toEqual([])
  expect([(await doc('a')).body, (await doc('new')).body]).toEqual(['A', 'n'])
  rmSync(at('new.md')); write('a.md', 'mine'); await execute('doc.update', { id: (await doc('a')).id, body: 'theirs' }); await execute('doc.update', { id: (await doc('b')).id, body: 'B' })
  expect(await left(id)).toEqual([['a.md', 'both'], ['b.md', 'out'], ['new.md', 'in']])
  expect([(await doc('new')).deletedAt, readFileSync(at('b.md'), 'utf8'), readFileSync(at('a.md'), 'utf8')]).toEqual([null, 'b', 'mine'])
})

it('doesn’t do again what was undone, or bring back what is in Trash', async () => {
  const id = await start()
  await sources.auto(id, true)
  write('a.md', 'A')
  await left(id)
  await undoRun((await db.runs.orderBy('at').filter(r => r.action === 'source.apply').last())!.id)
  expect([await left(id), (await doc('a')).body]).toEqual([[['a.md', 'in']], 'a'])
  await execute('doc.delete', { id: (await doc('b')).id })
  write('b.md', 'B')
  expect(await left(id)).toEqual([['a.md', 'in'], ['b.md', 'in']])
  // The next edit is asked about too: DevFlow has another version than the file had.
  write('a.md', 'next')
  expect([await left(id), (await doc('a')).body]).toEqual([[['a.md', 'both'], ['b.md', 'in']], 'a'])
})

it('two that look at once apply a new file once, and the background does it without a notice', async () => {
  const id = await start()
  await sources.auto(id, true)
  write('new.md', 'n')
  await Promise.all([left(id), left(id)])
  expect((await db.docs.toArray()).filter(d => d.title === 'new')).toHaveLength(1)
  write('new.md', 'N')
  expect(await docsWorker.notices![0].now()).toEqual([])
  expect((await doc('new')).body).toBe('N')
})

it('agents read and change the defaults and each one’s own choices, and nothing else', async () => {
  const id = await start(), tools = agentTools({ openPage: () => {}, sync: async () => null, addTools: addModuleTools })
  const call = async (input: unknown) => {
    const r = await runTool(tools, 'file_sources', input, { name: 'Claude Code', session: 's' })
    return r as { isError?: boolean; content: { text: string }[] }
  }
  expect((await call({ every: 300, autoApply: true, onDelete: 'trash' })).isError).toBeUndefined()
  expect(await getUsual()).toEqual({ every: 300, auto: true, autoWrite: false, gone: 'trash' })
  await call({ id, every: 0, autoApply: false })
  expect(await now()).toEqual([[0, false]])
  const { content: [{ text }] } = await call({})
  for (const part of [id, 'notes', path.join(pc.home, 'notes'), 'autoApply']) expect(text).toContain(part)
  await call({ id, autoWrite: true })
  expect([(await sources.links())[0].autoWrite, (await getUsual()).autoWrite]).toEqual([true, false])
  await call({ id, autoWrite: null, onDelete: 'keep' })
  expect((await sources.links())[0].autoWrite).toBeUndefined()
  expect((await sources.links())[0].gone).toBe('keep')
  await call({ id, every: null, autoApply: null, onDelete: null })
  expect((await sources.links())[0].gone).toBeUndefined()
  expect(await now()).toEqual([[300, true]])
  const inFolder = (await doc('a')).id
  for (const [bad, why] of [
    [{ every: 7 }, /Use one of/], [{ every: null }, /need a value/], [{ id: 'nope', every: 5 }, /doesn’t listen/], [{ id: inFolder, every: 5 }, /doesn’t listen/],
  ] as const) {
    const r = await call(bad)
    expect([r.isError, r.content[0].text]).toEqual([true, expect.stringMatching(why)])
  }
})
