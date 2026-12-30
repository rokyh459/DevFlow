import { DIALECTS, dialectOf, closeDatabase, rowsOf, homeDb, isPg, pool, keyOf, using, forget } from './pool.js'
import { reading } from './read.js'
import { writing } from './write.js'
import { managing } from './schema.js'
import { pickSqliteFile } from './picker.js'
import { redisOps } from './redis.js'
import { s3Ops } from './s3.js'
import * as saving from './backup.js'
import { secretKey } from './key.js'
import { discover, docker } from './discover.js'
import { within } from './wire.js'
import { VERSION } from '../version.js'

/**
 * The Databases page's requests, run by the helper on this computer, since a browser can't open a socket to a
 * database. DevFlow sends { op, server, database, … }; the server's password is in every request and only kept in
 * memory here, in the open connections. Connections are kept a while per server, user and database, and one request
 * at a time runs on each.
 */

const ops = {
  pickSqliteFile: () => pickSqliteFile(),
  ping: async () => ({ version: VERSION, engines: [...Object.keys(DIALECTS), 's3'] }),
  secretKey: async () => secretKey(),
  discover: () => discover(),
  docker: async m => docker(m.action, m.container),

  ...reading,
  ...writing,
  ...managing,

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
    const version = isPg(engine) ? (await reading.test({ server: { ...server, database } })).version : ''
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
