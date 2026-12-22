import { ENGINES, type DbEngine, type DbServer } from './client'

/** Connection details as the other ways people write them: a URL, the lines of an .env file, a command for a terminal. */

type Details = Pick<DbServer, 'engine' | 'host' | 'port' | 'user' | 'password' | 'database' | 'tls' | 'srv' | 'bucket'>

const SCHEMES: Record<string, DbEngine> = {
  postgres: 'postgres', postgresql: 'postgres', mysql: 'mysql', mysql2: 'mysql', mariadb: 'mariadb', mongodb: 'mongodb', 'mongodb+srv': 'mongodb',
  redis: 'redis', rediss: 'redis', valkey: 'redis', valkeys: 'redis', http: 's3', https: 's3',
}
const part = (s: string) => { try { return decodeURIComponent(s) } catch { return s } }

/** What a pasted connection URL says; null when it isn't one DevFlow knows. */
export function parseUrl(text: string): Details | null {
  // Also a line of an .env file: DATABASE_URL="postgres://…"
  const m = /([a-z][a-z\d+]*):\/\/(?:([^:@/\s]*)(?::([^@/\s]*))?@)?(\[[^\]]+\]|[^:/?#\s"',]+)(?::(\d+))?(?:\/([^?#\s"']*))?(?:\?([^#\s"']*))?/i.exec(text.trim())
  const engine = m && SCHEMES[m[1].toLowerCase()]
  if (!m || !engine) return null
  const scheme = m[1].toLowerCase(), query = new URLSearchParams(m[7] ?? ''), srv = scheme === 'mongodb+srv'
  const mode = query.get('sslmode') ?? query.get('ssl-mode') ?? ''
  const tls = /^verify/i.test(mode) || scheme === 'https' ? 'verify' : srv || ['rediss', 'valkeys'].includes(scheme) || /^require/i.test(mode) || ['true', '1'].includes(query.get('ssl') ?? query.get('tls') ?? '') ? 'require' : ''
  const path = part(m[6] ?? '').replace(/\/$/, '')
  return {
    engine, host: m[4].replace(/^\[|\]$/g, ''), port: Number(m[5]) || (engine === 's3' ? (scheme === 'https' ? 443 : 80) : ENGINES[engine].port),
    user: part(m[2] ?? ''), password: part(m[3] ?? ''),
    database: engine === 's3' ? 'us-east-1' : engine === 'mongodb' ? query.get('authSource') ?? '' : engine === 'redis' ? '' : path,
    tls, ...(srv ? { srv } : {}), ...(engine === 's3' && path ? { bucket: path.split('/')[0] } : {}),
  }
}

export const endpoint = (s: Pick<DbServer, 'host' | 'port' | 'tls'>) => `${s.tls ? 'https' : 'http'}://${s.host}${s.port && s.port !== (s.tls ? 443 : 80) ? `:${s.port}` : ''}`

/** The URL an app connects with. `database` is the one open now, when there is one. */
export function connectionUrl(s: Details, database?: string | null): string {
  if (s.engine === 'sqlite') return `file:${s.host}`
  if (s.engine === 's3') return endpoint(s)
  const signIn = s.user || s.password ? `${encodeURIComponent(s.user)}${s.password ? `:${encodeURIComponent(s.password)}` : ''}@` : ''
  const at = `${signIn}${s.host.includes(':') ? `[${s.host}]` : s.host}${s.srv ? '' : `:${s.port}`}`
  const db = encodeURIComponent(database ?? (s.engine === 'mongodb' ? '' : s.database))
  if (s.engine === 'redis') return `redis${s.tls ? 's' : ''}://${at}/${database || 0}`
  if (s.engine === 'mongodb') {
    const q = [s.user && `authSource=${encodeURIComponent(s.database || 'admin')}`, s.tls && !s.srv && 'tls=true'].filter(Boolean).join('&')
    return `mongodb${s.srv ? '+srv' : ''}://${at}/${db}${q ? `?${q}` : ''}`
  }
  const ssl = s.tls ? (s.engine === 'postgres' ? `?sslmode=${s.tls === 'verify' ? 'verify-full' : 'require'}` : '?ssl=true') : ''
  return `${s.engine === 'postgres' ? 'postgresql' : 'mysql'}://${at}/${db}${ssl}`
}

const quoted = (v: string) => (/^[\w./:@%+-]*$/.test(v) ? v : `"${v.replace(/(["\\$`])/g, '\\$1')}"`)
/** The lines of an .env file. */
export function envLines(s: Details, database?: string | null): string {
  if (s.engine === 's3') return [`S3_ENDPOINT=${endpoint(s)}`, `S3_REGION=${s.database || 'us-east-1'}`, `S3_ACCESS_KEY_ID=${quoted(s.user)}`, `S3_SECRET_ACCESS_KEY=${quoted(s.password)}`, ...(s.bucket || database ? [`S3_BUCKET=${s.bucket || database}`] : [])].join('\n')
  return `${s.engine === 'redis' ? 'REDIS_URL' : s.engine === 'mongodb' ? 'MONGODB_URI' : 'DATABASE_URL'}=${quoted(connectionUrl(s, database))}`
}

const sh = (v: string) => (/^[\w./:@%+=,-]+$/.test(v) ? v : `'${v.replace(/'/g, `'\\''`)}'`)
/** The command that opens it in a terminal. */
export function terminalCommand(s: Details, database?: string | null): string {
  const db = database || s.database
  if (s.engine === 'sqlite') return `sqlite3 ${sh(s.host)}`
  if (s.engine === 'postgres') return `psql ${sh(connectionUrl(s, database))}`
  if (s.engine === 'mongodb') return `mongosh ${sh(connectionUrl(s, database))}`
  if (s.engine === 'redis') return `redis-cli -u ${sh(connectionUrl(s, database))}`
  if (s.engine === 's3') return `AWS_ACCESS_KEY_ID=${sh(s.user)} AWS_SECRET_ACCESS_KEY=${sh(s.password)} aws s3 ls --endpoint-url ${endpoint(s)} --region ${s.database || 'us-east-1'}`
  return `MYSQL_PWD=${sh(s.password)} mysql -h ${sh(s.host)} -P ${s.port} -u ${sh(s.user)}${db ? ` ${sh(db)}` : ''}`
}
