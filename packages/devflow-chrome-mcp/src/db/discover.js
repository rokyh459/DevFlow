import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import net from 'node:net'
import path from 'node:path'

/**
 * Finds the database servers on this computer: running Docker containers of a known image (with the credentials
 * their environment sets), WampServer's MySQL and MariaDB, and anything answering on the usual ports. Each server
 * once, by port: { engine, host, port, version, label, source, container?, running, user?, password?, database? }.
 */

const PORTS = [3306, 3307, 3308, 3309, 5432, 5433, 5434, 5435]
const IMAGES = [
  { re: /mariadb/i, engine: 'mariadb', inner: 3306 },
  { re: /mysql|percona/i, engine: 'mysql', inner: 3306 },
  { re: /postgres|postgis|timescale|pgvector|supabase\/postgres/i, engine: 'postgres', inner: 5432 },
]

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

async function dockerServers() {
  const list = await run('docker', ['ps', '-a', '--format', '{{.ID}}'])
  if (!list?.trim()) return []
  const inspected = await run('docker', ['inspect', ...list.trim().split(/\s+/)])
  if (!inspected) return []
  let containers = []
  try { containers = JSON.parse(inspected) } catch { return [] }
  const found = []
  for (const c of containers) {
    const image = c.Config?.Image ?? ''
    const kind = IMAGES.find(k => k.re.test(image))
    if (!kind) continue
    const env = Object.fromEntries((c.Config?.Env ?? []).map(e => { const i = e.indexOf('='); return [e.slice(0, i), e.slice(i + 1)] }))
    const running = !!c.State?.Running
    // The published port: from the running bindings, or from the configuration while it is stopped.
    const bindings = c.NetworkSettings?.Ports?.[`${kind.inner}/tcp`] ?? c.HostConfig?.PortBindings?.[`${kind.inner}/tcp`] ?? []
    const port = Number(bindings.find(b => b.HostPort)?.HostPort) || null
    const name = (c.Name ?? '').replace(/^\//, '')
    const tag = image.includes(':') ? image.split(':').pop() : null
    const creds = kind.engine === 'postgres'
      ? { user: env.POSTGRES_USER || 'postgres', password: env.POSTGRES_PASSWORD ?? '', database: env.POSTGRES_DB || env.POSTGRES_USER || 'postgres' }
      : env.MYSQL_USER && !env.MYSQL_ROOT_PASSWORD && !env.MARIADB_ROOT_PASSWORD
        ? { user: env.MYSQL_USER, password: env.MYSQL_PASSWORD ?? '', database: env.MYSQL_DATABASE ?? '' }
        : { user: 'root', password: env.MYSQL_ROOT_PASSWORD ?? env.MARIADB_ROOT_PASSWORD ?? '', database: env.MYSQL_DATABASE ?? env.MARIADB_DATABASE ?? '' }
    found.push({
      engine: kind.engine, host: '127.0.0.1', port, version: tag && /\d/.test(tag) ? tag : null, label: name, source: 'docker',
      container: name, image, running, ...creds,
    })
  }
  return found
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

const NAMES = { mysql: 'MySQL', mariadb: 'MariaDB', postgres: 'PostgreSQL' }

export async function discover() {
  const [docker, answers] = await Promise.all([dockerServers(), Promise.all(PORTS.map(async port => [port, await probe(port)]))])
  const wamp = wampServers()
  const live = new Map(answers.filter(([, a]) => a))
  const servers = []
  const seen = new Set()
  for (const d of docker) {
    const answer = d.port ? live.get(d.port) : null
    servers.push({ ...d, running: d.running && (!d.port || !!answer), version: d.version ?? answer?.version ?? null })
    if (d.port && d.running) seen.add(d.port)
  }
  for (const w of wamp) {
    if (seen.has(w.port)) continue
    const answer = live.get(w.port)
    servers.push({ ...w, engine: answer?.engine ?? w.engine, running: !!answer })
    seen.add(w.port)
  }
  for (const [port, answer] of live) {
    if (seen.has(port)) continue
    servers.push({ engine: answer.engine, host: '127.0.0.1', port, version: answer.version, label: `${NAMES[answer.engine]} on port ${port}`, source: 'port', running: true, user: answer.engine === 'postgres' ? 'postgres' : 'root', password: '', database: '' })
  }
  return servers
}

/** Starts, stops or restarts a container DevFlow found. */
export async function docker(action, container) {
  if (!['start', 'stop', 'restart'].includes(action)) throw new Error(`Unknown Docker action ${action}.`)
  if (!/^[\w.-]+$/.test(container)) throw new Error('That is not a container name.')
  const out = await run('docker', [action, container], 60_000)
  if (out === null) throw new Error(`Docker could not ${action} ${container}. Is Docker running?`)
  return { container, action }
}
