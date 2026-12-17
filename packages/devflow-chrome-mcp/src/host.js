import { appendFileSync, chmodSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { createDecoder, encode, line, lineReader, toParts } from './framing.js'
import { home, socketPath } from './paths.js'

/**
 * The helper Chrome starts when DevFlow calls chrome.runtime.connectNative('com.devflow.mcp').
 * It talks to DevFlow over stdin/stdout (Chrome's native messaging) and opens a local socket that
 * MCP servers (started by AI agents) connect to. It passes their requests to DevFlow and routes the
 * answers back. It exits when Chrome closes the connection.
 *
 * stdout belongs to Chrome: never print to it. Logs go to ~/.devflow/host.log.
 */
export function runHost() {
  mkdirSync(home(), { recursive: true, mode: 0o700 })
  if (process.platform !== 'win32') { try { chmodSync(home(), 0o700) } catch { /* not ours */ } } // only this user can reach the socket
  const log = msg => { try { appendFileSync(path.join(home(), 'host.log'), `${new Date().toISOString()} ${msg}\n`) } catch { /* ignore */ } }
  const toChrome = message => { for (const part of toParts(message)) process.stdout.write(encode(part)) }

  let extension = null // DevFlow's hello: version, id, tools
  const clients = new Map() // id -> socket
  let nextClient = 1

  const broadcast = message => { for (const socket of clients.values()) socket.write(line(message)) }
  const tellClientCount = () => toChrome({ type: 'clients', count: clients.size })

  // From DevFlow
  process.stdin.on('data', createDecoder(message => {
    if (message.type === 'hello') {
      extension = { version: message.version, id: message.id, workspace: message.workspace ?? null }
      try { writeFileSync(path.join(home(), 'tools.json'), JSON.stringify(message.tools ?? [], null, 2)) } catch { /* ignore */ }
      log(`DevFlow ${message.version} (${message.id}) connected`)
      broadcast({ type: 'event', event: 'connected', extension })
      tellClientCount()
      return
    }
    if (message.type === 'response') {
      const [clientId, ...rest] = String(message.id).split(':')
      clients.get(clientId)?.write(line({ ...message, id: rest.join(':') }))
    }
  }))
  process.stdin.on('end', shutdown)

  // From MCP servers
  const server = net.createServer(socket => {
    const clientId = String(nextClient++)
    clients.set(clientId, socket)
    tellClientCount()
    log(`agent ${clientId} connected (${clients.size} total)`)
    if (extension) socket.write(line({ type: 'event', event: 'connected', extension }))
    socket.on('data', lineReader(message => {
      if (message.type === 'request') toChrome({ ...message, id: `${clientId}:${message.id}` })
    }))
    const drop = () => {
      if (!clients.delete(clientId)) return
      tellClientCount()
      log(`agent ${clientId} disconnected`)
    }
    socket.on('close', drop)
    socket.on('error', drop)
  })

  const where = socketPath()
  if (process.platform !== 'win32') rmSync(where, { force: true }) // a newer helper (another profile) takes over
  server.on('error', error => log(`socket error: ${error.message}`))
  server.listen(where, () => log(`listening on ${where}`))

  function shutdown() {
    log('Chrome closed the connection; exiting')
    broadcast({ type: 'event', event: 'disconnected' })
    for (const socket of clients.values()) socket.end()
    server.close()
    if (process.platform !== 'win32') rmSync(where, { force: true })
    process.exit(0)
  }
}
