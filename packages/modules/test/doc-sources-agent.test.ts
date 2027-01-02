import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { decideApproval } from '@devflow/core/actions/repoActions'
import { agentTools, runTool } from '@devflow/core/agent/tools'
import { sources, USUAL_KEY } from '@devflow/core/local/sources'
import { setLocal } from '@devflow/core/session'
import { addModuleTools } from '@devflow/modules/system/agent'
import { db, execute, project } from '../../../tests/support/helpers'
import { computer, helperHere } from '../../../tests/support/helper'

/* An agent links a folder of docs, pulls it and keeps it in sync, and reads and saves files: with its tools alone. */

let pc: ReturnType<typeof computer>
beforeEach(() => { pc = computer(); pc.use(); helperHere(); mkdirSync(at('')) })
afterEach(async () => { await setLocal(USUAL_KEY, null); rmSync(pc.home, { recursive: true, force: true }) })
const at = (file: string) => path.join(pc.home, 'workspace', file)
const write = (file: string, text: string | Uint8Array) => { mkdirSync(path.dirname(at(file)), { recursive: true }); writeFileSync(at(file), text) }
const text = (file: string) => readFileSync(at(file), 'utf8')

interface Answer { status?: string; approvalId?: string; what?: string[]; error?: string; path?: string; runId?: string; over5MB?: string[] }
interface Row { path: string; side: string; what: string; needs?: string; error?: string }
type Told = Answer & Partial<Record<'applied' | 'left' | 'failed', Row[]>>
const tools = agentTools({ openPage: () => {}, sync: async () => null, addTools: addModuleTools }), agent = { name: 'Claude Code', session: 's' }
/** A long list comes as columns and rows. */
const rows = (v: unknown) => {
  const t = v as { cols?: string[]; rows?: unknown[][] } | undefined
  return t?.cols ? t.rows!.map(r => Object.fromEntries(t.cols!.flatMap((c, i) => (r[i] == null ? [] : [[c, r[i]]])))) : v
}
async function raw(name: string, input: unknown) {
  const r = await runTool(tools, name, input, agent) as { isError?: boolean; content: { text: string }[] }
  if (r.isError) throw new Error(r.content[0].text)
  return r.content[0].text
}
const call = async (name: string, input: unknown) => Object.fromEntries(Object.entries(JSON.parse(await raw(name, input))).map(([k, v]) => [k, rows(v)])) as Told
/** The person answers what the call waits for. What they were shown comes along. */
async function answered(name: string, input: unknown, decision: 'once' | 'deny') {
  const going = call(name, input)
  going.catch(() => {})
  for (;;) {
    const a = (await db.approvals.where('status').equals('waiting').toArray())[0]
    if (a) { await decideApproval(a.id, decision); return { shown: a, answer: await going } }
    const early = await Promise.race([going.then(() => true), new Promise<false>(r => setTimeout(() => r(false), 10))])
    if (early) throw new Error('It didn’t ask.')
  }
}
const paths = (l?: Row[]) => (l ?? []).map(r => r.path).sort()
const doc = async (title: string) => (await db.docs.toArray()).find(d => d.title === title)!

const PDF = Uint8Array.from({ length: 3000 }, (_, i) => (i * 7) % 256), b64 = (b: Uint8Array) => Buffer.from(b).toString('base64')
/** workspace: plan.md, api/spec.md, api/deep/scan.pdf, api/deep/seed.json */
async function docs() {
  const projectId = (await project()).id, folder = async (name: string, parentId: string | null) => (await execute('folder.create', { projectId, name, parentId })).result.id
  const top = await folder('workspace', null), api = await folder('api', top), deep = await folder('deep', api)
  await execute('doc.create', { projectId, folderId: top, title: 'plan', body: '# Plan\n\nÜber\n' })
  await execute('doc.create', { projectId, folderId: api, title: 'spec', body: 'spec' })
  await execute('doc.attach', { projectId, folderId: deep, name: 'scan.pdf', mime: 'application/pdf', data: b64(PDF) })
  await execute('doc.attach', { projectId, folderId: deep, name: 'seed.json', mime: 'application/json', data: b64(Buffer.from('{"a":1}')) })
  return { projectId, top, api, deep }
}
async function linked() {
  const made = await docs()
  expect((await answered('file_link', { id: made.top, path: at('') }, 'once')).answer.status).toBe('done')
  return made
}
const pulled = async () => { const made = await linked(); await call('file_changes', { id: made.top, apply: 'all' }); return made }

describe('pulling a folder', () => {
  it('asks with the whole path, then writes nested folders, texts and binary files byte for byte', async () => {
    const { top } = await docs(), { shown, answer } = await answered('file_link', { id: top, path: at('') }, 'once')
    const real = path.join(pc.home, 'workspace')
    expect([shown.always, shown.repo, shown.items[0].title]).toEqual([true, 'this computer', `Sync “workspace” with ${real}`])
    expect(shown.items[0].details.find(d => d.label === 'On this computer')!.text).toBe(real)
    expect([answer.status, readdirSync(at(''))]).toEqual(['done', []])
    const all = ['api/deep/scan.pdf', 'api/deep/seed.json', 'api/spec.md', 'plan.md']
    const listed = await call('file_changes', { id: top })
    expect([paths(listed.left), listed.left!.every(r => r.side === 'out' && !r.needs), readdirSync(at(''))]).toEqual([all, true, []])
    const did = await call('file_changes', { id: top, apply: 'all' })
    expect([paths(did.applied), did.left, did.failed]).toEqual([all, [], undefined])
    expect([text('plan.md'), text('api/spec.md'), text('api/deep/seed.json')]).toEqual(['# Plan\n\nÜber\n', 'spec', '{"a":1}'])
    expect(readFileSync(at('api/deep/scan.pdf')).equals(Buffer.from(PDF))).toBe(true)
    expect((await call('file_changes', { id: top })).left).toEqual([])
    // Activity is backed up, and says nothing of where things are on this computer.
    expect(JSON.stringify(await db.activity.toArray())).not.toContain(pc.home)
  })

  it('a refused link reaches nothing, and the same place isn’t asked for twice once it is linked', async () => {
    const { top } = await docs(), { answer } = await answered('file_link', { id: top, path: at('') }, 'deny')
    expect([answer.status, await sources.links(), readdirSync(at(''))]).toEqual(['denied', [], []])
    await expect(call('file_changes', { id: top, apply: 'all' })).rejects.toThrow(/doesn’t listen/)
    await answered('file_link', { id: top, path: at('') }, 'once')
    expect((await call('file_link', { id: top, path: path.join(pc.home, 'workspace') })).status).toBe('done')
    await call('file_changes', { id: top, apply: 'all' })
    await call('file_link', { id: top, path: null })
    expect([await sources.links(), existsSync(at('plan.md'))]).toEqual([[], true])
  })

  it('shows where a link on the disk leads, and refuses what can’t be linked', async () => {
    const { top, api } = await docs()
    mkdirSync(path.join(pc.home, 'elsewhere')); symlinkSync(path.join(pc.home, 'elsewhere'), path.join(pc.home, 'door'))
    const { shown } = await answered('file_link', { id: top, path: path.join(pc.home, 'door') }, 'once')
    expect(shown.items[0].title).toContain(path.join(pc.home, 'elsewhere'))
    for (const [input, why] of [
      [{ id: api, path: at('') }, /already listens/], [{ id: top, path: 'workspace' }, /whole path/], [{ id: top, path: at('nowhere') }, /nothing at/], [{ id: 'nope', path: at('') }, /no such/],
    ] as const) await expect(call('file_link', input)).rejects.toThrow(why)
    expect(await db.approvals.where('status').equals('waiting').count()).toBe(0)
  })
})

describe('applying changes', () => {
  it('takes an edit from each side, and leaves a conflict alone also when it is named', async () => {
    const { top } = await pulled()
    write('plan.md', 'mine'); write('api/new.md', 'new'); write('api/deep/seed.json', '{"a":2}')
    await execute('doc.update', { id: (await doc('plan')).id, body: 'theirs' })
    await execute('doc.update', { id: (await doc('spec')).id, body: 'spec 2' })
    const did = await call('file_changes', { id: top, apply: 'all' })
    expect(paths(did.applied)).toEqual(['api/deep/seed.json', 'api/new.md', 'api/spec.md'])
    expect(did.left).toEqual([expect.objectContaining({ path: 'plan.md', side: 'both', needs: 'person' })])
    expect([text('api/spec.md'), (await doc('new')).body, did.runId]).toEqual(['spec 2', 'new', expect.any(String)])
    const named = await call('file_changes', { id: top, apply: ['plan.md', 'nope.md'] })
    expect([named.applied, paths(named.failed), paths(named.left)]).toEqual([[], ['nope.md'], ['plan.md']])
    expect([text('plan.md'), (await doc('plan')).body]).toEqual(['mine', 'theirs'])
  })

  it('a deleted file puts its doc in Trash only when it is named, and a doc in Trash never deletes its file', async () => {
    const { top } = await pulled()
    rmSync(at('api/spec.md'))
    await execute('doc.delete', { id: (await doc('plan')).id })
    expect((await call('file_changes', { id: top, apply: 'all' })).left).toEqual([expect.objectContaining({ path: 'api/spec.md', needs: 'path' })])
    expect([(await doc('spec')).deletedAt, text('plan.md')]).toEqual([null, '# Plan\n\nÜber\n'])
    await call('file_changes', { id: top, apply: ['api/spec.md'] })
    expect([!!(await doc('spec')).deletedAt, existsSync(at('plan.md'))]).toEqual([true, true])
  })

  it('says which files failed and which are too big, and does the others', async () => {
    const { top, projectId } = await linked()
    write('api', 'a file where a folder has to go')
    write('big.bin', new Uint8Array(5 * 1024 * 1024 + 1))
    await execute('doc.attach', { projectId, folderId: top, name: 'film.mp4', mime: 'video/mp4', data: b64(new Uint8Array(5 * 1024 * 1024 + 3)) })
    const did = await call('file_changes', { id: top, apply: ['plan.md', 'api/spec.md'] })
    expect([paths(did.applied), paths(did.failed), did.over5MB!.sort()]).toEqual([['plan.md'], ['api/spec.md'], ['big.bin', 'film.mp4']])
    expect(did.failed![0].error).toMatch(/can’t be a folder: a file has that name/)
  })
})

describe('the file of a doc', () => {
  it('gives a text, and sends what isn’t one to saveTo', async () => {
    await docs()
    expect(await raw('doc_file', { id: (await doc('seed.json')).id })).toBe('{"a":1}')
    await expect(raw('doc_file', { id: (await doc('scan.pdf')).id })).rejects.toThrow(/isn’t text. Save it with saveTo/)
    await expect(raw('doc_file', { id: (await doc('plan')).id })).rejects.toThrow(/get reads it/)
  })

  it('is saved outside a linked folder only when the person allows that path, and replaces nothing unasked', async () => {
    await docs()
    const id = (await doc('scan.pdf')).id, to = path.join(pc.home, 'out/scan.pdf')
    expect((await answered('doc_file', { id, saveTo: to }, 'deny')).answer.status).toBe('denied')
    expect(existsSync(path.dirname(to))).toBe(false)
    const { shown, answer } = await answered('doc_file', { id, saveTo: to }, 'once')
    expect([shown.always, shown.items[0].title, answer.status]).toEqual([true, `Save “scan.pdf” to ${to}`, 'done'])
    expect(readFileSync(to).equals(Buffer.from(PDF))).toBe(true)
    writeFileSync(to, 'mine')
    await expect(call('doc_file', { id, saveTo: to })).rejects.toThrow(/already. overwrite: true/)
    const again = await answered('doc_file', { id, saveTo: to, overwrite: true }, 'once')
    expect([again.shown.items[0].title, readFileSync(to).length]).toEqual([`Replace ${to} with “scan.pdf”`, PDF.length])
  })

  it('isn’t written over what came there after the person was asked', async () => {
    await docs()
    const to = path.join(pc.home, 'scan.pdf'), going = call('doc_file', { id: (await doc('scan.pdf')).id, saveTo: to })
    let waits: { id: string } | undefined
    while (!waits) { await new Promise(r => setTimeout(r, 10)); waits = (await db.approvals.where('status').equals('waiting').toArray())[0] }
    writeFileSync(to, 'mine')
    await decideApproval(waits.id, 'once')
    expect([(await going).status, readFileSync(to, 'utf8')]).toEqual(['failed', 'mine'])
  })

  it('needs no new approval in a linked folder, except where nothing is listened to', async () => {
    await linked()
    const id = (await doc('seed.json')).id
    expect((await call('doc_file', { id, saveTo: at('copy/seed.json') })).status).toBe('done')
    expect(text('copy/seed.json')).toBe('{"a":1}')
    expect((await answered('doc_file', { id, saveTo: at('.git/hooks/x') }, 'deny')).answer.status).toBe('denied')
  })
})

it('says that the helper is too old, before the person is asked', async () => {
  const { top } = await pulled()
  const runtime = (globalThis as unknown as { chrome: { runtime: { sendMessage(m: { request: { op: string } }): Promise<unknown> } } }).chrome.runtime, real = runtime.sendMessage
  const old = new Set(['local.fileAt', 'local.fileSave', 'local.sourceAutoWrite'])
  const message = 'The helper on this computer is older than DevFlow. Restart the browser, or run its installer again.'
  runtime.sendMessage = async m => (old.has(m.request.op) ? { ok: true, failure: { message, code: 'failed' } } : real(m))
  await expect(call('doc_file', { id: (await doc('scan.pdf')).id, saveTo: path.join(pc.home, 'x.pdf') })).rejects.toThrow(/older than DevFlow. Reload/)
  await expect(call('file_sources', { id: top, autoWrite: true })).rejects.toThrow(/older than DevFlow. Reload/)
  expect(await db.approvals.where('status').equals('waiting').count()).toBe(0)
  // What it does know goes on.
  await execute('doc.update', { id: (await doc('plan')).id, body: 'next' })
  expect(paths((await call('file_changes', { id: top, apply: 'all' })).applied)).toEqual(['plan.md'])
})
