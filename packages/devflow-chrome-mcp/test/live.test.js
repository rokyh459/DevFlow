import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { closeAll, handleDb } from '../src/db/index.js'
import { answers } from '../src/db/discover.js'

/**
 * Against real servers: DB_LIVE=1, with throwaway containers on the ports below (the names are in each `container`).
 * Everything is made in databases, buckets and keys of the test's own, and removed after.
 */
const live = { skip: !process.env.DB_LIVE }
const at = (engine, port, user, password, database = '', more = {}) => ({ engine, host: '127.0.0.1', port, user, password, database, ...more })
const PG = at('postgres', 15432, 'postgres', 'pgpass', 'shop', { container: 'devflow-test-pg' })
const MARIA = at('mariadb', 13306, 'root', 'mariapass', 'shop', { container: 'devflow-test-maria' })
const REDIS = at('redis', 16379, '', 'redispass')
const MONGO = at('mongodb', 17017, 'root', 'mongopass')
const S3 = at('s3', 19000, 'testadmin', 'testsecret123', 'us-east-1')
const ask = (server, op, more = {}) => handleDb({ op, server, ...more })
after(closeAll)

for (const server of [PG, MARIA, null]) {
  test(`tables, changes, filters, import and backup: ${server?.engine ?? 'sqlite'}`, live, async () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'devflow-db-'))
    let s = server
    if (!s) { const file = path.join(folder, 'a.sqlite'); new DatabaseSync(file).close(); s = at('sqlite', 0, '', '', ''); s.host = file }
    const database = server ? 'devflow_live' : 'main', schema = s.engine === 'postgres' ? 'public' : null
    if (server) { await ask(s, 'dropDatabase', { name: database }).catch(() => {}); await ask(s, 'createDatabase', { name: database }) }
    const change = c => ask(s, 'change', { database, change: { schema, ...c } })
    const int = s.engine === 'sqlite' ? 'INTEGER' : 'int'
    await change({ action: 'createTable', table: 'customers', columns: [{ name: 'id', type: int, primary: true, auto: true }, { name: 'name', type: 'varchar(80)' }, { name: 'city', type: 'varchar(40)', nullable: true, default: "'Dhaka'" }] })
    await change({ action: 'createTable', table: 'orders', columns: [{ name: 'id', type: int, primary: true, auto: true }, { name: 'customer_id', type: int, nullable: true }, { name: 'total', type: 'decimal(10,2)', default: '0' }], foreignKeys: [{ name: 'orders_customer', columns: ['customer_id'], schema, table: 'customers', targets: ['id'], onDelete: 'CASCADE' }] })
    await ask(s, 'insertMany', { database, schema, table: 'customers', columns: ['name', 'city'], rows: Array.from({ length: 450 }, (_, i) => [`Person ${i}'s`, i % 2 ? 'Sylhet' : null]) })
    await assert.rejects(ask(s, 'insertMany', { database, schema, table: 'customers', columns: ['name'], rows: [['fine'], [null]] }), /Nothing was imported/)
    const rows = await ask(s, 'rows', { database, schema, table: 'customers', limit: 10, filters: [{ column: 'city', op: 'has', value: 'YLH' }, { column: 'id', op: 'gt', value: '100' }] })
    assert.equal(rows.rows.length, 10)
    assert.equal(rows.total, 175)

    const { tables } = await ask(s, 'schema', { database })
    const orders = tables.find(t => t.name === 'orders')
    assert.deepEqual(orders.foreignKeys.map(f => [f.columns, f.table, f.targets, f.onDelete]), [[['customer_id'], 'customers', ['id'], 'CASCADE']])
    assert.equal(orders.columns.find(c => c.name === 'id').primary, true)

    await change({ action: 'addColumn', table: 'customers', column: { name: 'note', type: 'varchar(20)', nullable: true, default: "'it''s'" } })
    const column = async name => (await ask(s, 'structure', { database, schema, table: 'customers' })).columns.find(c => c.name === name)
    const was = await column('note')
    await change({ action: 'changeColumn', table: 'customers', was, column: { ...was, name: 'remark', ...(server ? { type: 'varchar(50)', nullable: false } : {}) } })
    const now = await column('remark')
    assert.match(now.default, /'it''s'|'it\\'s'/)
    if (server) assert.equal(now.nullable, false)
    await change({ action: 'addIndex', table: 'customers', name: 'by_city', columns: ['city', 'name'] })
    assert.ok((await ask(s, 'structure', { database, schema, table: 'customers' })).indexes.some(i => i.name === 'by_city'))
    await change({ action: 'dropIndex', table: 'customers', name: 'by_city' })
    await change({ action: 'createView', table: 'in_sylhet', sql: "SELECT id, name FROM customers WHERE city = 'Sylhet';" })
    assert.match((await ask(s, 'definition', { database, schema, table: 'in_sylhet', view: true })).sql, /Sylhet/)
    assert.match((await ask(s, 'definition', { database, schema, table: 'orders' })).sql, /FOREIGN KEY|REFERENCES/)
    await change({ action: 'duplicateTable', table: 'customers', to: 'copied', data: true })
    assert.equal((await ask(s, 'rows', { database, schema, table: 'copied' })).total, 450)
    for (const kind of ['analyze', 'vacuum']) await change({ action: 'maintain', table: 'orders', kind })
    assert.ok(Array.isArray((await ask(s, 'objects', { database })).objects))

    const { file } = await ask(s, 'backup', { database })
    assert.ok(file.startsWith(path.join(homedir(), 'Downloads')))
    try {
      if (server) {
        const sql = readFileSync(file, 'utf8')
        await ask(s, 'dropDatabase', { name: 'devflow_live2' }).catch(() => {})
        await ask(s, 'createDatabase', { name: 'devflow_live2' })
        await ask(s, 'restore', { database: 'devflow_live2', sql })
        assert.equal((await ask(s, 'rows', { database: 'devflow_live2', schema, table: 'customers' })).total, 450)
        await ask(s, 'dropDatabase', { name: 'devflow_live2' })
      }
    } finally { rmSync(file, { force: true }) }

    const locked = { ...s, readOnly: true }
    assert.equal((await ask(locked, 'rows', { database, schema, table: 'customers' })).total, 450)
    assert.match((await ask(locked, 'query', { database, sql: "DELETE FROM customers" })).error?.message ?? 'was allowed', /read.?only/i)
    assert.match((await ask(locked, 'query', { database, sql: "CREATE TABLE nope (id int)" })).error?.message ?? 'was allowed', /read.?only/i)

    if (server) {
      const status = await ask(s, 'status')
      assert.ok(status.connections > 0 && status.settings.length > 50 && status.uptime > 0)
      await ask(s, 'change', { change: { action: 'dropUser', name: 'reader' } }).catch(() => {})
      await ask(s, 'change', { change: { action: 'createUser', name: 'reader', password: "p'w" } })
      await ask(s, 'change', { database, change: { action: 'grant', name: 'reader', database, level: 'read' } })
      const reader = { ...s, user: 'reader', password: "p'w", database }
      assert.equal((await ask(reader, 'rows', { database, schema, table: 'customers' })).total, 450)
      await assert.rejects(ask(reader, 'emptyTable', { database, schema, table: 'orders' }))
      assert.ok((await ask(s, 'users')).users.some(u => u.name === 'reader'))
      const slow = ask(s, 'query', { database, sql: s.engine === 'postgres' ? 'SELECT pg_sleep(20)' : 'SELECT SLEEP(20) FROM customers' })
      await new Promise(r => setTimeout(r, 400))
      const from = Date.now()
      assert.equal((await ask(s, 'cancel', { database })).stopped, true)
      await slow
      assert.ok(Date.now() - from < 3000, 'the running statement was stopped')
      await ask(s, 'disconnect'); await ask(reader, 'disconnect'); await ask(s, 'dropDatabase', { name: database })
      await ask(s, 'change', { change: { action: 'dropUser', name: 'reader' } })
    }
    rmSync(folder, { recursive: true, force: true })
  })
}

test('Redis: keys, every type, the console and read-only', live, async () => {
  const run = (...commands) => ask(REDIS, 'redis.commands', { database: 3, commands })
  await run(['FLUSHDB'])
  await run(['SET', 'user:1', 'Ada'], ['HSET', 'user:1:h', 'a', '1', 'b', '2'], ['RPUSH', 'l', 'x', 'y'], ['SADD', 's', 'm'], ['ZADD', 'z', '1.5', 'm'], ['XADD', 'x', '*', 'f', 'v'], ['EXPIRE', 'l', '100'])
  await run(...Array.from({ length: 500 }, (_, i) => ['SET', `n:${i}`, i]))
  let cursor = '0'; const seen = new Set()
  do { const page = await ask(REDIS, 'redis.scan', { database: 3, cursor, match: 'n:*' }); cursor = page.cursor; page.keys.forEach(k => seen.add(k.key)) } while (cursor !== '0')
  assert.equal(seen.size, 500)
  const value = key => ask(REDIS, 'redis.value', { database: 3, key })
  assert.equal((await value('user:1')).text, 'Ada')
  assert.deepEqual((await value('user:1:h')).items, [['a', '1'], ['b', '2']])
  assert.deepEqual((await value('l')).items, [['0', 'x'], ['1', 'y']])
  assert.ok((await value('l')).ttl > 0)
  assert.deepEqual((await value('z')).items, [['m', '1.5']])
  assert.equal(JSON.parse((await value('x')).items[0][1]).f, 'v')
  assert.equal((await ask(REDIS, 'redis.info')).keys['3'], 506)
  assert.match((await run(['NOPE'])).replies[0].error, /unknown command/)
  await assert.rejects(run(['MONITOR']), /can't run here/)
  await assert.rejects(ask({ ...REDIS, readOnly: true }, 'redis.commands', { database: 3, commands: [['DEL', 'l']] }), /read-only/)
  assert.deepEqual((await ask({ ...REDIS, readOnly: true }, 'redis.commands', { database: 3, commands: [['GET', 'user:1']] })).replies, ['Ada'])
  await assert.rejects(ask({ ...REDIS, password: '' }, 'test'), /needs a password/)
  await run(['FLUSHDB'])
})

test('object storage: buckets, folders, big uploads, links, access', live, async () => {
  const bucket = 'devflow-live', s3 = (op, more = {}) => ask(S3, `s3.${op}`, { bucket, ...more }), b64 = v => Buffer.from(v).toString('base64')
  await s3('deleteBucket', { empty: true }).catch(() => {})
  await s3('createBucket')
  const odd = "folder/ü & <a> + 'q' (1).txt"
  await s3('put', { key: odd, data: b64('hello'), type: 'text/plain' })
  await s3('put', { key: 'top.txt', data: b64('top') })
  const list = await s3('list')
  assert.deepEqual([list.folders, list.objects.map(o => o.key)], [['folder/'], ['top.txt']])
  assert.deepEqual((await s3('list', { prefix: 'folder/' })).objects.map(o => o.key), [odd])
  assert.equal(Buffer.from((await s3('read', { key: odd })).data, 'base64').toString(), 'hello')
  assert.equal((await s3('head', { key: odd })).type, 'text/plain')
  assert.equal(await (await fetch((await s3('link', { key: odd, expires: 60, download: true })).url)).text(), 'hello')
  const { upload } = await s3('uploadStart', { key: 'big.bin' })
  const etags = []
  for (let part = 1; part <= 2; part++) etags.push((await s3('uploadPart', { key: 'big.bin', upload, part, data: Buffer.alloc(part === 1 ? 5 * 1024 * 1024 : 100, part).toString('base64') })).etag)
  await s3('uploadEnd', { key: 'big.bin', upload, etags })
  assert.equal((await s3('head', { key: 'big.bin' })).size, 5 * 1024 * 1024 + 100)
  await s3('copy', { from: 'folder/', to: 'moved/', move: true })
  assert.deepEqual((await s3('list')).folders, ['moved/'])
  assert.deepEqual(await s3('usage'), { objects: 3, size: 5 * 1024 * 1024 + 108, more: false })
  const open = `http://127.0.0.1:19000/${bucket}/top.txt`
  assert.equal((await fetch(open)).status, 403)
  await s3('access', { open: true })
  assert.equal((await s3('access')).open, true)
  assert.equal((await fetch(open)).status, 200)
  await s3('access', { open: false })
  assert.equal((await s3('access')).open, false)
  await s3('delete', { keys: ['moved/', 'top.txt', 'big.bin'] })
  await s3('deleteBucket')
  await assert.rejects(ask({ ...S3, password: 'wrong' }, 'test'), /secret key is wrong/)
})

test('MongoDB: collections, indexes, documents and pipelines', live, async () => {
  const database = 'devflow_live', table = 'people', m = (op, more = {}) => ask(MONGO, op, { database, table, ...more })
  await m('manage', { action: 'dropDatabase' })
  await m('manage', { action: 'createCollection', name: table })
  for (const n of [1, 2, 3]) await m('documents', { action: 'insert', json: `{"n":${n}}` })
  const found = await m('documents', { action: 'find', json: '{"n":{"$gt":1}}', sort: '{"n":-1}', projection: '{"_id":0}' })
  assert.deepEqual([found.total, JSON.parse(found.documents[0].json)], [2, { n: { $numberInt: '3' } }])
  assert.equal((await m('documents', { action: 'aggregate', json: '[{"$group":{"_id":null,"sum":{"$sum":"$n"}}}]' })).documents.length, 1)
  await m('manage', { action: 'createIndex', json: '{"n":1}', unique: true })
  assert.deepEqual((await m('manage', { action: 'indexes' })).indexes.map(i => [i.name, i.unique]), [['_id_', false], ['n_1', true]])
  assert.equal((await ask(MONGO, 'tables', { database })).tables[0].rows, 3)
  await m('manage', { action: 'dropDatabase' })
})

test('each is known by what it answers', live, async () => {
  for (const s of [PG, MARIA, REDIS, MONGO, S3]) assert.equal((await answers(s.engine === 'mariadb' ? 'mysql' : s.engine, s.port))?.engine, s.engine, s.engine)
  assert.equal(await answers('redis', PG.port), null)
  assert.equal(await answers('s3', REDIS.port), null)
  assert.equal(await answers('mongodb', REDIS.port), null)
})
