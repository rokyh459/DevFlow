import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { handleDb, closeAll } from '../src/db/index.js'

test('SQLite opens existing files, reads schema and changes only selected rows', async t => {
  if (!await import('node:sqlite').catch(() => null)) return t.skip('SQLite requires recent Node')
  const dir = mkdtempSync(join(tmpdir(), 'devflow-sqlite-'))
  const server = { engine: 'sqlite', host: join(dir, 'test.db'), port: 0 }
  const call = (op, extra) => handleDb({ server, database: 'main', table: 'names', op, ...extra })
  try {
    await assert.rejects(call('test'))
    writeFileSync(server.host, '')
    assert.equal((await call('databases')).databases[0].name, 'main')
    const query = sql => call('query', { sql })
    assert.ok((await query('SELECT 1; SELECT 2')).error)
    assert.equal((await query('CREATE TABLE names(id INTEGER PRIMARY KEY, name TEXT)')).error, undefined)
    assert.equal((await call('tables')).tables[0].name, 'names')
    assert.ok((await call('structure')).columns[0].auto)
    await call('insert', { values: { name: "O'Neil" } })
    await call('insert', { values: { name: null } })
    assert.deepEqual((await call('rows')).rows, [['1', "O'Neil"], ['2', null]])
    await call('update', { key: { id: '1' }, values: { name: 'Ada' } })
    await call('delete', { keys: [{ id: '2' }] })
    assert.deepEqual((await call('rows')).rows, [['1', 'Ada']])
    await call('emptyTable')
    assert.equal((await call('rows')).total, 0)
    await assert.rejects(call('dropDatabase'))
  } finally {
    closeAll()
    await new Promise(resolve => setImmediate(resolve))
    rmSync(dir, { recursive: true })
  }
})
