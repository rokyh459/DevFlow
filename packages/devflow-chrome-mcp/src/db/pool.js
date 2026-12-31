import * as mongodb from './mongo.js'
import * as redis from './redis.js'
import crypto from 'node:crypto'
import { sqlite } from './sqlite.js'
import { MySql, mysqlName, mysqlValue } from './mysql.js'
import { Postgres, pgName, pgValue } from './pg.js'
import { within } from './wire.js'

/* Connections to databases, kept a while per server, user and database. One request at a time runs on each. */

const IDLE_MS = 120_000
const POOL_MAX = 12

/** A read-only connection says so to the server, which then refuses writes itself. */
async function sql(opening, { readOnly }, statement) {
  const conn = await opening
  if (readOnly) try { await conn.query(statement) } catch (error) { conn.close(); throw error }
  return conn
}

export const DIALECTS = {
  sqlite, mongodb, redis,
  mysql: { connect: c => sql(MySql.connect(c), c, 'SET SESSION TRANSACTION READ ONLY'), name: mysqlName, value: mysqlValue, system: ['information_schema', 'mysql', 'performance_schema', 'sys'] },
  postgres: { connect: c => sql(Postgres.connect(c), c, 'SET default_transaction_read_only = on'), name: pgName, value: pgValue, system: ['template0', 'template1'] },
}
DIALECTS.mariadb = DIALECTS.mysql
export const dialectOf = engine => DIALECTS[engine] ?? (() => { throw new Error(`DevFlow doesn't know the database engine “${engine}”.`) })()
export const isPg = engine => engine === 'postgres'

/* ── Connections ── */

export const pool = new Map() // key → { conn, queue, timer, server, database }

export const keyOf = (server, database) => JSON.stringify([server.engine, server.host, server.port, server.user ?? '', crypto.createHash('sha256').update(server.password ?? '').digest('hex').slice(0, 16), server.database, server.tls ?? '', !!server.srv, !!server.readOnly, database ?? ''])

export function forget(key) {
  const entry = pool.get(key)
  if (!entry) return
  pool.delete(key)
  clearTimeout(entry.timer)
  entry.opened?.then(conn => conn.close(), () => {})
}

/** Runs `work(conn)` on this server and database's connection, after what is already running on it. */
export async function using(server, database, work) {
  const key = keyOf(server, database)
  let entry = pool.get(key)
  if (entry?.conn?.closed) { forget(key); entry = null }
  if (!entry) {
    if (pool.size >= POOL_MAX) forget(pool.keys().next().value)
    const opened = within(dialectOf(server.engine).connect({ ...server, database: server.engine === 'mongodb' ? server.database : database }), 15_000, 'Connecting')
    entry = { opened, queue: Promise.resolve(), timer: null, server, database }
    pool.set(key, entry)
    opened.then(conn => { entry.conn = conn }, () => { if (pool.get(key) === entry) pool.delete(key) })
  }
  const mine = entry
  const run = mine.queue.then(async () => {
    const conn = await mine.opened
    clearTimeout(mine.timer)
    mine.busy = true
    try { return await work(conn) } finally {
      mine.busy = false
      if (pool.get(key) === mine) mine.timer = setTimeout(() => { if (pool.get(key) === mine) forget(key) }, IDLE_MS) }
  })
  mine.queue = run.catch(() => {})
  try { return await run } catch (error) {
    // A broken connection is opened again next time.
    // One that timed out still has an answer coming, which the next request would take for its own.
    if (mine.conn?.closed || !mine.conn || error.timedOut) forget(key)
    throw error
  }
}

/** Closes every connection to a database, before it is dropped. */
export function closeDatabase(server, database) {
  for (const [key, entry] of pool) if (entry.server.host === server.host && entry.server.port === server.port && entry.database === database) forget(key)
}

export const q = (server, database, sql, maxRows) => using(server, database, conn => within(conn.query(sql, { maxRows }), 120_000, 'The query'))
export const rowsOf = async (server, database, sql) => (await q(server, database, sql, 100_000)).filter(r => r.rows).pop()?.rows ?? []
export const num = v => (v === null || v === undefined || v === '' ? null : Number(v))

/** Where a server's own database list is read from, and what a request for no database means. */
export const homeDb = (server, database) => database || (isPg(server.engine) ? server.database || 'postgres' : null)
export const tableRef = (server, database, schema, table) => {
  const d = dialectOf(server.engine)
  return isPg(server.engine) ? `${d.name(schema || 'public')}.${d.name(table)}` : `${d.name(database)}.${d.name(table)}`
}
