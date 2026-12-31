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
  /** By project id: the databases it uses of this server. Without an entry it uses the whole server,
   *  or, of one with several databases, has still to say which (`unchosen`). */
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
