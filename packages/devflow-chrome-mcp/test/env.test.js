import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { keysOf } from '../src/local/env.js'
import { handleLocal } from '../src/local/index.js'

const top = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'devflow-env-')))
before(() => { process.env.DEVFLOW_HOME = path.join(top, 'home') })
after(() => rmSync(top, { recursive: true, force: true }))
const names = text => [...keysOf(text)]

test('names are read as dotenv reads them', () => {
  assert.deepEqual(names('\uFEFFA=1\r\n# B=2\nexport C = "x" # note\n\nD=\nE=\'it\'\nno name here\n1F=2\nA=again'), ['A', 'C', 'D', 'E'])
  assert.deepEqual(names('A="say \\"hi\\""\nB=1'), ['A', 'B'])
  assert.deepEqual(names('A=it\'s\nB=1'), ['A', 'B'])
})

test('what is inside a value is never taken for a name', () => {
  const pem = '-----BEGIN PRIVATE KEY-----\nMIIEvQ=\nabcDEF==\n-----END PRIVATE KEY-----'
  assert.deepEqual(names(`KEY="${pem}"\nB=1`), ['KEY', 'B'])
  assert.deepEqual(names(`KEY='${pem}'\nB=1`), ['KEY', 'B'])
  assert.deepEqual(names(`KEY=\`${pem}\`\nB=1`), ['KEY', 'B'])
  assert.deepEqual(names(`KEY=${pem}\nB=1`), ['KEY', 'B'])
  assert.deepEqual(names(`KEY=\n${pem}\nB=1`), ['KEY', 'B'])
  assert.deepEqual(names('KEY="never closed\nSECRET_PART=abc'), ['KEY'])
})

test('missing keys are named in every package, and no value leaves', async () => {
  const at = path.join(top, 'shop'), write = (file, text) => { mkdirSync(path.dirname(path.join(at, file)), { recursive: true }); writeFileSync(path.join(at, file), text) }
  write('.env.example', 'URL=\nTOKEN=\nPORT=3000\n'); write('.env', 'URL=https://hush.test\nEXTRA=hush\n'); write('.env.local', 'PORT=hush\n')
  write('apps/api/.env.sample', 'DB=\n'); write('apps/web/.env', 'ONLY=hush\n'); write('node_modules/x/.env', 'NO=hush\n'); write('big/.env', `A=${'hush'.repeat(100_000)}`)
  await assert.rejects(handleLocal({ op: 'local.env', folder: at }), /link/i)
  await handleLocal({ op: 'local.link', path: at })
  const answer = await handleLocal({ op: 'local.env', folder: at }), of = dir => answer.places.find(p => p.dir === dir)
  assert.deepEqual(of(''), { dir: '', example: '.env.example', files: ['.env', '.env.local'], count: 3, missing: ['TOKEN'], extra: ['EXTRA'] })
  assert.deepEqual(of('apps/api'), { dir: 'apps/api', example: '.env.sample', files: [], count: 0, missing: ['DB'], extra: [] })
  assert.deepEqual(of('apps/web'), { dir: 'apps/web', example: null, files: ['.env'], count: 1, missing: [], extra: [] })
  assert.match(of('big').error, /too large/)
  assert.equal(answer.places.length, 4)
  assert.doesNotMatch(JSON.stringify(answer), /hush/)
})
