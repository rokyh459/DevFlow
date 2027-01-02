import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { handleLocal } from '../src/local/index.js'

const top = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'devflow-envwrite-')))
before(() => { process.env.DEVFLOW_HOME = path.join(top, 'home') })
after(() => rmSync(top, { recursive: true, force: true }))
let n = 0
async function project({ ignore = '.env*\n', git = true } = {}) {
  const at = path.join(top, `p${++n}`)
  mkdirSync(at)
  if (git) execFileSync('git', ['init', '-q'], { cwd: at })
  if (ignore) writeFileSync(path.join(at, '.gitignore'), ignore)
  await handleLocal({ op: 'local.link', path: at })
  return { at, write: (set, more = {}) => handleLocal({ op: 'local.envWrite', folder: at, dir: '', file: '.env', set, ...more }), text: (f = '.env') => readFileSync(path.join(at, f), 'utf8') }
}

test('changes only the keys it is given, and tells names, never a value', async () => {
  const p = await project()
  writeFileSync(path.join(p.at, '.env'), '# mine\nOLD=hush-1\nexport TOKEN="hush\n2"\n\nPORT=3000 # here\nSAME=x\n')
  const set = { TOKEN: "'new one'", ADDED: 'hush-3', SAME: 'x' }, said = { added: ['ADDED'], changed: ['TOKEN'], same: ['SAME'], kept: 2 }
  assert.deepEqual(await p.write(set, { look: true }), said)
  assert.match(p.text(), /hush\n2/)
  const answer = await p.write(set)
  assert.deepEqual(answer, said)
  assert.doesNotMatch(JSON.stringify(answer), /hush/)
  assert.equal(p.text(), "# mine\nOLD=hush-1\nexport TOKEN='new one'\n\nPORT=3000 # here\nSAME=x\nADDED=hush-3\n")
  assert.deepEqual(readdirSync(p.at).sort(), ['.env', '.git', '.gitignore'])
  if (process.platform !== 'win32') assert.equal(statSync(path.join(p.at, '.env')).mode & 0o777, 0o600)
})

test('is refused where git could commit it', async () => {
  const open = await project({ ignore: 'node_modules\n' })
  await assert.rejects(open.write({ A: '1' }), /gitignore/)
  assert.equal(existsSync(path.join(open.at, '.env')), false)
  const added = await project()
  writeFileSync(path.join(added.at, '.env'), 'A=0\n'); execFileSync('git', ['add', '-f', '.env'], { cwd: added.at })
  await assert.rejects(added.write({ A: '1' }), /Git has/)
  const other = await project()
  writeFileSync(path.join(other.at, '.Env'), 'A=0\n'); execFileSync('git', ['add', '-f', '.Env'], { cwd: other.at })
  await assert.rejects(other.write({ A: '1' }), /Git has/)
  assert.equal(added.text(), 'A=0\n')
  const broken = await project({ git: false })
  mkdirSync(path.join(broken.at, '.git'))
  await assert.rejects(broken.write({ A: '1' }), /Git can’t be asked/)
  const plain = await project({ git: false, ignore: '' })
  assert.deepEqual((await plain.write({ A: '1' })).added, ['A'])
})

test('never leaves the project or follows a link', async () => {
  const p = await project(), out = path.join(top, 'outside')
  mkdirSync(out, { recursive: true }); writeFileSync(path.join(out, 'target'), 'safe')
  symlinkSync(out, path.join(p.at, 'away')); mkdirSync(path.join(p.at, 'in'))
  symlinkSync(path.join(out, 'target'), path.join(p.at, 'in', '.env')); linkSync(path.join(out, 'target'), path.join(p.at, '.env.hard'))
  for (const more of [{ dir: '..' }, { dir: '../outside' }, { dir: out }, { dir: 'away' }, { dir: 'nowhere' }, { dir: 'in' },
    { file: '.env.hard' }, { file: '../.env' }, { file: '.env/x' }, { file: 'config' }, { file: '.env.example' }]) {
    await assert.rejects(p.write({ A: '1' }, more), Error, JSON.stringify(more))
  }
  assert.equal(readFileSync(path.join(out, 'target'), 'utf8'), 'safe')
  assert.deepEqual(readdirSync(out), ['target'])
  await assert.rejects(handleLocal({ op: 'local.envWrite', folder: out, dir: '', file: '.env', set: { A: '1' } }), /linked/)
})

test('a value can’t bring more lines with it, and a broken file is left alone', async () => {
  const p = await project()
  for (const set of [{ A: '1\nB=2' }, { A: '"open' }, { A: "'x'\nEVIL=1" }, { 'A B': '1' }, { 'A=1\nB': '2' }, { A: 1 }, {}, null]) await assert.rejects(p.write(set), Error, JSON.stringify(set))
  assert.equal(existsSync(path.join(p.at, '.env')), false)
  writeFileSync(path.join(p.at, '.env'), 'A="never\nB=1\n')
  await assert.rejects(p.write({ B: '2' }), /never closed/)
  assert.equal(p.text(), 'A="never\nB=1\n')
})
