import { sqlite, structure as sqliteStructure } from './sqlite.js'
import { pickSqliteFile } from './picker.js'
import * as mongodb from './mongo.js'
import * as redis from './redis.js'
import { redisOps } from './redis.js'
import { s3Ops } from './s3.js'
import * as admin from './admin.js'
import * as saving from './backup.js'
import { secretKey } from './key.js'
import crypto from 'node:crypto'
import { discover, docker } from './discover.js'
import { MySql, mysqlName, mysqlValue } from './mysql.js'
import { Postgres, pgName, pgValue } from './pg.js'
import { within } from './wire.js'
import { VERSION } from '../version.js'

/**
 * The Databases page's requests, run by the helper on this computer, since a browser can't open a socket to a
 * database. DevFlow sends { op, server, database, … }; the server's password is in every request and only kept in
 * memory here, in the open connections. Connections are kept a while per server, user and database, and one request
 * at a time runs on each.
 */

const MAX_ROWS = 1000
const MAX_CELL = 20_000
const EXPORT_ROWS = 100_000
const IDLE_MS = 120_000
const POOL_MAX = 12

/** A read-only connection says so to the server, which then refuses writes itself. */
async function sql(opening, { readOnly }, statement) {
  const conn = await opening
  if (readOnly) try { await conn.query(statement) } catch (error) { conn.close(); throw error }
  return conn
}

const DIALECTS = {
  sqlite, mongodb, redis,
  mysql: { connect: c => sql(MySql.connect(c), c, 'SET SESSION TRANSACTION READ ONLY'), name: mysqlName, value: mysqlValue, system: ['information_schema', 'mysql', 'performance_schema', 'sys'] },
  postgres: { connect: c => sql(Postgres.connect(c), c, 'SET default_transaction_read_only = on'), name: pgName, value: pgValue, system: ['template0', 'template1'] },
}
DIALECTS.mariadb = DIALECTS.mysql
const dialectOf = engine => DIALECTS[engine] ?? (() => { throw new Error(`DevFlow doesn't know the database engine “${engine}”.`) })()
const isPg = engine => engine === 'postgres'

/* ── Connections ── */

const pool = new Map() // key → { conn, queue, timer, server, database }

const keyOf = (server, database) => JSON.stringify([server.engine, server.host, server.port, server.user ?? '', crypto.createHash('sha256').update(server.password ?? '').digest('hex').slice(0, 16), server.database, server.tls ?? '', !!server.srv, !!server.readOnly, database ?? ''])

function forget(key) {
  const entry = pool.get(key)
  if (!entry) return
  pool.delete(key)
  clearTimeout(entry.timer)
  entry.opened?.then(conn => conn.close(), () => {})
}

/** Runs `work(conn)` on this server and database's connection, after what is already running on it. */
async function using(server, database, work) {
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
function closeDatabase(server, database) {
  for (const [key, entry] of pool) if (entry.server.host === server.host && entry.server.port === server.port && entry.database === database) forget(key)
}

const q = (server, database, sql, maxRows) => using(server, database, conn => within(conn.query(sql, { maxRows }), 120_000, 'The query'))
const rowsOf = async (server, database, sql) => (await q(server, database, sql, 100_000)).filter(r => r.rows).pop()?.rows ?? []
const num = v => (v === null || v === undefined || v === '' ? null : Number(v))

/** Where a server's own database list is read from, and what a request for no database means. */
const homeDb = (server, database) => database || (isPg(server.engine) ? server.database || 'postgres' : null)
const tableRef = (server, database, schema, table) => {
  const d = dialectOf(server.engine)
  return isPg(server.engine) ? `${d.name(schema || 'public')}.${d.name(table)}` : `${d.name(database)}.${d.name(table)}`
}

/* ── What the page asks for ── */

const ops = {
  pickSqliteFile: () => pickSqliteFile(),
  ping: async () => ({ version: VERSION, engines: [...Object.keys(DIALECTS), 's3'] }),
  secretKey: async () => secretKey(),
  discover: async () => ({ servers: await discover() }),
  docker: async m => docker(m.action, m.container),

  async test({ server }) {
    return using(server, homeDb(server), async conn => ({ version: conn.version }))
  },

  async documents(message) {
    return using(message.server, null, conn => conn.documents(message))
  },

  async databases({ server }) {
    if (server.engine === 'mongodb') return using(server, null, conn => conn.databases())
    if (server.engine === 'sqlite') {
      await using(server, null, () => {})
      return { databases: [{ name: 'main', size: null, tables: null, encoding: null, system: false }] }
    }
    const d = dialectOf(server.engine)
    if (isPg(server.engine)) {
      const rows = await rowsOf(server, homeDb(server), `SELECT datname, CASE WHEN has_database_privilege(datname, 'CONNECT') THEN pg_database_size(datname) END, pg_encoding_to_char(encoding)
        FROM pg_database WHERE datallowconn ORDER BY datname`)
      return { databases: rows.map(([name, size, encoding]) => ({ name, size: num(size), tables: null, encoding, system: d.system.includes(name) })) }
    }
    const rows = await rowsOf(server, null, `SELECT s.SCHEMA_NAME, COUNT(t.TABLE_NAME), SUM(t.DATA_LENGTH + t.INDEX_LENGTH), s.DEFAULT_CHARACTER_SET_NAME
      FROM information_schema.SCHEMATA s LEFT JOIN information_schema.TABLES t ON t.TABLE_SCHEMA = s.SCHEMA_NAME GROUP BY s.SCHEMA_NAME, s.DEFAULT_CHARACTER_SET_NAME ORDER BY s.SCHEMA_NAME`)
    return { databases: rows.map(([name, tables, size, encoding]) => ({ name, size: num(size), tables: num(tables), encoding, system: d.system.includes(name.toLowerCase()) })) }
  },

  async tables({ server, database }) {
    if (server.engine === 'mongodb') return using(server, null, conn => conn.tables(database))
    if (server.engine === 'sqlite') {
      const rows = await rowsOf(server, database, "SELECT name, type FROM sqlite_schema WHERE type IN ('table','view') AND name NOT GLOB 'sqlite_*' ORDER BY name")
      return { tables: rows.map(([name, kind]) => ({ name, kind, schema: null, rows: null, size: null, comment: '' })) }
    }
    const d = dialectOf(server.engine)
    if (isPg(server.engine)) {
      const rows = await rowsOf(server, database, `SELECT n.nspname, c.relname, c.relkind, c.reltuples::bigint, pg_total_relation_size(c.oid), obj_description(c.oid, 'pg_class')
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE c.relkind IN ('r','v','m','p','f') AND n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp%'
        ORDER BY n.nspname <> 'public', n.nspname, c.relname`)
      const KIND = { r: 'table', p: 'table', f: 'table', v: 'view', m: 'view' }
      return { tables: rows.map(([schema, name, kind, rows, size, comment]) => ({ schema, name, kind: KIND[kind], rows: num(rows) < 0 ? null : num(rows), size: num(size), comment: comment ?? '' })) }
    }
    const rows = await rowsOf(server, null, `SELECT TABLE_NAME, TABLE_TYPE, TABLE_ROWS, DATA_LENGTH + INDEX_LENGTH, ENGINE, TABLE_COMMENT
      FROM information_schema.TABLES WHERE TABLE_SCHEMA = ${d.value(database)} ORDER BY TABLE_NAME`)
    return { tables: rows.map(([name, type, rows, size, engine, comment]) => ({ schema: null, name, kind: /VIEW/.test(type) ? 'view' : 'table', rows: num(rows), size: num(size), engine, comment: comment ?? '' })) }
  },

  async structure({ server, database, schema, table }) {
    if (server.engine === 'sqlite') return sqliteStructure(sql => rowsOf(server, database, sql), table)
    const d = dialectOf(server.engine)
    if (isPg(server.engine)) {
      const rel = d.value(tableRef(server, database, schema, table))
      const columns = await rowsOf(server, database, `SELECT a.attname, format_type(a.atttypid, a.atttypmod), NOT a.attnotnull, pg_get_expr(ad.adbin, ad.adrelid),
          EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = a.attrelid AND i.indisprimary AND a.attnum = ANY(i.indkey)), col_description(a.attrelid, a.attnum), a.attidentity <> ''
        FROM pg_attribute a LEFT JOIN pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
        WHERE a.attrelid = ${rel}::regclass AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum`)
      const indexes = await rowsOf(server, database, `SELECT c.relname, i.indisunique, i.indisprimary, pg_get_indexdef(i.indexrelid)
        FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid WHERE i.indrelid = ${rel}::regclass ORDER BY i.indisprimary DESC, c.relname`)
      const constraint = new Set((await rowsOf(server, database, `SELECT conname FROM pg_constraint WHERE conrelid = ${rel}::regclass AND contype IN ('u','x')`)).map(r => r[0]))
      return {
        columns: columns.map(([name, type, nullable, def, primary, comment, identity]) => ({ name, type, nullable: nullable === 't', default: def, primary: primary === 't', auto: identity === 't' || /^nextval\(/.test(def ?? ''), comment: comment ?? '' })),
        indexes: indexes.map(([name, unique, primary, definition]) => ({ name, unique: unique === 't', primary: primary === 't', constraint: constraint.has(name), definition })),
      }
    }
    const where = `TABLE_SCHEMA = ${d.value(database)} AND TABLE_NAME = ${d.value(table)}`
    const columns = await rowsOf(server, null, `SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT, COLUMN_KEY, EXTRA, COLUMN_COMMENT FROM information_schema.COLUMNS WHERE ${where} ORDER BY ORDINAL_POSITION`)
    const indexes = await rowsOf(server, null, `SELECT INDEX_NAME, MIN(NON_UNIQUE), GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX SEPARATOR ', ') FROM information_schema.STATISTICS WHERE ${where} GROUP BY INDEX_NAME ORDER BY INDEX_NAME <> 'PRIMARY', INDEX_NAME`)
    // MySQL gives a default as its bare value and MariaDB as SQL; the page shows SQL, and changes a column with it.
    const maria = /mariadb/i.test(await using(server, null, conn => conn.version))
    const asSql = (def, extra) => (def === null || (maria && def === 'NULL') ? null : maria || /DEFAULT_GENERATED/i.test(extra) || /^(CURRENT_TIMESTAMP|NOW\(|-?\d+(\.\d+)?$|b')/i.test(def) ? def : d.value(def))
    return {
      columns: columns.map(([name, type, nullable, def, key, extra, comment]) => ({ name, type, nullable: nullable === 'YES', default: asSql(def, extra ?? ''), primary: key === 'PRI', auto: /auto_increment/i.test(extra ?? ''), comment: comment ?? '' })),
      indexes: indexes.map(([name, nonUnique, cols]) => ({ name, unique: nonUnique === '0', primary: name === 'PRIMARY', definition: cols })),
    }
  },

  /** A page of a table's rows, its column types, and how many rows there are (counted, or the server's estimate on big tables). */
  async rows({ server, database, schema, table, limit = 200, offset = 0, sort, estimate, filters = [], whole }) {
    const d = dialectOf(server.engine)
    const ref = tableRef(server, database, schema, table)
    const order = sort?.column ? ` ORDER BY ${d.name(sort.column)} ${sort.direction === 'desc' ? 'DESC' : 'ASC'}` : ''
    const where = whereSql(server.engine, d, filters)
    const size = Math.max(1, Math.min(whole ? EXPORT_ROWS : MAX_ROWS, Number(limit) || 200))
    const [result] = await q(server, homeDb(server, database), `SELECT * FROM ${ref}${where}${order} LIMIT ${size} OFFSET ${Math.max(0, Number(offset) || 0)}`, size)
    let total = null, approximate = false
    if (where || estimate === null || estimate === undefined || estimate < 500_000) {
      total = num((await rowsOf(server, homeDb(server, database), `SELECT COUNT(*) FROM ${ref}${where}`))[0]?.[0])
    } else { total = estimate; approximate = true }
    const cut = []
    const rows = result.rows.map((row, r) => row.map((v, c) => {
      if (!whole && v !== null && v.length > MAX_CELL) { cut.push([r, c]); return `${v.slice(0, MAX_CELL)}…` }
      return v
    }))
    return { columns: result.columns, rows, total, approximate, cut }
  },

  /** What a person types in the SQL tab: every statement's result, in order. */
  async query({ server, database, sql, maxRows = MAX_ROWS }) {
    const started = Date.now()
    try {
      const results = await q(server, homeDb(server, database), String(sql), Math.min(EXPORT_ROWS, maxRows))
      return { results, ms: Date.now() - started }
    } catch (error) {
      return { results: error.results ?? [], ms: Date.now() - started, error: { message: error.message, code: error.code ?? null, position: error.position ?? null } }
    }
  },

  async insert({ server, database, schema, table, values }) {
    const d = dialectOf(server.engine)
    const names = Object.keys(values ?? {})
    const sql = names.length
      ? `INSERT INTO ${tableRef(server, database, schema, table)} (${names.map(d.name).join(', ')}) VALUES (${names.map(n => d.value(values[n])).join(', ')})`
      : (isPg(server.engine) || d === sqlite) ? `INSERT INTO ${tableRef(server, database, schema, table)} DEFAULT VALUES` : `INSERT INTO ${tableRef(server, database, schema, table)} () VALUES ()`
    const [r] = await q(server, homeDb(server, database), sql)
    return { affected: r?.affected ?? 1, sql }
  },

  async update({ server, database, schema, table, key, values }) {
    const d = dialectOf(server.engine)
    const set = Object.keys(values ?? {})
    if (!set.length) return { affected: 0 }
    const where = matchKey(d, key)
    const sql = `UPDATE ${tableRef(server, database, schema, table)} SET ${set.map(n => `${d.name(n)} = ${d.value(values[n])}`).join(', ')} WHERE ${where}${isPg(server.engine) || d === sqlite ? '' : ' LIMIT 1'}`
    const [r] = await q(server, homeDb(server, database), sql)
    if (!r?.affected) throw new Error('No row was changed: it may have been changed or deleted meanwhile. Reload and try again.')
    return { affected: r.affected, sql }
  },

  async delete({ server, database, schema, table, keys }) {
    const d = dialectOf(server.engine)
    if (!keys?.length) return { affected: 0 }
    const sql = `DELETE FROM ${tableRef(server, database, schema, table)} WHERE ${keys.map(k => `(${matchKey(d, k)})`).join(' OR ')}`
    const [r] = await q(server, homeDb(server, database), sql)
    return { affected: r?.affected ?? 0, sql }
  },

  async createDatabase({ server, name }) {
    const d = dialectOf(server.engine)
    const sql = isPg(server.engine) ? `CREATE DATABASE ${d.name(name)}` : `CREATE DATABASE ${d.name(name)} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    await q(server, homeDb(server), sql)
    return { name, sql }
  },

  async dropDatabase({ server, name }) {
    if (server.engine === 'mongodb') { await using(server, null, conn => conn.manage({ database: name, action: 'dropDatabase' })); return { name } }
    const d = dialectOf(server.engine)
    closeDatabase(server, name)
    // PostgreSQL can't drop the database a connection is in: work from another.
    const from = isPg(server.engine) ? (homeDb(server) === name ? (name === 'postgres' ? 'template1' : 'postgres') : homeDb(server)) : null
    await q(server, from, `DROP DATABASE ${d.name(name)}`)
    return { name }
  },

  async dropTable({ server, database, schema, table, view }) {
    await q(server, homeDb(server, database), `DROP ${view ? 'VIEW' : 'TABLE'} ${tableRef(server, database, schema, table)}`)
    return { table }
  },

  async emptyTable({ server, database, schema, table }) {
    await q(server, homeDb(server, database), `${server.engine === 'sqlite' ? 'DELETE FROM' : 'TRUNCATE TABLE'} ${tableRef(server, database, schema, table)}`)
    return { table }
  },

  /** Many rows at once, from a file: all of them, or none when one is refused. */
  async insertMany({ server, database, schema, table, columns, rows }) {
    const d = dialectOf(server.engine)
    const into = `INSERT INTO ${tableRef(server, database, schema, table)} (${columns.map(d.name).join(', ')}) VALUES `
    return using(server, homeDb(server, database), async conn => {
      await conn.query('BEGIN', {})
      let at = 0
      try {
        for (; at < rows.length; at += 200) await conn.query(into + rows.slice(at, at + 200).map(r => `(${r.map(d.value).join(', ')})`).join(', '), {})
        await conn.query('COMMIT', {})
      } catch (error) { await conn.query('ROLLBACK', {}).catch(() => {}); throw new Error(`Nothing was imported. Around row ${(at + 1).toLocaleString('en')}: ${error.message}`) }
      return { affected: rows.length }
    })
  },

  schema: async ({ server, database }) => admin.schema(server.engine, sql => rowsOf(server, homeDb(server, database), sql), dialectOf(server.engine), database),
  objects: async ({ server, database }) => admin.objects(server.engine, sql => rowsOf(server, homeDb(server, database), sql), dialectOf(server.engine), database),
  users: async ({ server }) => admin.users(server.engine, sql => rowsOf(server, homeDb(server), sql)),
  status: async ({ server }) => admin.status(server.engine, sql => rowsOf(server, homeDb(server), sql)),
  kill: async ({ server, id, hard }) => { await q(server, homeDb(server), admin.killSql(server.engine, id, hard)); return {} },

  /** A change to a table, a user or another part of the schema. `preview` only gives its SQL. */
  async change({ server, database, change, preview }) {
    const d = dialectOf(server.engine)
    const statements = admin.changeSql(server.engine, d, (schema, table) => tableRef(server, database, schema, table), change)
    if (preview) return { sql: statements.map(s => `${s};`).join('\n') }
    // PostgreSQL and SQLite can take a change of several statements back whole; VACUUM refuses to be in a transaction.
    const together = statements.length > 1 && (isPg(server.engine) || server.engine === 'sqlite')
    await using(server, homeDb(server, database), async conn => {
      if (together) await conn.query('BEGIN', {})
      try { for (const s of statements) await within(conn.query(s, {}), 120_000, 'The change'); if (together) await conn.query('COMMIT', {}) } catch (error) { if (together) await conn.query('ROLLBACK', {}).catch(() => {}); throw error }
    })
    return {}
  },

  /** What a view or table is made with. */
  async definition({ server, database, schema, table, view }) {
    const d = dialectOf(server.engine)
    if (server.engine === 'sqlite') return { sql: (await rowsOf(server, database, `SELECT sql FROM sqlite_schema WHERE tbl_name = ${d.value(table)} AND sql IS NOT NULL ORDER BY type <> 'table'`)).map(r => `${r[0]};`).join('\n\n') }
    if (!isPg(server.engine)) { const row = (await rowsOf(server, null, `SHOW CREATE ${view ? 'VIEW' : 'TABLE'} ${tableRef(server, database, schema, table)}`))[0]; return { sql: `${row?.[1] ?? ''};` } }
    const ref = tableRef(server, database, schema, table), rel = `${d.value(ref)}::regclass`
    if (view) return { sql: `CREATE VIEW ${ref} AS\n${(await rowsOf(server, database, `SELECT pg_get_viewdef(${rel}, true)`))[0]?.[0] ?? ''}` }
    const { columns } = await ops.structure({ server, database, schema, table })
    const constraints = await rowsOf(server, database, `SELECT conname, pg_get_constraintdef(oid, true) FROM pg_constraint WHERE conrelid = ${rel} AND contype <> 'n' ORDER BY contype <> 'p', conname`)
    const indexes = await rowsOf(server, database, `SELECT pg_get_indexdef(i.indexrelid) FROM pg_index i WHERE i.indrelid = ${rel} AND NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conindid = i.indexrelid AND k.conrelid = i.indrelid)`)
    const lines = [...columns.map(c => [d.name(c.name), c.type, c.auto && c.default === null && 'GENERATED BY DEFAULT AS IDENTITY', !c.nullable && 'NOT NULL', c.default !== null && `DEFAULT ${c.default}`].filter(Boolean).join(' ')), ...constraints.map(([name, def]) => `CONSTRAINT ${d.name(name)} ${def}`)]
    return { sql: [`CREATE TABLE ${ref} (\n  ${lines.join(',\n  ')}\n);`, ...indexes.map(r => `${r[0]};`)].join('\n\n') }
  },

  /** To a file in Downloads. `startBackup` and `startRestore` answer at once with a job to ask about. */
  backup: message => saving.backup(message),
  startBackup: async message => saving.start(() => saving.backup(message)),
  restoreStart: async () => saving.restoreStart(),
  restorePart: message => saving.restorePart(message),
  restoreStop: async message => saving.restoreStop(message),
  async restore(message, step = () => {}) {
    const { server, database } = message, { engine } = server
    if (dialectOf(engine).system?.includes(database) || (engine === 'mongodb' && ['admin', 'local', 'config'].includes(database))) { saving.restoreStop(message); throw new Error('This database belongs to the server itself. Restore into one of your own.') }
    const close = () => closeDatabase(server, database)
    const ask = (sql, inside = null) => rowsOf(server, inside ?? homeDb(server), sql)
    const version = isPg(engine) ? (await ops.test({ server: { ...server, database } })).version : ''
    return saving.restore(message, { step, ask, close, version, label: engine === 'mariadb' ? 'MariaDB' : 'MySQL' })
  },
  startRestore: async message => saving.start(step => ops.restore(message, step)),
  job: message => saving.progress(message),

  /** Stops the statement running for the page in this database. */
  async cancel({ server, database }) {
    const entry = pool.get(keyOf(server, homeDb(server, database)))
    if (!entry?.busy || !entry.conn?.cancel) return { stopped: false }
    await entry.conn.cancel()
    return { stopped: true }
  },

  manage: async message => using(message.server, null, conn => conn.manage(message)),

  async disconnect({ server }) {
    for (const [key, entry] of pool) if (entry.server.host === server.host && entry.server.port === server.port && entry.server.user === server.user) forget(key)
    return {}
  },
}

/** The rows a person asked for: each filter is a column, how to compare it, and a value. */
export function whereSql(engine, d, filters) {
  const parts = (filters ?? []).map(({ column, op, value }) => {
    const c = d.name(column), v = String(value ?? '')
    const text = isPg(engine) ? `${c}::text` : c
    const like = pattern => (isPg(engine) ? `${text} ILIKE ${d.value(pattern)}` : `${text} LIKE ${d.value(pattern)}`) + (engine === 'sqlite' ? " ESCAPE '\\'" : '')
    const literal = v.replace(/[\\%_]/g, x => `\\${x}`)
    switch (op) {
      case 'eq': return `${c} = ${d.value(v)}`
      case 'ne': return `(${c} <> ${d.value(v)} OR ${c} IS NULL)`
      case 'gt': case 'gte': case 'lt': case 'lte': return `${c} ${{ gt: '>', gte: '>=', lt: '<', lte: '<=' }[op]} ${numeric(engine, v) ?? d.value(v)}`
      case 'has': return like(`%${literal}%`)
      case 'starts': return like(`${literal}%`)
      case 'in': return `${c} IN (${v.split(',').map(x => d.value(x.trim())).join(', ')})`
      case 'null': return `${c} IS NULL`
      case 'set': return `${c} IS NOT NULL`
      default: throw new Error(`Unknown filter “${op}”.`)
    }
  })
  return parts.length ? ` WHERE ${parts.join(' AND ')}` : ''
}
/** SQLite sorts every text after every number, so a number has to be written as one. */
const numeric = (engine, v) => (engine === 'sqlite' && /^-?\d+(\.\d+)?$/.test(v) ? v : null)

/** A row picked by its primary key (or, without one, by every value it showed). */
function matchKey(d, key) {
  const names = Object.keys(key ?? {})
  if (!names.length) throw new Error('This row can’t be picked out: the table has no primary key.')
  return names.map(n => (key[n] === null ? `${d.name(n)} IS NULL` : `${d.name(n)} = ${d.value(key[n])}`)).join(' AND ')
}

const SAVING = ['backup', 'startBackup', 'restore', 'startRestore', 'restoreStart', 'restorePart', 'restoreStop', 'job']
const MONGO = new Set([...SAVING, 'dropDatabase', 'test', 'databases', 'tables', 'documents', 'manage', 'disconnect'])
const REDIS = new Set(['test', 'disconnect'])
/** What changes something. A read-only connection refuses these before the server is asked. */
const WRITES = new Set(['insert', 'update', 'delete', 'insertMany', 'createDatabase', 'dropDatabase', 'dropTable', 'emptyTable', 'restore', 'startRestore', 'kill',
  's3.createBucket', 's3.deleteBucket', 's3.put', 's3.uploadStart', 's3.uploadPart', 's3.uploadEnd', 's3.delete', 's3.copy'])
const writes = m => WRITES.has(m.op) || (m.op === 'change' && !m.preview) || (m.op === 's3.access' && m.open !== undefined)
  || (m.op === 'documents' && !['find', 'aggregate'].includes(m.action)) || (m.op === 'documents' && m.action === 'aggregate' && /"\$(out|merge)"/.test(m.json)) || (m.op === 'manage' && m.action !== 'indexes')

/** One request from DevFlow: its answer, or the error in words. */
export async function handleDb(message) {
  const op = message?.op, engine = message?.server?.engine
  const unknown = () => new Error(`Unknown database request ${op}. Update the helper: npx devflow-chrome-mcp install`)
  if (message?.server?.readOnly && writes(message)) throw new Error('This connection is read-only. Turn that off in Edit connection to change anything.')
  if (engine === 's3') {
    if (op === 'disconnect') return {}
    if (!Object.hasOwn(s3Ops, op)) throw unknown()
    return s3Ops[op](message)
  }
  if (Object.hasOwn(redisOps, op ?? '')) return using(message.server, message.database ?? 0, conn => within(redisOps[op](conn, message), 30_000, 'The command'))
  if (!Object.hasOwn(ops, op ?? '')) throw unknown()
  if (engine === 'redis' && !REDIS.has(op)) throw new Error('Choose a Redis operation.')
  if (engine === 'mongodb' && !MONGO.has(op)) throw new Error('Choose a MongoDB document operation.')
  if (engine === 'sqlite' && ['createDatabase', 'dropDatabase', 'users', 'status', 'kill'].includes(op)) throw new Error('Manage SQLite files on disk.')
  return ops[op](message)
}

export function closeAll() { for (const key of [...pool.keys()]) forget(key) }
