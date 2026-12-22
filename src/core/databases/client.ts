import { ulid } from 'ulid'

/**
 * The Databases page's side of the helper (packages/devflow-chrome-mcp/src/db): the database servers this computer
 * knows, and the requests that go to them. An extension can't open a socket to a database, so every request goes
 * page → service worker → helper (native messaging), which runs it here and answers.
 *
 * The servers, passwords included, are kept in chrome.storage.local: on this computer only, never in the backup,
 * never shared with the desktop app or another workspace's sign-in. They belong to the computer, not a workspace.
 */

export type DbEngine = 'mysql' | 'mariadb' | 'postgres' | 'mongodb' | 'sqlite'
export const ENGINES: Record<DbEngine, { label: string; port: number; user: string; tone: 'amber' | 'violet' | 'blue' | 'green' }> = {
  mysql: { label: 'MySQL', port: 3306, user: 'root', tone: 'amber' },
  mongodb: { label: 'MongoDB', port: 27017, user: '', tone: 'green' },
  sqlite: { label: 'SQLite', port: 0, user: '', tone: 'blue' },
  mariadb: { label: 'MariaDB', port: 3306, user: 'root', tone: 'violet' },
  postgres: { label: 'PostgreSQL', port: 5432, user: 'postgres', tone: 'blue' },
}

export interface DbServer {
  id: string
  name: string
  engine: DbEngine
  host: string
  port: number
  user: string
  password: string
  /** PostgreSQL connects to one database at a time: the one to start in. Optional for MySQL. */
  database: string
  /** Where it was found: a Docker container can be started and stopped from here. */
  source: 'docker' | 'wamp' | 'port' | 'manual'
  container?: string | null
  createdAt: string
}

/** A server the helper found on this computer, saved or not. */
export interface FoundServer {
  engine: DbEngine
  host: string
  port: number | null
  version: string | null
  label: string
  source: 'docker' | 'wamp' | 'port'
  container?: string
  image?: string
  running: boolean
  user?: string
  password?: string
  database?: string
}

export interface DbColumn { name: string; type: 'number' | 'date' | 'json' | 'bool' | 'binary' | 'text' }
export interface DbResult { columns: DbColumn[]; rows: (string | null)[][] | null; total?: number; truncated?: boolean; affected?: number | null; insertId?: number | null; command: string }
export interface DbDatabase { name: string; size: number | null; tables: number | null; encoding: string | null; system: boolean }
export interface DbTable { schema: string | null; name: string; kind: 'table' | 'view'; rows: number | null; size: number | null; engine?: string; comment: string }
export interface DbStructure {
  columns: { name: string; type: string; nullable: boolean; default: string | null; primary: boolean; auto: boolean; comment: string }[]
  indexes: { name: string; unique: boolean; primary: boolean; definition: string }[]
}
export interface DbRows { columns: DbColumn[]; rows: (string | null)[][]; total: number | null; approximate: boolean; cut: [number, number][] }
export interface DbQuery { results: DbResult[]; ms: number; error?: { message: string; code: string | number | null; position: number | null } }

export class DbError extends Error {
  constructor(message: string, readonly code: 'no-helper' | 'old-helper' | 'failed') { super(message) }
}

/** The connection details a request carries. */
const wire = (s: DbServer) => ({ engine: s.engine, host: s.host, port: s.port, user: s.user, password: s.password, database: s.database })

async function send<T>(request: Record<string, unknown> & { op: string }, fresh = false): Promise<T> {
  if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) throw new DbError('Databases work in the DevFlow extension.', 'no-helper')
  const answer = await chrome.runtime.sendMessage({ type: 'devflow:db', request, fresh }).catch((e: Error) => ({ ok: false, error: e.message }))
  if (!answer?.ok) throw new DbError(answer?.error ?? 'DevFlow’s background worker didn’t answer.', 'failed')
  if (answer.failure) throw new DbError(answer.failure.message, answer.failure.code)
  return answer.result as T
}

export const db = {
  pickSqliteFile: () => send<{ path: string | null }>({ op: 'pickSqliteFile' }).then(r => r.path),
  /** Whether the helper is there and new enough. `fresh` connects to it again first (after it was installed or updated). */
  ping: (fresh = false) => send<{ version: string; engines: DbEngine[] }>({ op: 'ping' }, fresh),
  discover: () => send<{ servers: FoundServer[] }>({ op: 'discover' }).then(r => r.servers),
  docker: (action: 'start' | 'stop' | 'restart', container: string) => send({ op: 'docker', action, container }),
  test: (s: Pick<DbServer, 'engine' | 'host' | 'port' | 'user' | 'password' | 'database'>) => send<{ version: string }>({ op: 'test', server: { ...s } }),
  databases: (s: DbServer) => send<{ databases: DbDatabase[] }>({ op: 'databases', server: wire(s) }).then(r => r.databases),
  tables: (s: DbServer, database: string) => send<{ tables: DbTable[] }>({ op: 'tables', server: wire(s), database }).then(r => r.tables),
  structure: (s: DbServer, database: string, t: TableRef) => send<DbStructure>({ op: 'structure', server: wire(s), database, ...t }),
  rows: (s: DbServer, database: string, t: TableRef, page: { limit: number; offset: number; sort: { column: string; direction: 'asc' | 'desc' } | null; estimate: number | null }) =>
    send<DbRows>({ op: 'rows', server: wire(s), database, ...t, ...page }),
  query: (s: DbServer, database: string | null, sql: string) => send<DbQuery>({ op: 'query', server: wire(s), database, sql }),
  insert: (s: DbServer, database: string, t: TableRef, values: Record<string, string | null>) => send<{ affected: number }>({ op: 'insert', server: wire(s), database, ...t, values }),
  update: (s: DbServer, database: string, t: TableRef, key: Record<string, string | null>, values: Record<string, string | null>) => send<{ affected: number }>({ op: 'update', server: wire(s), database, ...t, key, values }),
  delete: (s: DbServer, database: string, t: TableRef, keys: Record<string, string | null>[]) => send<{ affected: number }>({ op: 'delete', server: wire(s), database, ...t, keys }),
  createDatabase: (s: DbServer, name: string) => send({ op: 'createDatabase', server: wire(s), name }),
  dropDatabase: (s: DbServer, name: string) => send({ op: 'dropDatabase', server: wire(s), name }),
  dropTable: (s: DbServer, database: string, t: TableRef & { view: boolean }) => send({ op: 'dropTable', server: wire(s), database, ...t }),
  emptyTable: (s: DbServer, database: string, t: TableRef) => send({ op: 'emptyTable', server: wire(s), database, ...t }),
  documents: (s: DbServer, database: string, table: string, action: 'find' | 'insert' | 'replace' | 'delete', json: string, offset = 0, id?: string) =>
    send<{ documents: { id: string; json: string }[]; more: boolean }>({ op: 'documents', server: wire(s), database, table, action, json, offset, documentId: id }),
  disconnect: (s: DbServer) => send({ op: 'disconnect', server: wire(s) }),
}
export interface TableRef { schema: string | null; table: string }

/* ── The servers this computer knows ── */

export const SERVERS_KEY = 'devflow_db_servers'

export async function loadServers(): Promise<DbServer[]> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return []
  const got = await chrome.storage.local.get(SERVERS_KEY)
  return Array.isArray(got[SERVERS_KEY]) ? (got[SERVERS_KEY] as DbServer[]) : []
}
const store = (servers: DbServer[]) => chrome.storage.local.set({ [SERVERS_KEY]: servers })

export async function saveServer(server: Omit<DbServer, 'id' | 'createdAt'> & { id?: string }): Promise<DbServer> {
  const all = await loadServers()
  const old = server.id ? all.find(s => s.id === server.id) : undefined
  const saved: DbServer = { ...server, id: old?.id ?? ulid(), createdAt: old?.createdAt ?? new Date().toISOString() }
  await store(old ? all.map(s => (s.id === saved.id ? saved : s)) : [...all, saved])
  return saved
}

export async function removeServer(id: string) {
  await store((await loadServers()).filter(s => s.id !== id))
}

/** The same server: same engine family at the same address. */
const place = (host: string) => (['127.0.0.1', 'localhost', '::1', '0.0.0.0'].includes(host.trim().toLowerCase()) ? 'here' : host.trim().toLowerCase())
export const sameServer = (a: { engine: DbEngine; host: string; port: number | null }, b: { engine: DbEngine; host: string; port: number | null }) =>
  a.port === b.port && (a.engine === b.engine || [a.engine, b.engine].every(e => ['mysql','mariadb'].includes(e))) && place(a.host) === place(b.host)

export const engineLabel = (e: DbEngine) => ENGINES[e]?.label ?? e
