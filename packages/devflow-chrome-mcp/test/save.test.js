import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { handleLocal } from '../src/local/index.js'
import { shaOf } from '../src/local/sourceStore.js'

const top = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'devflow-save-'))), at = (...p) => path.join(top, ...p)
const where = to => handleLocal({ op: 'local.fileAt', path: to }), save = (to, text, expect) => handleLocal({ op: 'local.fileSave', path: to, data: Buffer.from(text).toString('base64'), expect })
const sha = text => shaOf(Buffer.from(text))
before(() => { process.env.DEVFLOW_HOME = at('home'); mkdirSync(at('real')); symlinkSync(at('real'), at('door')); symlinkSync(at('nowhere'), at('broken')) })
after(() => rmSync(top, { recursive: true, force: true }))

test('a path is told as where it really leads, with the version that is there', async () => {
  assert.deepEqual(await where(at('door/new/a.txt')), { path: at('real/new/a.txt'), sha: null })
  writeFileSync(at('real/b.txt'), 'b')
  assert.deepEqual(await where(at('door/b.txt')), { path: at('real/b.txt'), sha: sha('b') })
  for (const [bad, why] of [['a.txt', /whole path/], ['', /whole path/], [null, /whole path/], [at('real'), /is a folder/], [at('broken'), /leads nowhere/], [at('real/b.txt/c'), /isn’t a folder/]]) await assert.rejects(where(bad), why)
})

test('a file is saved with its folders, and only over the version that was seen', async () => {
  await save(at('real/new/a.txt'), 'one', null)
  assert.equal(readFileSync(at('real/new/a.txt'), 'utf8'), 'one')
  await assert.rejects(save(at('real/new/a.txt'), 'two', null), /changed on this computer/)
  await assert.rejects(save(at('real/new/a.txt'), 'two', sha('other')), /changed on this computer/)
  chmodSync(at('real/new/a.txt'), 0o600)
  await save(at('real/new/a.txt'), 'two', sha('one'))
  assert.equal(readFileSync(at('real/new/a.txt'), 'utf8'), 'two')
  if (process.platform !== 'win32') assert.equal(statSync(at('real/new/a.txt')).mode & 0o777, 0o600)
  assert.deepEqual(readdirSync(at('real/new')), ['a.txt'])
  await assert.rejects(save(at('door/c.txt'), 'c', null), /leads somewhere else/)
  assert.equal(existsSync(at('real/c.txt')), false)
})
