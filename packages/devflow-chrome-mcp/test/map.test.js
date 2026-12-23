import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { handleLocal } from '../src/local/index.js'

const top = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'devflow-map-')))
const ask = (op, more) => handleLocal({ op: `local.${op}`, ...more })
const until = async (what, ms = 30_000) => { for (const end = Date.now() + ms; ;) { const r = await what(); if (r) return r; if (Date.now() > end) throw new Error('waited too long'); await new Promise(r => setTimeout(r, 100)) } }
const write = (at, files) => { for (const [name, text] of Object.entries(files)) { mkdirSync(path.dirname(path.join(at, name)), { recursive: true }); writeFileSync(path.join(at, name), text) } }
const project = (name, files) => { const at = path.join(top, name); mkdirSync(at, { recursive: true }); write(at, files); return at }
const git = (at, ...args) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args], { cwd: at, encoding: 'utf8' })
const scanned = at => until(async () => { const r = await ask('map', { folder: at }); return !r.scanning && r })
const ties = map => map.edges.map(e => `${e.from}>${e.to}`)
const SHOP = { 'package.json': '{"name":"shop"}', 'src/a.ts': "import { b } from './b'\nexport const secret = 'do-not-tell' + b", 'src/b.ts': 'export const b = 1' }
before(() => { process.env.DEVFLOW_HOME = path.join(top, 'home') })
after(() => rmSync(top, { recursive: true, force: true }))

test('a folder is mapped, kept without its source, and said to be old once a file changed', async () => {
  const at = project('shop', SHOP)
  await ask('link', { path: at })
  assert.deepEqual((({ scanning, stale, map }) => ({ scanning, stale, map }))(await ask('map', { folder: at })), { scanning: false, stale: true, map: null })
  // Asked for twice: one scan.
  const [one, two] = [await ask('mapScan', { folder: at }), await ask('mapScan', { folder: at })]
  assert.ok(one.scanning); if (two.scanning) assert.equal(two.startedAt, one.startedAt)
  const r = await scanned(at)
  assert.equal(r.error, null); assert.equal(r.stale, false); assert.deepEqual(ties(r.map), ['src/a.ts>src/b.ts'])
  assert.ok(!JSON.stringify(r.map).includes('do-not-tell'))
  assert.equal((await ask('map', { folder: at, have: r.stamp })).map, null)
  write(at, { 'src/c.ts': "import './a'" })
  const old = await ask('map', { folder: at })
  assert.equal(old.stale, true); assert.equal(old.map.files.length, 2)
})

test('only a linked folder is read, and unlinking forgets its map', async () => {
  const at = project('strange', SHOP)
  for (const op of ['map', 'mapScan', 'mapAt']) await assert.rejects(ask(op, { folder: at, ref: 'HEAD' }), /isn’t linked/)
  await ask('link', { path: at }); await ask('mapScan', { folder: at }); await scanned(at)
  const maps = readdirSync(path.join(top, 'home/maps')).length
  await ask('unlink', { folder: at })
  assert.equal(readdirSync(path.join(top, 'home/maps')).length, maps - 1)
})

test('another commit is read from git alone: the folder, its branch and its changes stay', async () => {
  const at = project('repo/web', SHOP), root = path.join(top, 'repo')
  write(root, { 'other/x.ts': 'export const x = 1' })
  if (process.platform !== 'win32') symlinkSync('/etc/hostname', path.join(at, 'src/link.ts'))
  git(root, 'init', '-q', '-b', 'main'); git(root, 'add', '.'); git(root, 'commit', '-qm', 'one')
  git(root, 'switch', '-qc', 'more'); write(at, { 'src/b.ts': "import './a'\nexport const b = 2", 'src/new.ts': "import './b'" })
  const seen = () => [git(root, 'status', '--porcelain'), git(root, 'branch', '-a'), git(root, 'worktree', 'list'), git(root, 'stash', 'list'), readFileSync(path.join(root, '.git/HEAD'), 'utf8'), readFileSync(path.join(root, '.git/index')).toString('base64')]
  const before = seen()
  await ask('link', { path: at })
  const r = await until(async () => { const r = await ask('mapAt', { folder: at, ref: 'main' }); return !r.scanning && r })
  assert.equal(r.error, null)
  assert.deepEqual(r.map.files.map(f => f.path), ['src/a.ts', 'src/b.ts']); assert.deepEqual(ties(r.map), ['src/a.ts>src/b.ts'])
  assert.equal(r.commit, git(root, 'rev-parse', 'main').trim())
  assert.deepEqual(seen(), before)
  const kept = path.join(top, 'home/maps')
  assert.ok(!readdirSync(kept).some(d => existsSync(path.join(kept, d, r.commit, 'files'))))
  for (const ref of ['nobody', '--output=/tmp/x', '', null]) await assert.rejects(ask('mapAt', { folder: at, ref }), /no branch or commit|Choose a branch/)
})

test('a file outside the folder is never opened', async () => {
  const at = project('opens', SHOP)
  await ask('link', { path: at })
  const { editors } = await ask('apps')
  if (!editors.length) return
  for (const file of ['../shop/src/a.ts', 'src/gone.ts', '/etc/passwd', 5]) await assert.rejects(ask('open', { folder: at, kind: 'editor', file }), /isn’t in the folder/)
})
