import { createRequire } from 'node:module'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, constants, copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { HOST_NAME, RELEASE_ID, browsers, findInstalledDevFlow, home, manifestDir, socketPath, builtExtensionId } from './paths.js'
import { replaceApp, supersedes } from './update.js'
import { line, lineReader } from './framing.js'
import { VERSION } from './version.js'

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const appDir = () => path.join(home(), 'app')
const appBin = () => path.join(appDir(), 'bin', 'devflow-mcp.js')
const launcher = () => path.join(home(), process.platform === 'win32' ? 'devflow-mcp-host.cmd' : 'devflow-mcp-host')
const ok = msg => console.log(`  ✓ ${msg}`)
const warn = msg => console.log(`  ! ${msg}`)

const skillSource = () => path.join(packageRoot, 'skills', 'devflow')
const skillDir = () => path.join(process.env.CLAUDE_CONFIG_DIR || path.join(homedir(), '.claude'), 'skills', 'devflow')
/** Put there by install, so uninstall and updates never touch a skill someone wrote themselves. */
const SKILL_MARK = '.installed-by-devflow'

/** The skill that teaches Claude Code DevFlow's doc format, roadmaps and handoffs. */
function installSkill() {
  const dir = skillDir()
  if (existsSync(dir) && !existsSync(path.join(dir, SKILL_MARK))) return false
  rmSync(dir, { recursive: true, force: true })
  cpSync(skillSource(), dir, { recursive: true })
  writeFileSync(path.join(dir, SKILL_MARK), `${VERSION}\n`)
  return true
}

function parseArgs(argv) {
  const opts = { ids: [], dirs: [], claude: true }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--extension-id') opts.ids.push(argv[++i])
    else if (a === '--dir') opts.dirs.push(path.resolve(argv[++i]))
    else if (a === '--no-claude') opts.claude = false
    else if (a === '--from-app') { opts.fromApp = true; opts.claude = false }
    else if (a === '--help' || a === '-h') opts.help = true
    else throw new Error(`Unknown option ${a}`)
  }
  return opts
}

/** DevFlow ids to allow: the released one, given with --extension-id, an unpacked build next to this package, or found in browser profiles. */
function extensionIds(opts) {
  const ids = new Set([RELEASE_ID, ...opts.ids])
  // This package in the repository, with the build in build/ (dist-extension/ before that); or in the build itself.
  for (const build of [path.resolve(packageRoot, '..', '..', 'build', 'extension'), path.resolve(packageRoot, '..', '..', 'dist-extension'), path.resolve(packageRoot, '..')]) if (existsSync(path.join(build, 'manifest.json'))) ids.add(builtExtensionId(build))
  for (const f of findInstalledDevFlow()) ids.add(f.id)
  return [...ids].filter(id => /^[a-p]{32}$/.test(id))
}

/** Which agents can find the server: Claude Code via its CLI, the rest by pasting a config line. */
function registerClaude() {
  const which = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['claude'], { encoding: 'utf8' })
  if (which.status !== 0) return false
  spawnSync('claude', ['mcp', 'remove', '--scope', 'user', 'devflow'], { stdio: 'ignore' })
  const add = spawnSync('claude', ['mcp', 'add', '--scope', 'user', 'devflow', '--', process.execPath, appBin()], { encoding: 'utf8' })
  return add.status === 0
}

// npx can hoist dependencies above the package. Copy only the driver's runtime dependency tree.
function copyDependencies(source, target, copied = new Set()) {
  const manifest = path.join(source, 'package.json')
  const resolve = createRequire(manifest).resolve
  for (const name of Object.keys(JSON.parse(readFileSync(manifest, 'utf8')).dependencies ?? {})) {
    const dir = resolve.paths(name + '/package.json').map(p => path.join(p, name)).find(p => existsSync(path.join(p, 'package.json')))
    if (!dir) throw new Error('Missing ' + name + '. Run npm ci in ' + packageRoot)
    if (copied.has(dir)) continue
    copied.add(dir)
    const dest = path.join(target, 'node_modules', name)
    cpSync(dir, dest, { recursive: true, filter: p => path.basename(p) !== 'node_modules' })
    copyDependencies(dir, target, copied)
  }
}

/**
 * The Node.js that came with the desktop app, which runs this. An AppImage's files are there only while it runs, so
 * then it is copied; an installed app's stay where they are.
 */
function ownNode() {
  if (!process.env.APPIMAGE) return process.execPath
  const dir = path.join(home(), 'runtime'), file = path.join(dir, path.basename(process.execPath)), mark = path.join(dir, 'version')
  const have = () => { try { return readFileSync(mark, 'utf8') === process.version && statSync(file).size === statSync(process.execPath).size } catch { return false } }
  if (!have()) {
    mkdirSync(dir, { recursive: true })
    const next = `${file}.${process.pid}`
    copyFileSync(process.execPath, next, constants.COPYFILE_FICLONE)
    chmodSync(next, 0o755)
    renameSync(next, file) // a helper running from the old one keeps it
    writeFileSync(mark, process.version)
  }
  return file
}

export async function install(argv) {
  const opts = parseArgs(argv)
  if (opts.help) {
    console.log(`devflow-mcp install [--extension-id <id>]... [--dir <NativeMessagingHosts dir>]... [--no-claude]

Connects AI agents to the DevFlow Chrome extension:
  1. copies this server to ${appDir()}
  2. registers it with Chrome (and Chromium, Brave, Edge, Vivaldi if installed) as "${HOST_NAME}"
  3. adds the "devflow" MCP server and skill to Claude Code (if the claude CLI is installed)`)
    return
  }
  console.log(`DevFlow MCP ${VERSION}\n`)

  const ids = extensionIds(opts)
  ok(`DevFlow extension: ${ids.join(', ')}`)

  // 1. A stable copy of this package, so the helper keeps working after npx clears its cache.
  mkdirSync(home(), { recursive: true })
  if (opts.fromApp && !supersedes(packageRoot, appDir())) ok('Already up to date')
  else if (existsSync(path.join(packageRoot, 'vendor'))) replaceApp(packageRoot, appDir())
  else if (path.resolve(packageRoot) !== path.resolve(appDir())) {
    rmSync(appDir(), { recursive: true, force: true })
    for (const part of ['bin', 'src', 'map', 'skills', 'package.json']) if (existsSync(path.join(packageRoot, part))) cpSync(path.join(packageRoot, part), path.join(appDir(), part), { recursive: true })
    copyDependencies(packageRoot, appDir())
  }
  ok(`Installed to ${appDir()}`)

  const node = opts.fromApp ? ownNode() : process.execPath

  // 2. The launcher Chrome runs (manifests can't pass arguments, and Chrome may not have node on its PATH).
  if (process.platform === 'win32') writeFileSync(launcher(), `@echo off\r\n"${node}" "${appBin()}" host %*\r\n`)
  else {
    writeFileSync(launcher(), `#!/bin/sh\nexec "${node}" "${appBin()}" host "$@"\n`)
    chmodSync(launcher(), 0o755)
  }

  const manifest = {
    name: HOST_NAME,
    description: 'Lets AI agents (MCP) use DevFlow',
    path: launcher(),
    type: 'stdio',
    allowed_origins: ids.map(id => `chrome-extension://${id}/`),
  }
  const json = `${JSON.stringify(manifest, null, 2)}\n`
  const targets = []
  if (opts.dirs.length) targets.push(...opts.dirs.map(dir => ({ name: dir, dir })))
  else for (const b of browsers()) if (existsSync(b.data)) targets.push({ name: b.name, dir: manifestDir(b), reg: b.reg })

  if (process.platform === 'win32') {
    const file = path.join(home(), `${HOST_NAME}.json`)
    writeFileSync(file, json)
    for (const t of targets.filter(t => t.reg)) {
      execFileSync('reg', ['add', `HKCU\\Software\\${t.reg}\\NativeMessagingHosts\\${HOST_NAME}`, '/ve', '/t', 'REG_SZ', '/d', file, '/f'], { stdio: 'ignore' })
      ok(`Registered with ${t.name}`)
    }
  } else {
    for (const t of targets) {
      mkdirSync(t.dir, { recursive: true })
      writeFileSync(path.join(t.dir, `${HOST_NAME}.json`), json)
      ok(`Registered with ${t.name}`)
    }
  }
  if (!targets.length) warn('No Chromium-based browser found to register with.')

  if (opts.fromApp) return

  // 3. Agents
  const server = `${process.execPath} ${appBin()}`
  if (opts.claude && registerClaude()) ok('Added the "devflow" MCP server to Claude Code')
  else if (opts.claude) warn('Claude Code CLI not found; add the server to your agent by hand (below).')

  if (opts.claude) {
    if (installSkill()) ok(`Added the DevFlow skill to ${skillDir()}`)
    else warn(`${skillDir()} already holds a skill of your own, so DevFlow's was not installed.`)
  }

  console.log(`
Next:
  1. DevFlow connects by itself within a minute while Chrome is open. To connect now,
     choose Check again in DevFlow → Settings → AI agents.
  2. Restart your agent. That Settings page shows “Connected” once it’s in use.

Other agents: add an MCP server named "devflow" that runs
  ${server}
  Cursor / VS Code / Claude Desktop:  "devflow": { "command": "${process.execPath}", "args": ["${appBin()}"] }
  Codex (~/.codex/config.toml):       [mcp_servers.devflow]  command = "${process.execPath}"  args = ["${appBin()}"]

Check it any time with:  npx devflow-chrome-mcp status`)
}

export async function uninstall() {
  for (const b of browsers()) {
    const file = path.join(manifestDir(b), `${HOST_NAME}.json`)
    if (existsSync(file)) { rmSync(file); ok(`Removed from ${b.name}`) }
    if (process.platform === 'win32' && b.reg) spawnSync('reg', ['delete', `HKCU\\Software\\${b.reg}\\NativeMessagingHosts\\${HOST_NAME}`, '/f'], { stdio: 'ignore' })
  }
  if (spawnSync('claude', ['mcp', 'remove', '--scope', 'user', 'devflow'], { stdio: 'ignore' }).status === 0) ok('Removed from Claude Code')
  if (existsSync(path.join(skillDir(), SKILL_MARK))) { rmSync(skillDir(), { recursive: true, force: true }); ok('Removed the DevFlow skill') }
  // Only what install and the helper created, in case DEVFLOW_HOME points at a folder with other things in it.
  for (const name of ['app', 'runtime', path.basename(launcher()), 'tools.json', 'host.log', 'bridge.sock', 'bridge.pid']) rmSync(path.join(home(), name), { recursive: true, force: true })
  try { rmdirSync(home()) } catch { /* not empty: leave it */ }
  ok(`Removed the helper from ${home()}`)
}

/** Ask the running helper whether DevFlow is connected. */
function probe() {
  return new Promise(resolve => {
    const s = net.createConnection(socketPath())
    const done = v => { clearTimeout(t); s.destroy(); resolve(v) }
    const t = setTimeout(() => done({ helper: true, extension: null }), 1500)
    s.on('data', lineReader(m => { if (m.type === 'event' && m.event === 'connected') done({ helper: true, extension: m.extension }) }))
    s.on('error', () => done({ helper: false, extension: null }))
  })
}

export async function status() {
  console.log(`DevFlow MCP ${VERSION}\n`)
  const installed = existsSync(appBin())
  installed ? ok(`Installed at ${appDir()}`) : warn('Not installed. Run: npx devflow-chrome-mcp install')

  let registered = 0
  for (const b of browsers()) {
    const file = path.join(manifestDir(b), `${HOST_NAME}.json`)
    if (!existsSync(file)) continue
    registered++
    const m = JSON.parse(readFileSync(file, 'utf8'))
    ok(`Registered with ${b.name} for ${m.allowed_origins.map(o => o.split('/')[2]).join(', ')}`)
  }
  if (!registered && process.platform !== 'win32') warn('Not registered with any browser')

  const found = findInstalledDevFlow()
  if (found.length) ok(`DevFlow found in ${found.map(f => `${f.browser} (${f.profile}) as ${f.id}`).join('; ')}`)

  const live = await probe()
  if (live.extension) ok(`Connected: DevFlow ${live.extension.version}${live.extension.workspace ? `, signed in as ${live.extension.workspace}` : ''}`)
  else if (live.helper) warn('Chrome started the helper, but DevFlow has not connected yet. Wait a minute, or choose Check again in DevFlow → Settings → AI agents.')
  else warn('DevFlow is not connected. Open Chrome; it connects within a minute, or choose Check again in DevFlow → Settings → AI agents.')
  if (!live.extension) process.exitCode = 1
}

