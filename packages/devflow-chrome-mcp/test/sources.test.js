import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { handleLocal } from '../src/local/index.js'
import { shaOf } from '../src/local/sourceStore.js'

const top = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'devflow-sources-')))
const ask = (op, link, more) => handleLocal({ op: `local.source${op}`, link, ...more })
let n = 0
const newId = () => `${++n}`.padStart(26, '0')
const make = (name, files = {}) => {
  const at = path.join(top, name)
  mkdirSync(at, { recursive: true })
  for (const [file, text] of Object.entries(files)) { mkdirSync(path.dirname(path.join(at, file)), { recursive: true }); writeFileSync(path.join(at, file), text) }
  return at
}
const sha = text => shaOf(Buffer.from(text)), b64 = text => Buffer.from(text).toString('base64')
const files = async id => Object.fromEntries((await ask('State', id)).files.map(f => [f.path, f]))

before(() => { process.env.DEVFLOW_HOME = path.join(top, 'home') })
after(() => rmSync(top, { recursive: true, force: true }))

test('a file is linked, seen to change, and remembered as agreed on or declined', async () => {
  const at = make('one', { 'plan.md': 'first' }), id = newId(), file = path.join(at, 'plan.md')
  assert.deepEqual(await ask('Link', id, { path: file }), { path: file, kind: 'file', off: [] })
  assert.deepEqual((await handleLocal({ op: 'local.sourceLinks' })).links, [{ link: id, path: file, kind: 'file', off: [] }])
  assert.equal((await files(id))[''].sha, sha('first'))
  await ask('Settle', id, { files: [{ path: '', base: { disk: sha('first'), app: 'app1' } }] })
  writeFileSync(file, 'second!')
  assert.deepEqual({ ...(await files(id))[''], at: 0 }, { path: '', size: 7, at: 0, sha: sha('second!'), base: { disk: sha('first'), app: 'app1' }, declined: null, was: null })
  assert.deepEqual(await ask('Read', id, { file: '', which: 'base' }), { data: b64('first'), sha: sha('first') })
  assert.equal((await ask('Read', id, { file: '', which: 'disk' })).data, b64('second!'))
  await ask('Settle', id, { files: [{ path: '', declined: { disk: sha('second!'), app: null } }] })
  assert.equal((await files(id))[''].declined.disk, sha('second!'))
  assert.equal((await files(id))[''].base.disk, sha('first'))
  await ask('Settle', id, { files: [{ path: '', base: { disk: sha('second!'), app: 'app2' } }] })
  assert.equal((await files(id))[''].declined, null)
  assert.deepEqual(readdirSync(path.join(top, 'home/sources', id, 'bases')), [sha('second!')])
  await ask('Unlink', id)
  await assert.rejects(ask('State', id), /isn’t listened to/)
  assert.equal(readFileSync(file, 'utf8'), 'second!')
})

test('how often to look is remembered, also at another place, until it stops listening', async () => {
  const at = make('often', { 'a.md': 'a', 'b.md': 'b' }), id = newId(), every = async () => (await handleLocal({ op: 'local.sourceLinks' })).links.find(l => l.link === id)?.every
  await ask('Link', id, { path: path.join(at, 'a.md') })
  assert.equal(await every(), undefined)
  await ask('Every', id, { every: 300 })
  assert.equal((await ask('State', id)).every, 300)
  await ask('Link', id, { path: path.join(at, 'b.md') })
  assert.equal(await every(), 300)
  await ask('Every', id, { every: null })
  assert.equal(await every(), undefined)
  await ask('Every', id, { every: 300 })
  for (const bad of [-1, 1.5, '60', 1e9, undefined]) await assert.rejects(ask('Every', id, { every: bad }), /how often/)
  await ask('Unlink', id)
  await ask('Link', id, { path: path.join(at, 'a.md') })
  assert.equal(await every(), undefined)
  await ask('Unlink', id)
})

test('whether changes are applied by themselves is kept, also at another place, and forgotten with null', async () => {
  const at = make('auto', { 'a.md': 'a', 'b.md': 'b' }), id = newId(), auto = async () => (await ask('State', id)).auto
  await ask('Link', id, { path: path.join(at, 'a.md') })
  assert.equal(await auto(), undefined)
  await ask('Auto', id, { auto: true })
  await ask('Link', id, { path: path.join(at, 'b.md') })
  assert.equal(await auto(), true)
  await ask('Auto', id, { auto: false })
  assert.equal(await auto(), false)
  for (const bad of ['yes', 1, undefined]) await assert.rejects(ask('Auto', id, { auto: bad }), /applied by themselves/)
  await ask('Auto', id, { auto: null })
  assert.equal(await auto(), undefined)
  await ask('Unlink', id)
})

test('whether files are updated by themselves is kept apart from that, and forgotten with null', async () => {
  const at = make('auto-write', { 'a.md': 'a' }), id = newId(), state = async () => { const { auto, autoWrite } = await ask('State', id); return [auto, autoWrite] }
  await ask('Link', id, { path: at })
  await ask('Auto', id, { auto: true })
  assert.deepEqual(await state(), [true, undefined])
  await ask('AutoWrite', id, { autoWrite: true })
  await ask('Link', id, { path: at })
  assert.deepEqual(await state(), [true, true])
  for (const bad of ['yes', 1, undefined]) await assert.rejects(ask('AutoWrite', id, { autoWrite: bad }), /updated by themselves/)
  await ask('AutoWrite', id, { autoWrite: null })
  assert.deepEqual(await state(), [true, undefined])
  await ask('Unlink', id)
})

test('what a deleted file does is kept, and forgotten with null', async () => {
  const at = make('gone', { 'a.md': 'a' }), id = newId(), gone = async () => (await ask('State', id)).gone
  await ask('Link', id, { path: at })
  assert.equal(await gone(), undefined)
  await ask('Gone', id, { gone: 'trash' })
  await ask('Link', id, { path: at })
  assert.equal(await gone(), 'trash')
  for (const bad of ['delete', true, undefined]) await assert.rejects(ask('Gone', id, { gone: bad }), /file is deleted/)
  await ask('Gone', id, { gone: null })
  assert.equal(await gone(), undefined)
  await ask('Unlink', id)
})

test('a folder lists every file below it, and leaves out what isn’t its own', async () => {
  const at = make('many', { 'a.md': 'a', 'deep/er/b.txt': 'b', '.git/config': 'x', 'node_modules/x/i.js': 'x', '.env': 'x' }), id = newId()
  make('elsewhere', { 'secret.txt': 's' })
  symlinkSync(path.join(top, 'elsewhere/secret.txt'), path.join(at, 'out.txt'))
  symlinkSync(at, path.join(at, 'round'))
  symlinkSync(path.join(at, 'a.md'), path.join(at, 'same.md'))
  symlinkSync(path.join(at, 'nowhere'), path.join(at, 'broken'))
  await ask('Link', id, { path: at })
  assert.deepEqual(Object.keys(await files(id)).sort(), ['a.md', 'deep/er/b.txt', 'same.md'])
  await ask('Settle', id, { files: [{ path: 'a.md', base: { disk: sha('a'), app: 'x' } }] })
  rmSync(path.join(at, 'a.md'))
  assert.deepEqual((await files(id))['a.md'], { path: 'a.md', sha: null, base: { disk: sha('a'), app: 'x' }, declined: null, was: null })
  await ask('Skip', id, { file: 'a.md', off: true })
  assert.equal((await files(id))['a.md'], undefined)
  await ask('Skip', id, { file: 'a.md', off: false })
  assert.ok((await files(id))['a.md'])
})

test('a stamp stays the same until a file, what is left alone or what was agreed on changes', async () => {
  const at = make('stamps', { 'a.md': 'a', 'deep/b.md': 'b' }), id = newId(), stamp = async () => (await handleLocal({ op: 'local.sourceStamps', links: [id] })).stamps[id]
  await ask('Link', id, { path: at })
  const all = [await stamp()], next = async () => { const s = await stamp(); assert.equal(await stamp(), s); assert.ok(!all.includes(s)); all.push(s) }
  assert.equal((await ask('State', id)).stamp, all[0])
  writeFileSync(path.join(at, 'deep/b.md'), 'B'); await next()
  writeFileSync(path.join(at, 'deep/c.md'), 'c'); await next()
  rmSync(path.join(at, 'a.md')); await next()
  await ask('Skip', id, { file: 'deep/c.md', off: true }); await next()
  writeFileSync(path.join(at, 'deep/c.md'), 'not listened to')
  assert.equal(await stamp(), all.at(-1))
  await ask('Settle', id, { files: [{ path: 'deep/b.md', base: { disk: sha('B'), app: 'x' } }] }); await next()
  rmSync(at, { recursive: true })
  assert.equal(await stamp(), null)
  await ask('Unlink', id)
  assert.equal(await stamp(), null)
})

test('a folder that is gone or can’t be read is an error, never a folder of deleted files', async () => {
  const at = make('moved', { 'a.md': 'a', 'shut/b.md': 'b' }), id = newId()
  await ask('Link', id, { path: at })
  if (process.platform !== 'win32' && process.getuid() !== 0) {
    chmodSync(path.join(at, 'shut'), 0)
    await assert.rejects(ask('State', id), /can’t be read/)
    chmodSync(path.join(at, 'shut'), 0o755)
  }
  renameSync(at, `${at}-2`)
  await assert.rejects(ask('State', id), /isn’t there any more/)
  await assert.rejects(ask('Write', id, { file: 'a.md', data: b64('x'), expect: null }), /isn’t there any more/)
  assert.equal(existsSync(at), false)
})

test('writes only what it was shown, whole, and keeps the file’s rights', async () => {
  const at = make('write', { 'run.sh': 'one' }), id = newId(), file = path.join(at, 'run.sh')
  chmodSync(file, 0o755)
  await ask('Link', id, { path: at })
  assert.deepEqual(await ask('Write', id, { file: 'run.sh', data: b64('two'), expect: sha('one') }), { sha: sha('two') })
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o755)
  writeFileSync(file, 'mine')
  await assert.rejects(ask('Write', id, { file: 'run.sh', data: b64('three'), expect: sha('two') }), /changed on this computer just now/)
  await assert.rejects(ask('Write', id, { file: 'run.sh', data: b64('three'), expect: null }), /changed on this computer/)
  await assert.rejects(ask('Settle', id, { files: [{ path: 'run.sh', base: { disk: sha('two'), app: 'x' } }] }), /changed on this computer/)
  assert.equal(readFileSync(file, 'utf8'), 'mine')
  await ask('Write', id, { file: 'new/deep/c.md', data: b64('c'), expect: null })
  assert.equal(readFileSync(path.join(at, 'new/deep/c.md'), 'utf8'), 'c')
  assert.deepEqual(readdirSync(at).sort(), ['new', 'run.sh'])
})

test('nothing outside the link is read or written', async () => {
  const at = make('in', { 'a.md': 'a' }), id = newId(), out = make('out', { 'o.md': 'o' })
  symlinkSync(out, path.join(at, 'door'))
  symlinkSync(path.join(at, 'nowhere'), path.join(at, 'broken'))
  await ask('Link', id, { path: at })
  for (const file of ['../out/o.md', '/etc/passwd', 'x/../../out/o.md', 'door/o.md', 'door/new.md', '.git/hooks/pre-commit', 'node_modules/x.js', '..', '', 'a\\b', null]) {
    await assert.rejects(ask('Read', id, { file, which: 'disk' }), /linked folder/, String(file))
    await assert.rejects(ask('Write', id, { file, data: b64('x'), expect: null }), /linked folder/, String(file))
  }
  assert.deepEqual(readdirSync(out), ['o.md'])
  await assert.rejects(ask('Write', id, { file: 'broken', data: b64('x'), expect: null }), /leads nowhere/)
  const one = newId()
  await ask('Link', one, { path: path.join(at, 'a.md') })
  await assert.rejects(ask('Read', one, { file: '../out/o.md', which: 'disk' }), /isn’t the file/)
  for (const link of ['../x', '', null, `${'0'.repeat(25)}/`]) await assert.rejects(ask('State', link), /isn’t a doc or folder/)
  await assert.rejects(ask('State', newId()), /isn’t listened to/)
})

test('the home folder, too many files and big ones are refused', async () => {
  await assert.rejects(ask('Link', newId(), { path: os.homedir() }), /whole home folder/)
  await assert.rejects(ask('Link', newId(), { path: path.join(top, 'nowhere') }), /There is nothing at/)
  const big = make('big', { 'a.bin': Buffer.alloc(5 * 1024 * 1024 + 1) }), id = newId()
  await assert.rejects(ask('Link', newId(), { path: path.join(big, 'a.bin') }), /up to 5 MB/)
  await ask('Link', id, { path: big })
  assert.equal((await files(id))['a.bin'].big, true)
  const lots = make('lots', Object.fromEntries(Array.from({ length: 501 }, (_, i) => [`${i}.txt`, ''])))
  await assert.rejects(ask('Link', newId(), { path: lots }), /more than 500 files/)
})

test('another place starts over, the same one goes on', async () => {
  const at = make('again', { 'a.md': 'a', 'b.md': 'b' }), id = newId()
  await ask('Link', id, { path: path.join(at, 'a.md') })
  await ask('Settle', id, { files: [{ path: '', base: { disk: sha('a'), app: 'x' } }] })
  await ask('Link', id, { path: path.join(at, 'a.md') })
  assert.ok((await files(id))[''].base)
  await ask('Link', id, { path: path.join(at, 'b.md') })
  assert.equal((await files(id))[''].base, null)
})

test('the picker lists files only when asked', async () => {
  const at = make('pick', { 'a.md': 'a', 'sub/b.md': 'b', '.hidden': '' })
  assert.equal((await handleLocal({ op: 'local.browse', path: at })).files, undefined)
  const seen = await handleLocal({ op: 'local.browse', path: at, files: true })
  assert.deepEqual([seen.folders.map(f => f.name), seen.files.map(f => f.name)], [['sub'], ['a.md']])
})
