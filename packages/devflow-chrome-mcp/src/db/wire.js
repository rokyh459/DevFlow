import net from 'node:net'

/**
 * A socket read as a stream of messages. `take(parse)` waits until `parse(buffer)` finds a whole message at the start
 * of what has arrived ({ message, used }) or the socket ends. Both protocols are request and answer, one at a time.
 */
export class Wire {
  constructor(socket) {
    this.socket = socket
    this.buffer = Buffer.alloc(0)
    this.waiting = null
    this.failure = null
    socket.on('data', chunk => { this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk; this.wake() })
    const end = error => { this.failure ??= error ?? new Error('The server closed the connection.'); this.wake() }
    socket.on('error', end)
    socket.on('close', () => end())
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
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${what} took longer than ${Math.round(ms / 1000)} seconds.`)), ms) })])
    .finally(() => clearTimeout(timer))
}
