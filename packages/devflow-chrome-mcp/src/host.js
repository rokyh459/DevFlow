import { appendFileSync, chmodSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { createDecoder, encode, line, lineReader, toParts } from './framing.js'
import { home, socketPath } from './paths.js'
import { closeAll, handleDb } from './db/index.js'
import { handleLocal, isLocal } from './local/index.js'

/**
 * The helper Chrome starts when DevFlow calls chrome.runtime.connectNative('com.devflow.mcp').
 * It talks to DevFlow over stdin/stdout (Chrome's native messaging) and opens a local socket that
 * MCP servers (started by AI agents) connect to. It passes their requests to DevFlow and routes the
 * answers back. It exits when Chrome closes the connection.
 *
 * The desktop app starts one too, without `agents`: only for its Databases pages, so agents stay with Chrome's.
 *
 * stdout belongs to Chrome: never print to it. Logs go to ~/.devflow/host.log.
 */
export function runHost({ agents = true } = {}) {
  mkdirSync(home(), { recursive: true, mode: 0o700 })
  if (process.platform !== 'win32') { try { chmodSync(home(), 0o700) } catch { /* not ours */ } } // only this user can reach the socket
  const log = msg => { try { appendFileSync(path.join(home(), 'host.log'), `${new Date().toISOString()} ${msg}\n`) } catch { /* ignore */ } }
  const toChrome = message => { for (const part of toParts(message)) process.stdout.write(encode(part)) }

  let extension = null // DevFlow's hello: version, id, tools
  const clients = new Map() // id -> socket
  const about = new Map() // id -> what DevFlow shows of that agent
  let nextClient = 1

  const broadcast = message => { for (const socket of clients.values()) socket.write(line(message)) }
  const tellClients = () => toChrome({ type: 'clients', count: clients.size, clients: [...about.values()] })

  // From DevFlow
  process.stdin.on('data', createDecoder(message => {
    if (message.type === 'hello') {
      extension = { version: message.version, id: message.id, workspace: message.workspace ?? null }
      if (agents) try { writeFileSync(path.join(home(), 'tools.json'), JSON.stringify(message.tools ?? [], null, 2)) } catch { /* ignore */ }
      log(`DevFlow ${message.version} (${message.id}) connected`)
      broadcast({ type: 'event', event: 'connected', extension })
      tellClients()
      return
    }
    // DevFlow's own pages: a browser can't open sockets to a database or read a project's folder, so the helper does it here.
    if (message.type === 'db') {
      const { own, ...rest } = message, request = { ...rest, id: undefined, type: undefined, ...own }
      ;(isLocal(request) ? handleLocal(request) : handleDb(request)).then(
        result => toChrome({ type: 'db-result', id: message.id, ok: true, result }),
        error => toChrome({ type: 'db-result', id: message.id, ok: false, error: error.message || String(error) }),
      )
      return
    }
    if (message.type === 'response') {
      const [clientId, ...rest] = String(message.id).split(':')
      clients.get(clientId)?.write(line({ ...message, id: rest.join(':') }))
    }
  }))
  process.stdin.on('end', shutdown)

  // From MCP servers
  const onClient = socket => {
    const clientId = String(nextClient++)
    clients.set(clientId, socket)
    about.set(clientId, { id: clientId, name: '', version: '', folder: '', since: new Date().toISOString() })
    tellClients()
    log(`agent ${clientId} connected (${clients.size} total)`)
    if (extension) socket.write(line({ type: 'event', event: 'connected', extension }))
    socket.on('data', lineReader(message => {
      if (message.type === 'request') toChrome({ ...message, id: `${clientId}:${message.id}` })
      if (message.type === 'agent' && about.has(clientId)) {
        const text = (value, max) => String(value ?? '').slice(0, max)
        Object.assign(about.get(clientId), { name: text(message.name, 40), version: text(message.version, 20), folder: text(message.folder, 80) })
        tellClients()
      }
    }))
    const drop = () => {
      if (!clients.delete(clientId)) return
      about.delete(clientId)
      tellClients()
      log(`agent ${clientId} disconnected`)
    }
    socket.on('close', drop)
    socket.on('error', drop)
  }

  const where = socketPath()
  const windows = process.platform === 'win32'
  // Two DevFlows (two profiles, or two copies) each have a helper, and agents reach one of them: the newest. When that
  // one ends, another still running takes its place, so it never leaves agents without a socket.
  const own = path.join(home(), `b${process.pid}.sock`), holder = path.join(home(), 'bridge.pid')
  let server = null, opening = false, mine = null
  const inode = file => { try { return statSync(file).ino } catch { return null } }
  const holding = () => mine !== null && inode(where) === mine
  const holderAlive = () => {
    try { process.kill(Number(readFileSync(holder, 'utf8')), 0); return true } catch (error) { return error.code === 'EPERM' }
  }
  function open() {
    if (opening) return
    opening = true
    const next = net.createServer(onClient)
    next.on('error', error => { opening = false; log(`socket error: ${error.message}`) })
    // Made under a name of its own, then moved into place: closing it later can't remove another helper's socket.
    if (!windows) rmSync(own, { force: true })
    next.listen(windows ? where : own, () => {
      opening = false
      if (!windows) {
        try { writeFileSync(holder, String(process.pid)); renameSync(own, where); mine = inode(where) } catch (error) { log(`socket error: ${error.message}`); next.close(); return }
      }
      server?.close()
      server = next
      log(`listening on ${where}`)
    })
  }
  if (!agents) return
  open()
  setInterval(() => {
    if (windows ? server?.listening : holding()) return
    if (windows || inode(where) === null || !holderAlive()) open()
  }, 2000)

  function shutdown() {
    log('Chrome closed the connection; exiting')
    closeAll()
    broadcast({ type: 'event', event: 'disconnected' })
    for (const socket of clients.values()) socket.end()
    if (!windows && holding()) { rmSync(where, { force: true }); rmSync(holder, { force: true }) }
    server?.close()
    process.exit(0)
  }
}
