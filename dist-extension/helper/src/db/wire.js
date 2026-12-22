import net from 'node:net'
import tls from 'node:tls'

/**
 * A socket read as a stream of messages. `take(parse)` waits until `parse(buffer)` finds a whole message at the start
 * of what has arrived ({ message, used }) or the socket ends. Both protocols are request and answer, one at a time.
 */
export class Wire {
  constructor(socket) {
    this.buffer = Buffer.alloc(0)
    this.waiting = null
    this.failure = null
    this.listen(socket)
  }

  listen(socket) {
    this.socket = socket
    socket.on('data', chunk => { this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk; this.wake() })
    const end = error => { this.failure ??= error ?? new Error('The server closed the connection.'); this.wake() }
    socket.on('error', end)
    socket.on('close', () => end())
  }

  /** Goes on encrypted over the same connection, for protocols that ask for TLS part way (PostgreSQL, MySQL). */
  async secure(host, mode) {
    const raw = this.socket
    raw.removeAllListeners('data'); raw.removeAllListeners('error'); raw.removeAllListeners('close')
    this.buffer = Buffer.alloc(0)
    this.listen(await encrypt(raw, host, mode))
  }

  wake() { const w = this.waiting; this.waiting = null; w?.() }

  async take(parse) {
    for (;;) {
      const found = parse(this.buffer)
      if (found) { this.buffer = this.buffer.subarray(found.used); return found.message }
      if (this.failure) throw this.failure
      await new Promise(resolve => { this.waiting = resolve })
    }
  }

  write(bytes) { if (this.failure) throw this.failure; this.socket.write(bytes) }
  get closed() { return !!this.failure }
  close() { this.failure ??= new Error('Closed.'); this.socket.destroy() }
}

/** A TLS session over an open socket. `verify` also checks who the server is; `require` only encrypts, as most clients do. */
function encrypt(socket, host, mode) {
  return new Promise((resolve, reject) => {
    const secured = tls.connect({ socket, servername: net.isIP(host) ? undefined : host, rejectUnauthorized: mode === 'verify' })
    const fail = error => reject(new Error(`The server did not agree on an encrypted connection: ${error.message}`))
    secured.once('error', fail)
    secured.once('secureConnect', () => { secured.off('error', fail); resolve(secured) })
  })
}
/** Opens a connection that is encrypted from its first byte (Redis). */
export const dialTls = async (host, port, mode) => encrypt(await dial(host, port), host, mode)

/** Opens a TCP connection, or fails within `ms` with words a person understands. */
export function dial(host, port, ms = 8000) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port })
    socket.setNoDelay(true)
    const timer = setTimeout(() => { socket.destroy(); reject(new Error(`No answer from ${host}:${port} within ${ms / 1000} seconds.`)) }, ms)
    socket.once('connect', () => { clearTimeout(timer); socket.setKeepAlive(true, 30_000); resolve(socket) })
    socket.once('error', error => {
      clearTimeout(timer)
      reject(error.code === 'ECONNREFUSED' ? new Error(`Nothing is listening on ${host}:${port}. Is the server running?`)
        : error.code === 'ENOTFOUND' ? new Error(`The host ${host} could not be found.`) : error)
    })
  })
}

/** Rejects after `ms`, so a server that stops answering never holds a request forever. */
export function within(promise, ms, what) {
  let timer
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error(`${what} took longer than ${Math.round(ms / 1000)} seconds.`), { timedOut: true })), ms) })])
    .finally(() => clearTimeout(timer))
}
