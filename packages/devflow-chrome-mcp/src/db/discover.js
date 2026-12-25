import { execFile } from 'node:child_process'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import net from 'node:net'
import path from 'node:path'

/**
 * Finds the databases, caches and object storage on this computer: Docker (or Podman) containers of a known image, with
 * the credentials their environment or command sets; WampServer's MySQL and MariaDB; and anything answering on the usual
 * ports. Each once, by port: { engine, host, port, version, label, source, container?, running, user?, password?, database? }.
 */

const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i)
const PORTS = { mysql: range(3306, 3312), postgres: range(5432, 5445), redis: range(6379, 6390), mongodb: range(27017, 27020), s3: [9000, 9002, 9010, 9100, 3900, 4566, 8333] }
/** Tools that come with a server but aren't one: their images carry its name. */
const NOT_SERVERS = /exporter|admin|adminer|bouncer|backup|commander|insight|express|client|console|operator|postgrest|sentinel|\/mc(?::|$)/i
const IMAGES = [
  { re: /mariadb/i, engine: 'mariadb', inner: 3306 },
  { re: /mysql|percona/i, engine: 'mysql', inner: 3306 },
  { re: /postgres|postgis|timescale|pgvector|supabase\/postgres/i, engine: 'postgres', inner: 5432 },
  { re: /mongo/i, engine: 'mongodb', inner: 27017 },
  { re: /redis|valkey|keydb|dragonfly/i, engine: 'redis', inner: 6379 },
  { re: /minio|rustfs/i, engine: 's3', inner: 9000 },
  { re: /localstack/i, engine: 's3', inner: 4566 },
]
export const imageKind = image => (NOT_SERVERS.test(image) ? undefined : IMAGES.find(k => k.re.test(image)))

/** The sign-in a container was started with. */
export function credentials(engine, env, command = '') {
  if (engine === 'postgres') return { user: env.POSTGRES_USER || 'postgres', password: env.POSTGRES_PASSWORD ?? '', database: env.POSTGRES_DB || env.POSTGRES_USER || 'postgres' }
  if (engine === 'mongodb') return { user: env.MONGO_INITDB_ROOT_USERNAME ?? '', password: env.MONGO_INITDB_ROOT_PASSWORD ?? '', database: '' }
  if (engine === 'redis') {
    const given = /--requirepass[\s=]+(["']?)([^\s"']+)\1/.exec(`${command} ${env.REDIS_ARGS ?? ''}`)?.[2] ?? ''
    const variable = /^\$\{?(\w+)/.exec(given)?.[1]
    return { user: '', password: (variable ? env[variable] : given) || env.REDIS_PASSWORD || env.VALKEY_PASSWORD || '', database: '' }
  }
  if (engine === 's3') {
    const fallback = 'RUSTFS_VOLUMES' in env || 'RUSTFS_ACCESS_KEY' in env ? 'rustfsadmin' : 'LOCALSTACK_BUILD_VERSION' in env ? 'test' : 'minioadmin'
    return { user: env.MINIO_ROOT_USER || env.RUSTFS_ACCESS_KEY || env.MINIO_ACCESS_KEY || fallback, password: env.MINIO_ROOT_PASSWORD || env.RUSTFS_SECRET_KEY || env.MINIO_SECRET_KEY || fallback, database: env.MINIO_REGION || env.RUSTFS_REGION || env.MINIO_SITE_REGION || 'us-east-1' }
  }
  const root = env.MYSQL_ROOT_PASSWORD ?? env.MARIADB_ROOT_PASSWORD
  const user = env.MYSQL_USER ?? env.MARIADB_USER
  return user && root === undefined
    ? { user, password: env.MYSQL_PASSWORD ?? env.MARIADB_PASSWORD ?? '', database: env.MYSQL_DATABASE ?? env.MARIADB_DATABASE ?? '' }
    : { user: 'root', password: root ?? '', database: env.MYSQL_DATABASE ?? env.MARIADB_DATABASE ?? '' }
}

const run = (cmd, args, ms = 5000) => new Promise(resolve => {
  execFile(cmd, args, { timeout: ms, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (error, stdout) => resolve(error ? null : stdout))
})

/** What answers on a port: MySQL greets first; PostgreSQL answers an SSL request with S or N. */
export function probe(port, host = '127.0.0.1', ms = 900) {
  return new Promise(resolve => {
    const socket = net.createConnection({ host, port })
    let data = Buffer.alloc(0), asked = false, done = false
    const finish = value => { if (done) return; done = true; clearTimeout(timer); clearTimeout(quiet); socket.destroy(); resolve(value) }
    const timer = setTimeout(() => finish(null), ms)
    let quiet
    socket.on('connect', () => {
      quiet = setTimeout(() => { // said nothing: maybe PostgreSQL, which waits for the client
        asked = true
        socket.write(Buffer.from([0, 0, 0, 8, 0x04, 0xd2, 0x16, 0x2f]))
      }, 250)
    })
    socket.on('data', chunk => {
      data = Buffer.concat([data, chunk])
      if (asked) return finish(data.length === 1 && (data[0] === 0x53 || data[0] === 0x4e) ? { engine: 'postgres', version: null } : null)
      if (data.length < 5) return
      const length = data.readUIntLE(0, 3)
      if (data.length < 4 + length) return
      const body = data.subarray(4, 4 + length)
      if (body[0] === 10) {
        const version = body.subarray(1, body.indexOf(0, 1)).toString()
        return finish({ engine: /mariadb/i.test(version) ? 'mariadb' : 'mysql', version: version.replace(/^5\.5\.5-/, '').replace(/-MariaDB.*$/i, '') })
      }
      // An error greeting ("Host … is not allowed") is still MySQL.
      if (body[0] === 0xff) return finish({ engine: 'mysql', version: null })
      finish(null)
    })
    socket.on('error', () => finish(null))
  })
}

/** Says `hello` and gives what comes back, once `done` is happy with it or time is up. */
function ask(port, hello, done, ms = 700) {
  return new Promise(resolve => {
    const socket = net.createConnection({ host: '127.0.0.1', port })
    let data = Buffer.alloc(0)
    const finish = () => { clearTimeout(timer); socket.destroy(); resolve(data) }
    const timer = setTimeout(finish, ms)
    socket.on('connect', () => socket.write(hello))
    socket.on('data', chunk => { data = Buffer.concat([data, chunk]); if (done(data) || data.length > 65_536) finish() })
    socket.on('error', finish)
    socket.on('end', finish)
  })
}
/** MongoDB's OP_MSG with { hello: 1, $db: 'admin' }. */
const MONGO_HELLO = (() => {
  const body = Buffer.concat([Buffer.from([0x10]), Buffer.from('hello\0'), Buffer.from([1, 0, 0, 0, 0x02]), Buffer.from('$db\0'), Buffer.from([6, 0, 0, 0]), Buffer.from('admin\0'), Buffer.from([0])])
  const doc = Buffer.alloc(4); doc.writeInt32LE(body.length + 4)
  const head = Buffer.alloc(21); head.writeInt32LE(21 + 4 + body.length, 0); head.writeInt32LE(1, 4); head.writeInt32LE(2013, 12)
  return Buffer.concat([head, doc, body])
})()

/** What answers on a port where `engine` is expected, asked in that engine's own words. */
export async function answers(engine, port) {
  if (engine === 'mysql' || engine === 'postgres') return probe(port)
  if (engine === 'redis') {
    const said = (await ask(port, 'PING\r\n', d => d.includes('\r\n'))).toString()
    return /^(\+PONG|-NOAUTH|-DENIED)/.test(said) ? { engine, version: null, locked: !said.startsWith('+') } : null
  }
  if (engine === 'mongodb') {
    const said = (await ask(port, MONGO_HELLO, d => d.includes('maxWireVersion'))).toString('latin1')
    return said.includes('maxWireVersion') ? { engine, version: null } : null
  }
  const said = (await ask(port, `GET / HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nConnection: close\r\n\r\n`, d => d.includes('</Error>'))).toString()
  return /<Error>[\s\S]*<Code>|^server: (minio|rustfs)/im.test(said) ? { engine, version: null } : null
}

/**
 * Whether Docker answers, from how `docker ps` ended: `on`, `off` (installed, but its service isn't running), or `none`
 * (not installed, not allowed, or too slow to say).
 */
export function dockerState(error, stderr = '') {
  if (!error) return 'on'
  return !/permission denied/i.test(stderr) && /daemon|error during connect|connection refused/i.test(stderr) ? 'off' : 'none'
}
const askDocker = () => new Promise(resolve => {
  execFile('docker', ['ps', '-q'], { timeout: 5000, windowsHide: true }, (error, _, stderr) => resolve(dockerState(error, stderr)))
})

/** Docker's command line, or Podman's, which takes the same words. */
let cli = 'docker'
async function containers() {
  for (const command of ['docker', 'podman']) {
    const list = await run(command, ['ps', '-a', '--format', '{{.ID}}'])
    if (list === null) continue
    cli = command
    if (!list.trim()) continue
    const inspected = await run(command, ['inspect', ...list.trim().split(/\s+/)])
    try { return JSON.parse(inspected) } catch { return [] }
  }
  return []
}

/** The folder of the Compose file that made it, by its real name, as linked folders are. */
const folderOf = c => { const dir = c.Config?.Labels?.['com.docker.compose.project.working_dir']; if (!dir) return null; try { return realpathSync(dir) } catch { return dir } }

export function fromContainer(c, platform = process.platform) {
  const image = c.Config?.Image ?? ''
  const kind = imageKind(image)
  if (!kind) return null
  const env = Object.fromEntries((c.Config?.Env ?? []).map(e => { const i = e.indexOf('='); return [e.slice(0, i), e.slice(i + 1)] }))
  const running = !!c.State?.Running
  // The published port: from the running bindings, or from the configuration while it is stopped.
  const bindings = c.NetworkSettings?.Ports?.[`${kind.inner}/tcp`] ?? c.HostConfig?.PortBindings?.[`${kind.inner}/tcp`] ?? []
  const published = Number(bindings.find(b => b.HostPort)?.HostPort) || null
  // On Linux a container's own address can be reached from the computer, so one that publishes nothing works too.
  const inside = !published && running && platform === 'linux' ? Object.values(c.NetworkSettings?.Networks ?? {}).map(n => n.IPAddress).find(Boolean) : null
  const tag = image.includes(':') ? image.split(':').pop() : null
  const name = (c.Name ?? '').replace(/^\//, '')
  return {
    engine: kind.engine, host: inside || '127.0.0.1', port: published ?? (inside ? kind.inner : null), version: tag && /^\D{0,3}\d/.test(tag) ? tag : null, label: name, source: 'docker',
    container: name, project: c.Config?.Labels?.['com.docker.compose.project'] ?? null, dir: folderOf(c), image, running, ...credentials(kind.engine, env, [...[c.Config?.Entrypoint ?? []].flat(), ...[c.Config?.Cmd ?? []].flat()].join(' ')),
  }
}

async function dockerServers() {
  return (await containers()).map(c => fromContainer(c)).filter(Boolean)
}

/** WampServer keeps its versions and ports in wampmanager.conf, on whichever drive it is installed. */
function wampServers() {
  if (process.platform !== 'win32') return []
  const found = []
  for (const drive of 'CDEFGH') {
    for (const folder of ['wamp64', 'wamp']) {
      const conf = path.join(`${drive}:\\`, folder, 'wampmanager.conf')
      if (!existsSync(conf)) continue
      let text = ''
      try { text = readFileSync(conf, 'utf8') } catch { continue }
      const get = key => new RegExp(`^\\s*${key}\\s*=\\s*"([^"]*)"`, 'm').exec(text)?.[1]
      if (get('SupportMySQL') !== 'off' && get('mysqlVersion')) found.push({ engine: 'mysql', port: Number(get('mysqlPortUsed') ?? 3306), version: get('mysqlVersion'), label: `WampServer MySQL ${get('mysqlVersion')}` })
      if (get('SupportMariaDB') !== 'off' && get('mariadbVersion')) found.push({ engine: 'mariadb', port: Number(get('mariaPortUsed') ?? 3307), version: get('mariadbVersion'), label: `WampServer MariaDB ${get('mariadbVersion')}` })
      return found.map(f => ({ ...f, host: '127.0.0.1', source: 'wamp', user: 'root', password: '', database: '' }))
    }
  }
  return found
}

const NAMES = { mysql: 'MySQL', mariadb: 'MariaDB', postgres: 'PostgreSQL', mongodb: 'MongoDB', redis: 'Redis', s3: 'Object storage' }
const DEFAULTS = {
  mysql: { user: 'root', password: '', database: '' }, mariadb: { user: 'root', password: '', database: '' }, postgres: { user: 'postgres', password: '', database: '' },
  mongodb: { user: '', password: '', database: '' }, redis: { user: '', password: '', database: '' }, s3: { user: '', password: '', database: 'us-east-1' },
}

export async function discover() {
  const [docker, state, found] = await Promise.all([
    dockerServers(), askDocker(),
    Promise.all(Object.entries(PORTS).flatMap(([engine, ports]) => ports.map(async port => [port, await answers(engine, port)]))),
  ])
  const wamp = wampServers()
  const live = new Map(found.filter(([, a]) => a))
  const servers = []
  const seen = new Set()
  for (const d of docker) {
    servers.push({ ...d, version: d.version ?? (d.port ? live.get(d.port)?.version : null) ?? null })
    if (d.port && d.running && d.host === '127.0.0.1') seen.add(d.port)
  }
  for (const w of wamp) {
    if (seen.has(w.port)) continue
    const answer = live.get(w.port)
    servers.push({ ...w, engine: answer?.engine ?? w.engine, running: !!answer })
    seen.add(w.port)
  }
  for (const [port, answer] of live) {
    if (seen.has(port)) continue
    servers.push({ engine: answer.engine, host: '127.0.0.1', port, version: answer.version, label: `${NAMES[answer.engine]} on port ${port}`, source: 'port', running: true, ...DEFAULTS[answer.engine] })
  }
  return { servers, docker: state }
}

/** Runs a program in a container, for tools that are only there (pg_dump, mysql). */
export const containerCli = () => cli

/** Starts, stops or restarts a container DevFlow found. */
export async function docker(action, container) {
  if (!['start', 'stop', 'restart'].includes(action)) throw new Error(`Unknown Docker action ${action}.`)
  if (!/^[\w.-]+$/.test(container)) throw new Error('That is not a container name.')
  const out = await run(cli, [action, container], 60_000)
  if (out === null) throw new Error(`Docker could not ${action} ${container}. Is Docker running?`)
  return { container, action }
}
