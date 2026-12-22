import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { handleDb } from '../src/db/index.js'

test('the key for saved passwords is made once, for this user only, and never replaced', async () => {
  const home = mkdtempSync(path.join(tmpdir(), 'devflow-key-')), was = process.env.DEVFLOW_HOME
  process.env.DEVFLOW_HOME = path.join(home, 'new')
  try {
    const { key } = await handleDb({ op: 'secretKey' })
    assert.equal(Buffer.from(key, 'base64').length, 32)
    assert.deepEqual(await handleDb({ op: 'secretKey' }), { key })
    assert.deepEqual(readdirSync(process.env.DEVFLOW_HOME), ['databases.key'])
    const file = path.join(process.env.DEVFLOW_HOME, 'databases.key')
    if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600)
    writeFileSync(file, 'half')
    await assert.rejects(handleDb({ op: 'secretKey' }), /damaged/)
  } finally { if (was === undefined) delete process.env.DEVFLOW_HOME; else process.env.DEVFLOW_HOME = was; rmSync(home, { recursive: true, force: true }) }
})
