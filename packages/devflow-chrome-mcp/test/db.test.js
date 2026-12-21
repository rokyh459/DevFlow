import { test } from 'node:test'
import assert from 'node:assert/strict'
import net from 'node:net'
import { mysqlName, mysqlValue } from '../src/db/mysql.js'
import { pgName, pgValue } from '../src/db/pg.js'
import { probe } from '../src/db/discover.js'
import { handleDb } from '../src/db/index.js'

test('names and values are quoted so they stay names and values', () => {
  assert.equal(mysqlName('my`table'), '`my``table`')
  assert.equal(mysqlValue("O'Neil \\ x"), "'O''Neil \\\\ x'")
  assert.equal(mysqlValue(null), 'NULL')
  assert.equal(pgName('my"table'), '"my""table"')
  assert.equal(pgValue("it's"), "'it''s'")
  assert.equal(pgValue(undefined), 'NULL')
})

/** A server that says `hello` on connect, and answers `reply` to whatever it is sent. */
async function fake({ hello, reply }) {
  const server = net.createServer(socket => {
    if (hello) socket.write(hello)
    socket.on('data', () => { if (reply) socket.write(reply) })
    socket.on('error', () => {})
  })
  await new Promise(ok => server.listen(0, '127.0.0.1', ok))
  return { port: server.address().port, close: () => new Promise(ok => server.close(ok)) }
}

test('a MySQL or MariaDB server is told by its greeting, PostgreSQL by its answer to an SSL request', async () => {
  const greeting = version => {
    const body = Buffer.concat([Buffer.from([10]), Buffer.from(`${version}\0`), Buffer.alloc(30)])
    const head = Buffer.alloc(4); head.writeUIntLE(body.length, 0, 3)
    return Buffer.concat([head, body])
  }
  const mysql = await fake({ hello: greeting('8.4.7') })
  const maria = await fake({ hello: greeting('5.5.5-11.4.9-MariaDB') })
  const pg = await fake({ reply: Buffer.from('N') })
  const other = await fake({ hello: Buffer.from('SSH-2.0-OpenSSH_9\r\n') })
  try {
    assert.deepEqual(await probe(mysql.port), { engine: 'mysql', version: '8.4.7' })
    assert.deepEqual(await probe(maria.port), { engine: 'mariadb', version: '11.4.9' })
    assert.deepEqual(await probe(pg.port), { engine: 'postgres', version: null })
    assert.equal(await probe(other.port), null)
  } finally { await Promise.all([mysql, maria, pg, other].map(s => s.close())) }
})

test('a request DevFlow does not know is refused in words', async () => {
  await assert.rejects(handleDb({ op: 'nope' }), /Unknown database request/)
  await assert.rejects(handleDb({ op: 'test', server: { engine: 'oracle', host: '127.0.0.1', port: 1 } }), /doesn't know the database engine/)
})

test('a server that is not there says so', async () => {
  const closed = await fake({})
  const { port } = closed
  await closed.close()
  await assert.rejects(handleDb({ op: 'test', server: { engine: 'postgres', host: '127.0.0.1', port, user: 'x', password: '' } }), /Nothing is listening/)
})
