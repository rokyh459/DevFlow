import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readdirSync, readSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { home } from '../paths.js'

/**
 * A project's services: the scripts of its package.json files, and the containers of its Compose file. A script runs in a
 * process of its own (runner.js) that outlives this helper; what is known of it is in ~/.devflow/runs/<id>.
 */

const RUNNER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'runner.js')
const read = file => { try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return null } }
const wait = ms => new Promise(r => setTimeout(r, ms))

/* ── Scripts ── */

const LOCKS = [['pnpm-lock.yaml', 'pnpm'], ['yarn.lock', 'yarn'], ['bun.lock', 'bun'], ['bun.lockb', 'bun'], ['package-lock.json', 'npm']]
/** What installs this package: its own lock file, or that of the workspace it is in. */
export function managerOf(dir, root) {
  for (const at of new Set([dir, root])) {
    const named = /^(npm|pnpm|yarn|bun)@/.exec(read(path.join(at, 'package.json'))?.packageManager ?? '')?.[1]
    const lock = named ?? LOCKS.find(([file]) => existsSync(path.join(at, file)))?.[1]
    if (lock) return lock
  }
  return 'npm'
}
/** The folders in a folder that can be the project's own. Not links: those may lead out of it. */
function inner(dir) {
  try { return readdirSync(dir, { withFileTypes: true }).filter(e => e.isDirectory() && !e.name.startsWith('.') && !/^(node_modules|dist|build|vendor|target|coverage)/.test(e.name)).map(e => path.join(dir, e.name)) } catch { return [] }
}
const MAX_PACKAGES = 40
/** The folder itself, and the packages in it: one or two folders down, as workspaces have them. */
function packages(root) {
  const found = []
  const look = (dir, depth) => {
    if (found.length >= MAX_PACKAGES) return
    if (existsSync(path.join(dir, 'package.json'))) found.push(dir)
    if (depth === 2) return
    for (const at of inner(dir)) look(at, depth + 1)
  }
  look(root, 0)
  return found
}

const runDir = (cwd, script) => path.join(home(), 'runs', createHash('sha256').update(`${cwd}\0${script}`).digest('hex').slice(0, 20))
const ANSI = /\x1b(?:\[[0-9;?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[@-Z\\-_])/g
export const plain = text => text.replace(ANSI, '')
/** The addresses a server says it is on. */
export const portsIn = text => [...new Set([...plain(text).matchAll(/https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d{2,5})/g)].map(m => Number(m[1])).filter(p => p < 65536))].slice(-6)

function tail(file, bytes) {
  let fd
  try { fd = openSync(file, 'r') } catch { return '' }
  try {
    const size = fstatSync(fd).size, from = Math.max(0, size - bytes), data = Buffer.alloc(size - from)
    readSync(fd, data, 0, data.length, from)
    return data.toString('utf8')
  } finally { closeSync(fd) }
}
const listens = port => new Promise(done => {
  const hosts = ['127.0.0.1', '::1']
  const next = () => {
    const host = hosts.shift()
    if (!host) return done(false)
    const s = net.connect({ port, host, timeout: 300 })
    const no = () => { s.destroy(); next() }
    s.once('connect', () => { s.destroy(); done(true) }); s.once('error', no); s.once('timeout', no)
  }
  next()
})

/** How a run is: `running`, or how it ended. Null when it never ran. */
function stateOf(dir) {
  const job = read(path.join(dir, 'job.json'))
  if (!job) return null
  const ended = read(path.join(dir, 'end.json')), age = Date.now() - (() => { try { return statSync(path.join(dir, 'beat')).mtimeMs } catch { return Date.parse(job.at) } })()
  // Without a word for this long the runner is gone, with the computer or by force.
  const running = !ended && age < 15_000
  return { running, startedAt: job.at, endedAt: ended?.at ?? null, code: ended?.code ?? null, stopped: !!ended?.stopped, error: ended?.error ?? null, lost: !ended && !running }
}
async function runOf(cwd, script) {
  const dir = runDir(cwd, script), state = stateOf(dir)
  if (!state) return null
  const said = state.running ? portsIn(tail(path.join(dir, 'log'), 200_000)) : []
  const up = await Promise.all(said.map(listens))
  return { ...state, ports: said.filter((_, i) => up[i]) }
}

export async function scripts(root) {
  const list = []
  for (const cwd of packages(root)) {
    const pkg = read(path.join(cwd, 'package.json')), manager = managerOf(cwd, root)
    for (const [name, command] of Object.entries(pkg?.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {})) {
      if (typeof command !== 'string') continue
      list.push({ dir: path.relative(root, cwd).split(path.sep).join('/'), package: typeof pkg.name === 'string' ? pkg.name : null, name, command: command.slice(0, 500), manager })
    }
  }
  return Promise.all(list.map(async s => ({ ...s, run: await runOf(path.join(root, s.dir), s.name) })))
}

/** A script that is in the project right now, by its folder and name. Anything else is refused. */
function scriptOf(root, dir, name) {
  const cwd = packages(root).find(p => path.relative(root, p).split(path.sep).join('/') === dir)
  const all = cwd && read(path.join(cwd, 'package.json'))?.scripts
  if (!all || !Object.hasOwn(all, name)) throw new Error(`There is no script ${name} there any more.`)
  if (name.startsWith('-') || (process.platform === 'win32' && !/^[\w:.@/-]+$/.test(name))) throw new Error(`A script called ${name} can’t be started from here.`)
  return { cwd, manager: managerOf(cwd, root) }
}

/** A browser may start this with a short PATH: where these programs usually are comes after it. */
function environment() {
  const h = homedir(), more = [path.dirname(process.execPath), path.join(h, '.local/bin'), path.join(h, '.local/share/pnpm'), path.join(h, 'Library/pnpm'), path.join(h, '.bun/bin'), path.join(h, '.yarn/bin'), '/usr/local/bin', '/opt/homebrew/bin']
  const { DEVFLOW_HOME: _, ...env } = process.env, key = Object.keys(env).find(k => k.toUpperCase() === 'PATH') ?? 'PATH'
  return { ...env, [key]: [env[key], ...more].filter(Boolean).join(path.delimiter), FORCE_COLOR: '0', BROWSER: 'none' }
}

export async function start(root, dir, name) {
  const { cwd, manager } = scriptOf(root, dir, name)
  return launch(root, dir, name, cwd, manager, ['run', name])
}
/** Runs a program in a process of its own, known by its folder and name from then on. */
async function launch(root, dir, name, cwd, command, args) {
  const at = runDir(cwd, name)
  if (stateOf(at)?.running) throw new Error(`${name} is running already.`)
  rmSync(at, { recursive: true, force: true })
  mkdirSync(at, { recursive: true, mode: 0o700 })
  writeFileSync(path.join(at, 'job.json'), JSON.stringify({ at: new Date().toISOString(), root, dir, name, cwd, command, args }), { mode: 0o600 })
  const child = spawn(process.execPath, [RUNNER, at], { cwd, env: environment(), detached: true, stdio: 'ignore', windowsHide: true })
  await new Promise((ok, no) => { child.once('error', no); child.once('spawn', ok) })
  child.unref()
  // Long enough to say at once that it couldn't start.
  for (let i = 0; i < 8 && !read(path.join(at, 'end.json')); i++) await wait(100)
  const run = await runOf(cwd, name)
  if (run?.error) throw new Error(/ENOENT/.test(run.error) ? `${command} isn’t installed where DevFlow can find it.` : run.error)
  return run
}

export async function stop(root, dir, name) {
  const cwd = path.join(root, dir), at = runDir(cwd, name)
  if (read(path.join(at, 'job.json'))?.root !== root) throw new Error(`DevFlow didn’t start ${name}.`)
  if (!stateOf(at).running) return runOf(cwd, name)
  writeFileSync(path.join(at, 'stop'), '')
  for (let i = 0; i < 80; i++) { await wait(100); if (read(path.join(at, 'end.json'))) return runOf(cwd, name) }
  throw new Error(`${name} didn’t stop. End it in a terminal.`)
}

const LOG_PART = 200_000
/** What a script said from byte `from` on, counted from its very first; without it, the end of the log. */
export function log(root, dir, name, from) {
  const cwd = path.join(root, dir), at = runDir(cwd, name), job = read(path.join(at, 'job.json'))
  if (job?.root !== root) return { text: '', next: 0, startedAt: null, running: false }
  const cut = Number((() => { try { return readFileSync(path.join(at, 'cut'), 'utf8') } catch { return 0 } })()) || 0
  let fd, text = '', next = cut
  try { fd = openSync(path.join(at, 'log'), 'r') } catch { /* nothing yet */ }
  if (fd !== undefined) try {
    const size = fstatSync(fd).size
    let begin = Number.isInteger(from) && from >= cut && from <= cut + size ? from - cut : 0
    if (size - begin > LOG_PART) begin = size - LOG_PART
    const data = Buffer.alloc(size - begin)
    readSync(fd, data, 0, data.length, begin)
    // A letter of several bytes that isn't all there yet waits for the next time.
    let end = data.length
    for (let i = 1; i <= 3 && i <= end; i++) { const b = data[end - i]; if (b >= 0xc0) { if (i < (b >= 0xf0 ? 4 : b >= 0xe0 ? 3 : 2)) end -= i; break } if (b < 0x80) break }
    text = plain(data.subarray(0, end).toString('utf8')); next = cut + begin + end
  } finally { closeSync(fd) }
  const { running, code, stopped, lost } = stateOf(at)
  return { text, next, startedAt: job.at, running, code, stopped, lost }
}

/** Runs of a folder that is no longer linked: stopped, and forgotten. */
export async function forget(root) {
  let all = []
  try { all = readdirSync(path.join(home(), 'runs')) } catch { return }
  await Promise.all(all.map(async id => {
    const at = path.join(home(), 'runs', id), job = read(path.join(at, 'job.json'))
    if (job?.root !== root) return
    await stop(root, job.dir, job.name).catch(() => {})
    if (!stateOf(at)?.running) rmSync(at, { recursive: true, force: true })
  }))
}

/* ── Containers ── */

const COMPOSE = ['compose.yaml', 'compose.yml', 'docker-compose.yaml', 'docker-compose.yml']
const docker = (args, { cwd, timeout = 15_000 } = {}) => new Promise((resolve, reject) => {
  execFile('docker', args, { cwd, timeout, maxBuffer: 16 * 1024 * 1024, windowsHide: true }, (error, stdout, stderr) => {
    if (!error) return resolve({ stdout, stderr })
    if (error.code === 'ENOENT') return reject(new Error('Docker isn’t installed on this computer.'))
    if (/daemon|connection refused|error during connect/i.test(stderr)) return reject(new Error('Docker isn’t running.'))
    reject(new Error(stderr.trim().split('\n').pop() || (error.killed ? 'Docker took too long to answer.' : error.message)))
  })
})
const real = at => { try { return realpathSync(at) } catch { return at } }

/** Where the project's Compose file is: in the folder itself, or else in the nearest folder in it, two down at most (docker/, deploy/). */
function composeOf(root) {
  let level = [root]
  for (let depth = 0; depth <= 2; depth++) {
    const next = []
    for (const at of level) {
      const file = COMPOSE.find(f => existsSync(path.join(at, f)))
      if (file) { const dir = path.relative(root, at).split(path.sep).join('/'); return { at, dir, file: dir ? `${dir}/${file}` : file } }
      if (depth < 2) next.push(...inner(at))
    }
    level = next
  }
  return null
}
/** What starting all of them is known by among the runs. */
const UP = 'docker compose up'

/** One container as the page shows it. Compose writes on each where its file is. */
export function fromInspect(c) {
  const labels = c.Config?.Labels ?? {}, bound = Object.values((c.State?.Running ? c.NetworkSettings?.Ports : c.HostConfig?.PortBindings) ?? {}).flat()
  return {
    service: labels['com.docker.compose.service'] ?? null, dir: labels['com.docker.compose.project.working_dir'] ?? null, container: (c.Name ?? '').replace(/^\//, ''), image: c.Config?.Image ?? null,
    running: !!c.State?.Running, health: c.State?.Health?.Status ?? null, startedAt: c.State?.Running ? c.State.StartedAt : null, code: c.State?.Running ? null : c.State?.ExitCode ?? null,
    ports: [...new Set(bound.map(b => Number(b?.HostPort)).filter(Boolean))].sort((a, b) => a - b),
  }
}
export async function containers(root) {
  const found = composeOf(root)
  if (!found) return { file: null, services: [] }
  const { at, dir, file } = found, state = stateOf(runDir(at, UP)), up = state && { ...state, dir, name: UP }
  try {
    const [named, ids] = await Promise.all([docker(['compose', 'config', '--services'], { cwd: at }), docker(['ps', '-aq', '--filter', 'label=com.docker.compose.project.working_dir'])])
    const list = ids.stdout.trim() ? JSON.parse((await docker(['inspect', ...ids.stdout.trim().split(/\s+/)])).stdout).map(fromInspect).filter(c => c.dir && real(c.dir) === real(at)) : []
    const names = named.stdout.split('\n').map(s => s.trim()).filter(Boolean)
    const missing = names.filter(n => !list.some(c => c.service === n)).map(service => ({ service, container: null, image: null, running: false, health: null, startedAt: null, code: null, ports: [] }))
    return { file, up, services: [...list.map(({ dir: _, ...c }) => c), ...missing].sort((a, b) => (a.service ?? '').localeCompare(b.service ?? '')) }
  } catch (e) { return { file, up, services: [], error: e.message } }
}
/** A service of this project's own Compose file, or nothing. */
async function serviceOf(root, service) {
  const found = (await containers(root)).services.find(s => s.service === service)
  if (!found || typeof service !== 'string' || service.startsWith('-')) throw new Error(`There is no service ${service} in this project’s Compose file.`)
  return found
}
export async function container(root, service, action) {
  const c = await serviceOf(root, service)
  // `up` makes it when it isn't there, and brings what it depends on.
  if (action === 'start') await docker(['compose', 'up', '-d', service], { cwd: composeOf(root).at, timeout: 120_000 })
  else if (action === 'stop' && c.container) await docker(['stop', c.container], { timeout: 60_000 })
  else throw new Error('Choose start or stop.')
  return {}
}
/**
 * All of them at once. Starting may fetch and build images for many minutes, so it is a run with a log like a script's,
 * and goes on without the helper. Stopping keeps the containers and what is in them.
 */
export async function compose(root, action) {
  const found = composeOf(root)
  if (!found) throw new Error('There is no Compose file in this project any more.')
  if (action === 'start') return launch(root, found.dir, UP, found.at, 'docker', ['compose', 'up', '-d'])
  if (action !== 'stop') throw new Error('Choose start or stop.')
  if (stateOf(runDir(found.at, UP))?.running) await stop(root, found.dir, UP)
  await docker(['compose', 'stop'], { cwd: found.at, timeout: 100_000 })
  return {}
}
export async function containerLog(root, service) {
  const c = await serviceOf(root, service)
  if (!c.container) return { text: '', running: false, startedAt: null }
  const { stdout, stderr } = await docker(['logs', '--tail', '1000', c.container])
  return { text: plain(stdout + stderr).slice(-LOG_PART), running: c.running, startedAt: c.startedAt, code: c.code, health: c.health }
}
