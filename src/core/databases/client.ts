import { version as helperVersion } from '../../../packages/devflow-chrome-mcp/package.json'
import { ulid } from 'ulid'
import { flushStorage, seal, unseal, vaultKey } from './vault'

/**
 * The Databases, Caches and Object storage pages' side of the helper (packages/devflow-chrome-mcp/src/db): the servers
 * this computer knows, and the requests that go to them. An extension can't open a socket to a database, so every request goes
 * page → service worker → helper (native messaging), which runs it here and answers.
 *
 * The servers, passwords included, are kept in chrome.storage.local: on this computer only, never in the backup,
 * never shared with the desktop app or another workspace's sign-in. They belong to the computer, not a workspace.
 */

export type DbEngine = 'mysql' | 'mariadb' | 'postgres' | 'mongodb' | 'sqlite' | 'redis' | 's3'
/** The three pages: databases of every kind, caches, and object storage. */
export type ServiceKind = 'databases' | 'caches' | 'storage'
export const ENGINES: Record<DbEngine, { label: string; kind: ServiceKind; port: number; user: string; tone: 'amber' | 'violet' | 'blue' | 'green' | 'red' }> = {
  postgres: { label: 'PostgreSQL', kind: 'databases', port: 5432, user: 'postgres', tone: 'blue' },
  mysql: { label: 'MySQL', kind: 'databases', port: 3306, user: 'root', tone: 'amber' },
  mariadb: { label: 'MariaDB', kind: 'databases', port: 3306, user: 'root', tone: 'violet' },
  mongodb: { label: 'MongoDB', kind: 'databases', port: 27017, user: '', tone: 'green' },
  sqlite: { label: 'SQLite', kind: 'databases', port: 0, user: '', tone: 'blue' },
  redis: { label: 'Redis', kind: 'caches', port: 6379, user: '', tone: 'red' },
  s3: { label: 'S3 storage', kind: 'storage', port: 9000, user: '', tone: 'amber' },
}
export const enginesOf = (kind: ServiceKind) => (Object.keys(ENGINES) as DbEngine[]).filter(e => ENGINES[e].kind === kind)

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
  /** Encrypted: `require` takes the server as it is, `verify` also checks its certificate. */
  tls?: '' | 'require' | 'verify'
  /** MongoDB: the host is looked up as an SRV record (mongodb+srv://). */
  srv?: boolean
  /** Object storage: the only bucket these keys may open, when they may not list them. */
  bucket?: string
  /** Nothing can be changed through this connection. */
  readOnly?: boolean
  /** Added by the scan and not edited since: it follows its container's port and password. */
  auto?: boolean
  /** Where it was found: a Docker container can be started and stopped from here. */
  source: 'docker' | 'wamp' | 'port' | 'manual'
  container?: string | null
  /** The projects it is in, by id. Kept here and not in the project, so it stays on this computer. */
  projects?: string[]
  /** By project id: the databases it uses of this server. Without an entry it uses the whole server, or, of one with several databases, has still to say which (`unchosen`). */
  only?: Record<string, string[]>
  createdAt: string
}

/** A server of several databases, of which a project can use some. A SQLite file is one by itself. */
export const holdsDatabases = (engine: DbEngine) => ENGINES[engine]?.kind === 'databases' && engine !== 'sqlite'
/** What a project has of a connection, each a card of its own: databases by name, `null` for the whole server, or nothing. */
export const usedBy = (s: Pick<DbServer, 'projects' | 'only'>, project: string): (string | null)[] => (!s.projects?.includes(project) ? [] : s.only?.[project]?.length ? s.only[project] : [null])
/** In the project, but nobody said yet which of its databases that uses. The project asks, rather than show the whole server. */
export const unchosen = (s: Pick<DbServer, 'engine' | 'projects' | 'only'>, project: string) => holdsDatabases(s.engine) && usedBy(s, project)[0] === null

export type DockerState = 'on' | 'off' | 'none'
/** A server the helper found on this computer, saved or not. */
export interface FoundServer {
  engine: DbEngine
  host: string
  port: number | null
  version: string | null
  label: string
  source: 'docker' | 'wamp' | 'port'
  container?: string
  /** The Compose project it belongs to. */
  project?: string | null
  /** The folder of its Compose file. Left out by an older helper. */
  dir?: string | null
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
  indexes: { name: string; unique: boolean; primary: boolean; constraint?: boolean; definition: string }[]
}
export interface SchemaKey { name: string; columns: string[]; schema: string | null; table: string; targets: string[]; onUpdate: string; onDelete: string }
export interface SchemaTable { schema: string | null; name: string; comment: string; columns: { name: string; type: string; nullable: boolean; primary: boolean }[]; foreignKeys: SchemaKey[]; uniques: string[][] }
export interface DbObject { kind: 'function' | 'trigger' | 'type' | 'sequence' | 'extension' | 'event'; schema: string | null; name: string; about: string; definition: string }
export interface DbUser { name: string; host: string | null; can: string[] }
export interface DbStatus {
  version: string; uptime: number | null; connections: number | null; maxConnections: number | null; size: number | null; cacheHits: number | null
  running: { id: number; user: string | null; database: string | null; state: string; seconds: number; query: string; wait: string }[]
  settings: { name: string; value: string; about: string }[]
}
export type FilterOp = 'eq' | 'ne' | 'gt' | 'gte' | 'lt' | 'lte' | 'has' | 'starts' | 'in' | 'null' | 'set'
export interface RowFilter { column: string; op: FilterOp; value: string }
export interface MongoFound { documents: { id: string | null; json: string }[]; more: boolean; total?: number | null }
export type RedisReply = string | number | null | { error: string } | RedisReply[]
export interface RedisInfo { sections: Record<string, Record<string, string>>; keys: Record<string, number>; databases: number; slow: { id: number; at: number; us: number; command: string }[] }
export interface RedisKey { key: string; type: string; ttl: number }
export interface RedisValue { type: string; ttl: number; memory: number | null; encoding: string | null; length: number | null; text?: string; cut?: boolean; items?: [string, string][]; next?: { cursor?: string; offset?: number } | null }
export interface S3Object { key: string; size: number; modifiedAt: string | null; etag: string; storage: string | null }
export interface S3Head { type: string | null; size: number; modifiedAt: string | null; etag: string; cache: string | null; encoding: string | null; version: string | null; meta: Record<string, string> }
export interface DbRows { columns: DbColumn[]; rows: (string | null)[][]; total: number | null; approximate: boolean; cut: [number, number][] }
export interface DbQuery { results: DbResult[]; ms: number; error?: { message: string; code: string | number | null; position: number | null } }

/** Sets the helper up from anywhere. With its version: npm keeps older ones around, and `latest` may not be this one. */
export const installCommand = (options = '') => {
  const id = typeof chrome !== 'undefined' ? chrome.runtime?.id : undefined
  return `npx -y devflow-chrome-mcp@${helperVersion} install${options && ` ${options}`}${id && id !== RELEASE_ID ? ` --extension-id ${id}` : ''}`
}
const RELEASE_ID = 'kfdgjlelbchnjeakddeobnobocoologa' // follows from the key in scripts/extension-keys.mjs

export class DbError extends Error {
  constructor(message: string, readonly code: 'no-helper' | 'old-helper' | 'failed') { super(message) }
}

/** The connection details a request carries. */
export type Target = Pick<DbServer, 'engine' | 'host' | 'port' | 'user' | 'password' | 'database' | 'tls' | 'srv' | 'bucket' | 'readOnly' | 'container'>
export const wire = (s: Target): Target => ({ engine: s.engine, host: s.host, port: s.port, user: s.user, password: s.password, database: s.database, tls: s.tls, srv: s.srv, bucket: s.bucket, readOnly: s.readOnly, container: s.container })

/** One request to the helper, from any page: the databases' own, and those of project folders (core/local). */
export async function send<T>(request: Record<string, unknown> & { op: string }, fresh = false): Promise<T> {
  if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) throw new DbError('This works in the DevFlow extension.', 'no-helper')
  const answer = await chrome.runtime.sendMessage({ type: 'devflow:db', request, fresh }).catch((e: Error) => ({ ok: false, error: e.message }))
  if (!answer?.ok) throw new DbError(answer?.error ?? 'DevFlow’s background worker didn’t answer.', 'failed')
  if (answer.failure) throw new DbError(answer.failure.message, answer.failure.code)
  return answer.result as T
}

/** Work that takes as long as there is data: the helper starts it and is asked how it is doing until it ends. */
async function run<T>(request: Record<string, unknown> & { op: string }, say?: (step: string) => void): Promise<T> {
  const { job } = await send<{ job: string }>(request)
  for (let step = ''; ;) {
    const now = await send<{ step: string; done: boolean; result?: T; error?: string }>({ op: 'job', server: request.server, job, step })
    if (now.done) { if (now.error) throw new DbError(now.error, 'failed'); return now.result as T }
    if (now.step !== step) say?.(step = now.step)
  }
}
const PIECE = 8 * 1024 * 1024
export const base64 = (blob: Blob) => new Promise<string>((done, fail) => { const r = new FileReader(); r.onload = () => done(String(r.result).split(',')[1] ?? ''); r.onerror = () => fail(r.error); r.readAsDataURL(blob) })

export const db = {
  pickSqliteFile: () => send<{ path: string | null }>({ op: 'pickSqliteFile' }).then(r => r.path),
  /** Whether the helper is there and new enough. `fresh` connects to it again first (after it was installed or updated). */
  ping: (fresh = false) => send<{ version: string; engines: DbEngine[] }>({ op: 'ping' }, fresh),
  /** `docker`: whether Docker answers; `none` when it isn't here or that isn't known, and left out by an older helper. */
  discover: () => send<{ servers: FoundServer[]; docker?: DockerState }>({ op: 'discover' }),
  docker: (action: 'start' | 'stop' | 'restart', container: string) => send({ op: 'docker', action, container }),
  test: (s: Target) => send<{ version: string }>({ op: 'test', server: wire(s) }),
  databases: (s: DbServer) => send<{ databases: DbDatabase[] }>({ op: 'databases', server: wire(s) }).then(r => r.databases),
  tables: (s: DbServer, database: string) => send<{ tables: DbTable[] }>({ op: 'tables', server: wire(s), database }).then(r => r.tables),
  structure: (s: DbServer, database: string, t: TableRef) => send<DbStructure>({ op: 'structure', server: wire(s), database, ...t }),
  rows: (s: DbServer, database: string, t: TableRef, page: { limit: number; offset: number; sort: { column: string; direction: 'asc' | 'desc' } | null; estimate: number | null; filters?: RowFilter[]; whole?: boolean }) =>
    send<DbRows>({ op: 'rows', server: wire(s), database, ...t, ...page }),
  query: (s: DbServer, database: string | null, sql: string) => send<DbQuery>({ op: 'query', server: wire(s), database, sql }),
  insert: (s: DbServer, database: string, t: TableRef, values: Record<string, string | null>) => send<{ affected: number }>({ op: 'insert', server: wire(s), database, ...t, values }),
  update: (s: DbServer, database: string, t: TableRef, key: Record<string, string | null>, values: Record<string, string | null>) => send<{ affected: number }>({ op: 'update', server: wire(s), database, ...t, key, values }),
  delete: (s: DbServer, database: string, t: TableRef, keys: Record<string, string | null>[]) => send<{ affected: number }>({ op: 'delete', server: wire(s), database, ...t, keys }),
  createDatabase: (s: DbServer, name: string) => send({ op: 'createDatabase', server: wire(s), name }),
  dropDatabase: (s: DbServer, name: string) => send({ op: 'dropDatabase', server: wire(s), name }),
  dropTable: (s: DbServer, database: string, t: TableRef & { view: boolean }) => send({ op: 'dropTable', server: wire(s), database, ...t }),
  emptyTable: (s: DbServer, database: string, t: TableRef) => send({ op: 'emptyTable', server: wire(s), database, ...t }),
  insertMany: (s: DbServer, database: string, t: TableRef, columns: string[], rows: (string | null)[][]) => send<{ affected: number }>({ op: 'insertMany', server: wire(s), database, ...t, columns, rows }),
  schema: (s: DbServer, database: string) => send<{ tables: SchemaTable[] }>({ op: 'schema', server: wire(s), database }).then(r => r.tables),
  objects: (s: DbServer, database: string) => send<{ objects: DbObject[] }>({ op: 'objects', server: wire(s), database }).then(r => r.objects),
  definition: (s: DbServer, database: string, t: TableRef & { view?: boolean }) => send<{ sql: string }>({ op: 'definition', server: wire(s), database, ...t }).then(r => r.sql),
  users: (s: DbServer) => send<{ users: DbUser[] }>({ op: 'users', server: wire(s) }).then(r => r.users),
  status: (s: DbServer) => send<DbStatus>({ op: 'status', server: wire(s) }),
  kill: (s: DbServer, id: number, hard: boolean) => send({ op: 'kill', server: wire(s), id, hard }),
  /** A change to the schema or a user, as `{ action, … }` (admin.js in the helper); `previewChange` gives its SQL instead. */
  change: (s: DbServer, database: string | null, change: Change) => send({ op: 'change', server: wire(s), database, change }),
  previewChange: (s: DbServer, database: string | null, change: Change) => send<{ sql: string }>({ op: 'change', server: wire(s), database, change, preview: true }).then(r => r.sql),
  backup: (s: DbServer, database: string, what: { data: boolean; schema?: string | null; table?: string }) => run<{ file: string; size: number; left?: string }>({ op: 'startBackup', server: wire(s), database, ...what }),
  /** `replace` takes the place of everything there, which is first saved to `saved`. */
  async restore(s: DbServer, database: string, file: File, replace: boolean, say?: (step: string) => void) {
    const { upload } = await send<{ upload: string }>({ op: 'restoreStart', server: wire(s) })
    try {
      for (let at = 0; at < file.size; at += PIECE) {
        if (file.size > PIECE) say?.(`Reading the file… ${Math.floor(at / file.size * 100)}%`)
        await send({ op: 'restorePart', server: wire(s), upload, data: await base64(file.slice(at, at + PIECE)) })
      }
    } catch (e) { await send({ op: 'restoreStop', server: wire(s), upload }).catch(() => {}); throw e }
    return run<{ saved?: string }>({ op: 'startRestore', server: wire(s), database, upload, replace }, say)
  },
  cancel: (s: DbServer, database: string | null) => send<{ stopped: boolean }>({ op: 'cancel', server: wire(s), database }),
  documents: (s: DbServer, database: string, table: string, action: 'find' | 'insert' | 'replace' | 'delete' | 'aggregate', json: string, more: { offset?: number; documentId?: string; sort?: string; projection?: string } = {}) =>
    send<MongoFound>({ op: 'documents', server: wire(s), database, table, action, json, ...more }),
  manage: <T = object>(s: DbServer, database: string, action: string, more: { table?: string; name?: string; json?: string; unique?: boolean } = {}) => send<T>({ op: 'manage', server: wire(s), database, action, ...more }),
  disconnect: (s: DbServer) => send({ op: 'disconnect', server: wire(s) }),
}
export interface TableRef { schema: string | null; table: string }
export type Change = { action: string } & Record<string, unknown>

export const redis = {
  info: (s: DbServer) => send<RedisInfo>({ op: 'redis.info', server: wire(s) }),
  scan: (s: DbServer, database: number, page: { cursor?: string; match?: string; type?: string }) => send<{ cursor: string; keys: RedisKey[] }>({ op: 'redis.scan', server: wire(s), database, ...page }),
  value: (s: DbServer, database: number, key: string, next: { cursor?: string; offset?: number } = {}) => send<RedisValue>({ op: 'redis.value', server: wire(s), database, key, ...next }),
  run: (s: DbServer, database: number, commands: (string | number)[][]) => send<{ replies: RedisReply[] }>({ op: 'redis.commands', server: wire(s), database, commands }).then(r => r.replies),
}

const s3op = <T = object>(op: string) => (s: DbServer, bucket: string, more: Record<string, unknown> = {}) => send<T>({ op: `s3.${op}`, server: wire(s), bucket, ...more })
export const s3 = {
  buckets: (s: DbServer) => send<{ buckets: { name: string; createdAt: string | null }[] }>({ op: 's3.buckets', server: wire(s) }).then(r => r.buckets),
  createBucket: s3op('createBucket'), deleteBucket: s3op('deleteBucket'),
  list: s3op<{ folders: string[]; objects: S3Object[]; next: string | null }>('list'), usage: s3op<{ objects: number; size: number; more: boolean }>('usage'),
  head: s3op<S3Head>('head'), types: s3op<{ types: Record<string, string | null> }>('types'), read: s3op<{ type: string | null; data: string }>('read'), link: s3op<{ url: string }>('link'),
  put: s3op('put'), uploadStart: s3op<{ upload: string }>('uploadStart'), uploadPart: s3op<{ etag: string }>('uploadPart'), uploadEnd: s3op('uploadEnd'), uploadStop: s3op('uploadStop'),
  remove: s3op<{ deleted: number }>('delete'), copy: s3op<{ copied: number }>('copy'), access: s3op<{ open: boolean; custom: boolean }>('access'),
}

/* ── The servers this computer knows ── */

export const SERVERS_KEY = 'devflow_db_servers'

/** As stored: the password sealed (vault.ts). `sealed` stays on a server only while it can't be opened. */
type Stored = DbServer & { sealed?: string }
/** The key secrets are sealed with (vault.ts), from the helper. */
export const secretKey = () => vaultKey(() => send<{ key?: string }>({ op: 'secretKey' }).then(r => r.key ?? (() => { throw new DbError('The helper on this computer is too old to keep passwords safe. Restart the browser, or run its installer again.', 'old-helper') })()))
/** One change to the list at a time, whichever page makes it. */
const alone = <T>(work: () => Promise<T>): Promise<T> => (typeof navigator !== 'undefined' && navigator.locks ? navigator.locks.request(SERVERS_KEY, work) as Promise<T> : work())

async function open(): Promise<Stored[]> {
  const got = await chrome.storage.local.get(SERVERS_KEY), list = Array.isArray(got[SERVERS_KEY]) ? got[SERVERS_KEY] as Stored[] : []
  if (!list.some(s => s.sealed)) return list
  const key = await secretKey().catch(() => null)
  return Promise.all(list.map(async s => {
    if (!s.sealed) return s
    const password = key && await unseal(key, s.id, s.sealed).catch(() => null)
    if (password === null) return { ...s, password: '' }
    const { sealed: _, ...rest } = s
    return { ...rest, password }
  }))
}
/** Written with every password sealed. Without the key nothing new is written in the clear: it fails instead. */
async function store(servers: Stored[]) {
  const key = servers.some(s => s.password) ? await secretKey() : null
  await chrome.storage.local.set({ [SERVERS_KEY]: await Promise.all(servers.map(async s => (s.password ? { ...s, password: '', sealed: await seal(key!, s.id, s.password) } : s))) })
}

let cleaning: Promise<void> | null = null
/** Seals the passwords an earlier DevFlow left in the clear, and pushes the old text out of the browser's file, which keeps what was overwritten until it is rewritten. */
const clean = () => (cleaning ??= alone(async () => {
  const got = (await chrome.storage.local.get(SERVERS_KEY))[SERVERS_KEY] as Stored[] | undefined
  if (!got?.some(s => s.password)) return
  await store(await open())
  await flushStorage(SERVERS_KEY, async () => store(await open()))
}).catch(() => { cleaning = null }))

/** The saved servers at once, without their passwords: what a page can be drawn with while those are opened. */
export async function peekServers(): Promise<DbServer[]> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return []
  const got = (await chrome.storage.local.get(SERVERS_KEY))[SERVERS_KEY] as Stored[] | undefined
  return Array.isArray(got) ? got.map(({ sealed: _, ...s }) => ({ ...s, password: '' })) : []
}
export async function loadServers(): Promise<DbServer[]> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return []
  void clean()
  return open()
}

export const saveServer = (server: Omit<DbServer, 'id' | 'createdAt'> & { id?: string }): Promise<DbServer> => alone(async () => {
  const all = await open()
  const old = server.id ? all.find(s => s.id === server.id) : undefined
  const { sealed: _, ...given } = server as Stored
  // Its projects are chosen elsewhere (linkServers), maybe while this form was open.
  const saved: DbServer = { ...given, projects: old ? old.projects : given.projects, only: old ? old.only : given.only, id: old?.id ?? ulid(), createdAt: old?.createdAt ?? new Date().toISOString() }
  // Left empty because it couldn't be opened, not because it was cleared.
  const kept: Stored = old?.sealed && !saved.password ? { ...saved, sealed: old.sealed } : saved
  await store(old ? all.map(s => (s.id === saved.id ? kept : s)) : [...all, kept])
  return saved
})
/** Several at once, as one write: two writes side by side would each lose the other's. */
export const saveServers = (added: Omit<DbServer, 'id' | 'createdAt'>[], changed: DbServer[]) => alone(async () => {
  const all = await open(), createdAt = new Date().toISOString()
  // Another tab may have scanned too and added the same ones first.
  const fresh = added.filter(a => !all.some(s => isFound(s, a)))
  const next = (s: Stored): Stored => { const c = changed.find(x => x.id === s.id); if (!c) return s; const { sealed, ...rest } = c as Stored; const kept = sealed && !rest.password ? c : rest; return { ...kept, projects: s.projects, only: s.only } }
  await store([...all.map(next), ...fresh.map(a => ({ ...a, id: ulid(), createdAt }))])
  return fresh.length
})

export interface Link { server: string; project: string; /** Only these of its databases; `[]` forgets the choice. Left out, what was chosen before stays. */ databases?: string[] }
/** Puts connections in projects and takes them out. As stored, so this needs no key. */
export const linkServers = (link: Link[], unlink: Link[]) => alone(async () => {
  const all = ((await chrome.storage.local.get(SERVERS_KEY))[SERVERS_KEY] ?? []) as Stored[]
  // What was taken out by hand stays out: said first, or a scan going on now could put it back.
  const keys = (list: Link[]) => list.flatMap(l => { const s = all.find(s => s.id === l.server); return s?.container ? [apartKey(s, l.project)] : [] }), out = keys(unlink), into = keys(link)
  if (out.length || into.length) { const { apart = [] } = await loadScan(), next = [...new Set([...apart, ...out])].filter(k => !into.includes(k)); if (next.join() !== apart.join()) await setScan({ apart: next }) }
  await chrome.storage.local.set({ [SERVERS_KEY]: all.map(s => {
    const own = (list: typeof link) => list.filter(l => l.server === s.id).map(l => l.project), out = own(unlink), into = own(link)
    if (!out.length && !into.length) return s
    const only = { ...s.only }
    for (const l of link) if (l.server === s.id && l.databases) only[l.project] = l.databases
    for (const p of Object.keys(only)) if (out.includes(p) || !only[p].length) delete only[p]
    const { only: _, ...rest } = s
    return { ...rest, projects: [...new Set([...(s.projects ?? []), ...into])].filter(p => !out.includes(p)), ...(Object.keys(only).length ? { only } : {}) }
  }) })
})

export const removeServer = (id: string) => alone(async () => {
  // Taken out as it is stored: this needs no key.
  const all = ((await chrome.storage.local.get(SERVERS_KEY))[SERVERS_KEY] ?? []) as Stored[], gone = all.find(s => s.id === id)
  // What was removed by hand stays removed: the scan doesn't bring it back. Said first, or a scan going on now could.
  if (gone && gone.source !== 'manual') await setScan({ ignored: [...new Set([...(await loadScan()).ignored, placeKey(gone)])] })
  await chrome.storage.local.set({ [SERVERS_KEY]: all.filter(s => s.id !== id) })
})

/** The same server: same engine family at the same address. */
const place = (host: string) => (['127.0.0.1', 'localhost', '::1', '0.0.0.0'].includes(host.trim().toLowerCase()) ? 'here' : host.trim().toLowerCase())
export const sameServer = (a: { engine: DbEngine; host: string; port: number | null }, b: { engine: DbEngine; host: string; port: number | null }) =>
  a.port === b.port && (a.engine === b.engine || [a.engine, b.engine].every(e => ['mysql','mariadb'].includes(e))) && place(a.host) === place(b.host)

/* ── The scan ── */

export const SCAN_KEY = 'devflow_db_scan'
export interface ScanSettings { /** Connect what is found without asking. */ auto: boolean; /** Removed by hand, so not added again (placeKey). */ ignored: string[]; /** Taken out of a project by hand, so not put back (apartKey). */ apart?: string[] }
export async function loadScan(): Promise<ScanSettings> {
  const base = { auto: true, ignored: [] }
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return base
  return { ...base, ...((await chrome.storage.local.get(SCAN_KEY))[SCAN_KEY] as Partial<ScanSettings> | undefined) }
}
export const setScan = async (change: Partial<ScanSettings>) => chrome.storage.local.set({ [SCAN_KEY]: { ...(await loadScan()), ...change } })

type Placed = { engine: DbEngine; host: string; port: number | null; container?: string | null }
/** What the same thing is known by between scans: a container keeps its name when its port changes. */
export const placeKey = (s: Placed) => (s.container ? `container:${s.container}` : `${ENGINES[s.engine].kind}:${place(s.host)}:${s.port}`)
/** Whether a saved connection is this found one. */
export const isFound = (s: Placed, f: Placed) => (s.container && f.container ? s.container === f.container : sameServer(s, f))

const apartKey = (s: Placed, project: string) => `${project}|${placeKey(s)}`

/** The projects a folder belongs to: those linked to it or to a folder around it, and only the nearest of these. */
export function projectsAt(dir: string, folders: Record<string, string>): string[] {
  const holds = Object.entries(folders).filter(([, f]) => dir === f || dir.startsWith(f) && /^[\\/]/.test(dir.slice(f.length))), near = Math.max(...holds.map(([, f]) => f.length))
  return holds.filter(([, f]) => f.length === near).map(([id]) => id)
}
/** Which saved connections go in which projects: those of a running container whose Compose file is in the project's folder. */
export function linkFound(servers: DbServer[], found: FoundServer[], folders: Record<string, string>, scan: ScanSettings): Link[] {
  if (!scan.auto) return []
  return found.flatMap(f => {
    const s = f.dir && f.running ? servers.find(s => isFound(s, f)) : undefined
    return s ? projectsAt(f.dir!, folders).filter(p => !s.projects?.includes(p) && !scan.apart?.includes(apartKey(s, p))).map(project => ({ server: s.id, project })) : []
  })
}

export const fromFound = (f: FoundServer): Omit<DbServer, 'id' | 'createdAt'> => ({
  name: f.label, engine: f.engine, host: f.host, port: f.port ?? ENGINES[f.engine].port, user: f.user ?? ENGINES[f.engine].user,
  password: f.password ?? '', database: f.database ?? '', source: f.source, container: f.container ?? null,
})

/**
 * What a scan changes in the saved connections: what is running and new is added, and one the scan added follows its
 * container to a new port or password. Something on a port has no known sign-in, so it is only added once `opens` says
 * the usual one works.
 */
export async function connectFound(servers: DbServer[], found: FoundServer[], scan: ScanSettings, opens: (s: Omit<DbServer, 'id' | 'createdAt'>) => Promise<boolean>) {
  const added: Omit<DbServer, 'id' | 'createdAt'>[] = [], moved: DbServer[] = []
  for (const f of found) {
    if (!f.port || !f.running) continue
    const saved = servers.find(s => isFound(s, f)), now = fromFound(f)
    if (saved) {
      if (saved.auto && (['host', 'port', 'user', 'password'] as const).some(k => saved[k] !== now[k])) moved.push({ ...saved, host: now.host, port: now.port, user: now.user, password: now.password })
    } else if (scan.auto && !scan.ignored.includes(placeKey(f)) && (f.source === 'docker' || await opens(now))) added.push({ ...now, auto: true })
  }
  return { added, moved }
}

export const engineLabel = (e: DbEngine) => ENGINES[e]?.label ?? e
