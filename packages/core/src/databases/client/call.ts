import { version as helperVersion } from '../../../../devflow-chrome-mcp/package.json'
import type { DbServer, DbEngine, FoundServer, DockerState, DbDatabase, DbTable, DbStructure, RowFilter, DbRows, DbQuery, SchemaTable, DbObject, DbUser, DbStatus, MongoFound, RedisInfo, RedisKey, RedisValue, RedisReply, S3Object, S3Head } from './types'

/** Sets the helper up from anywhere. With its version: npm keeps older ones around, and `latest` may not be this one. So publish it to npm before a build that names it goes out. */
export const installCommand = (options = '') => {
  const id = typeof chrome !== 'undefined' ? chrome.runtime?.id : undefined
  return `npx -y devflow-chrome-mcp@${helperVersion} install${options && ` ${options}`}${id && id !== RELEASE_ID ? ` --extension-id ${id}` : ''}`
}
const RELEASE_ID = 'kfdgjlelbchnjeakddeobnobocoologa' // follows from the key in scripts/lib/extension-keys.mjs

export class DbError extends Error {
  constructor(message: string, readonly code: 'no-helper' | 'old-helper' | 'failed') { super(message) }
}

/** The connection details a request carries. */
export type Target = Pick<DbServer, 'engine' | 'host' | 'port' | 'user' | 'password' | 'database' | 'tls' | 'srv' | 'bucket' | 'readOnly' | 'container'>
export const wire = (s: Target): Target => ({ engine: s.engine, host: s.host, port: s.port, user: s.user, password: s.password, database: s.database, tls: s.tls, srv: s.srv, bucket: s.bucket, readOnly: s.readOnly, container: s.container })

type Request = Record<string, unknown> & { op: string }
let direct: ((request: Request, fresh: boolean) => Promise<unknown>) | null = null
/** The background worker holds the connection to the helper, and Chrome never delivers a message to whoever sent it: there, requests go straight to it. */
export const askHelperWith = (ask: typeof direct) => { direct = ask }

/** One request to the helper, from any page or the worker: the databases' own, and those of project folders (core/local). */
export async function send<T>(request: Request, fresh = false): Promise<T> {
  if (direct) {
    try { return await direct(request, fresh) as T } catch (e) { throw new DbError((e as Error).message, (e as Partial<DbError>).code ?? 'failed') }
  }
  if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) throw new DbError('This works in the DevFlow extension.', 'no-helper')
  const answer = await chrome.runtime.sendMessage({ type: 'devflow:db', request, fresh }).catch((e: Error) => ({ ok: false, error: e.message }))
  if (!answer?.ok) throw new DbError(answer?.error ?? 'DevFlow’s background worker didn’t answer.', 'failed')
  if (answer.failure) throw new DbError(answer.failure.message, answer.failure.code)
  return answer.result as T
}

/** Work that takes as long as there is data: the helper starts it and is asked how it is doing until it ends. */
async function run<T>(request: Request, say?: (step: string) => void): Promise<T> {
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
