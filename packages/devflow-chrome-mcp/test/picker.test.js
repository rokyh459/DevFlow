import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pickSqliteFile } from '../src/db/picker.js'

test('file picker preserves Unicode paths and returns null on cancellation', async () => {
  const path = 'C:\\data\\প্রজেক্ট demo.sqlite'
  for (const platform of ['win32', 'darwin', 'linux']) {
    assert.deepEqual(await pickSqliteFile(async () => ({ stdout: path + '\r\n' }), platform), { path })
    assert.deepEqual(await pickSqliteFile(async () => ({ stdout: '' }), platform), { path: null })
  }
  assert.deepEqual(await pickSqliteFile(async () => { throw { code: 1 } }, 'linux'), { path: null })
  await assert.rejects(pickSqliteFile(async () => { throw { killed: true } }, 'win32'), /timed out/)
})
