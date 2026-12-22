import crypto from 'node:crypto'
import { Wire, dial } from './wire.js'

/**
 * A MySQL and MariaDB client, just enough for DevFlow's Databases page: the 4.1 protocol, sign-in with
 * mysql_native_password, caching_sha2_password (MySQL 8's default, with the server's RSA key when the password has to
 * be sent in full) and sha256_password, then text queries with several results. TLS when the connection asks for it.
 */

const CAP = {
  LONG_PASSWORD: 0x1, LONG_FLAG: 0x4, CONNECT_WITH_DB: 0x8, PROTOCOL_41: 0x200, SSL: 0x800, TRANSACTIONS: 0x2000, SECURE_CONNECTION: 0x8000,
  MULTI_STATEMENTS: 0x10000, MULTI_RESULTS: 0x20000, PS_MULTI_RESULTS: 0x40000, PLUGIN_AUTH: 0x80000, PLUGIN_AUTH_LENENC: 0x200000,
}
const MORE_RESULTS = 0x08
const UTF8MB4 = 45
const NUMBER_TYPES = new Set([0, 1, 2, 3, 4, 5, 8, 9, 13, 246])
const DATE_TYPES = new Set([7, 10, 11, 12, 14])
const BLOB_TYPES = new Set([249, 250, 251, 252, 253, 254, 15])
const JSON_TYPE = 245

/** One packet: 3 bytes of length, 1 of sequence. A payload of 16 MB - 1 goes on in the next packet. */
function parsePacket(buffer) {
  let at = 0
  const parts = []
  let seq = 0
  for (;;) {
    if (buffer.length < at + 4) return null
    const length = buffer.readUIntLE(at, 3)
    seq = buffer[at + 3]
    if (buffer.length < at + 4 + length) return null
    parts.push(buffer.subarray(at + 4, at + 4 + length))
    at += 4 + length
    if (length < 0xffffff) break
  }
  return { message: { seq, payload: parts.length === 1 ? parts[0] : Buffer.concat(parts) }, used: at }
}

class Reader {
  constructor(buffer) { this.b = buffer; this.at = 0 }
  get left() { return this.b.length - this.at }
  u8() { return this.b[this.at++] }
  u16() { const v = this.b.readUInt16LE(this.at); this.at += 2; return v }
  u32() { const v = this.b.readUInt32LE(this.at); this.at += 4; return v }
  bytes(n) { const v = this.b.subarray(this.at, this.at + n); this.at += n; return v }
  rest() { return this.bytes(this.left) }
  nul() { const end = this.b.indexOf(0, this.at); const v = this.b.subarray(this.at, end < 0 ? this.b.length : end); this.at = end < 0 ? this.b.length : end + 1; return v.toString('utf8') }
  lenenc() {
    const first = this.u8()
    if (first < 0xfb) return first
    if (first === 0xfb) return null
    if (first === 0xfc) return this.u16()
    if (first === 0xfd) { const v = this.b.readUIntLE(this.at, 3); this.at += 3; return v }
    const v = Number(this.b.readBigUInt64LE(this.at)); this.at += 8; return v
  }
  lenencBytes() { const n = this.lenenc(); return n === null ? null : this.bytes(n) }
  lenencText() { const v = this.lenencBytes(); return v === null ? null : v.toString('utf8') }
}

const lenenc = n => (n < 0xfb ? Buffer.from([n]) : n < 0x10000 ? Buffer.from([0xfc, n & 0xff, n >> 8]) : Buffer.from([0xfd, n & 0xff, (n >> 8) & 0xff, n >> 16]))
const xor = (a, b) => Buffer.from(a.map((v, i) => v ^ b[i % b.length]))
const sha1 = (...parts) => { const h = crypto.createHash('sha1'); for (const p of parts) h.update(p); return h.digest() }
const sha256 = (...parts) => { const h = crypto.createHash('sha256'); for (const p of parts) h.update(p); return h.digest() }

/** What a plugin sends for a password and the server's scramble. */
function scrambled(plugin, password, scramble) {
  if (!password) return Buffer.alloc(0)
  const pw = Buffer.from(password, 'utf8')
  if (plugin === 'mysql_native_password') return xor(sha1(pw), sha1(scramble, sha1(sha1(pw))))
  if (plugin === 'caching_sha2_password') return xor(sha256(pw), sha256(sha256(sha256(pw)), scramble))
  if (plugin === 'mysql_clear_password') return Buffer.concat([pw, Buffer.from([0])])
  if (plugin === 'sha256_password') return Buffer.from([1]) // asks for the server's public key
  throw new Error(`This server signs in with ${plugin}, which DevFlow doesn't support yet. Give the user mysql_native_password or caching_sha2_password.`)
}

function serverError(payload) {
  const r = new Reader(payload)
  r.u8()
  const code = r.u16()
  let state = ''
  if (r.b[r.at] === 0x23) { r.u8(); state = r.bytes(5).toString() }
  const error = new Error(r.rest().toString('utf8'))
  error.code = code
  error.sqlState = state
  return error
}

export class MySql {
  static async connect({ host, port, user, password, database, tls }) {
    const conn = new MySql(new Wire(await dial(host, port)))
    conn.at = { host, port, user, password, tls }
    try { await conn.handshake(user ?? '', password ?? '', database || null) } catch (error) { conn.close(); throw error }
    return conn
  }

  constructor(wire) { this.wire = wire; this.seq = 0; this.version = '' }

  async read() {
    const { seq, payload } = await this.wire.take(parsePacket)
    this.seq = (seq + 1) & 0xff
    return payload
  }

  send(payload) {
    const header = Buffer.alloc(4)
    header.writeUIntLE(payload.length, 0, 3)
    header[3] = this.seq
    this.seq = (this.seq + 1) & 0xff
    this.wire.write(Buffer.concat([header, payload]))
  }

  async handshake(user, password, database) {
    const hello = await this.read()
    if (hello[0] === 0xff) throw serverError(hello)
    if (hello[0] !== 10) throw new Error('This server does not speak the MySQL protocol DevFlow knows.')
    const r = new Reader(hello)
    r.u8()
    this.version = r.nul()
    this.thread = r.u32()
    const part1 = r.bytes(8)
    r.u8()
    let caps = r.u16()
    r.u8(); r.u16()
    caps |= r.u16() << 16
    const dataLength = r.u8()
    r.bytes(10)
    const part2 = caps & CAP.SECURE_CONNECTION ? r.bytes(Math.max(13, dataLength - 8)) : Buffer.alloc(0)
    let plugin = caps & CAP.PLUGIN_AUTH ? r.nul() : 'mysql_native_password'
    let scramble = Buffer.concat([part1, part2.subarray(0, 12)])
    if (!['mysql_native_password', 'caching_sha2_password', 'sha256_password', 'mysql_clear_password'].includes(plugin)) plugin = 'mysql_native_password'

    const flags = CAP.LONG_PASSWORD | CAP.LONG_FLAG | CAP.PROTOCOL_41 | CAP.TRANSACTIONS | CAP.SECURE_CONNECTION | CAP.MULTI_STATEMENTS
      | CAP.MULTI_RESULTS | CAP.PS_MULTI_RESULTS | CAP.PLUGIN_AUTH | CAP.PLUGIN_AUTH_LENENC | (database ? CAP.CONNECT_WITH_DB : 0) | (this.at.tls ? CAP.SSL : 0)
    const head = Buffer.alloc(32)
    head.writeUInt32LE(flags >>> 0, 0)
    head.writeUInt32LE(16 * 1024 * 1024, 4)
    head[8] = UTF8MB4
    if (this.at.tls) {
      if (!(caps & CAP.SSL)) throw new Error('This server does not offer encrypted connections. Turn TLS off to connect to it.')
      this.send(head)
      await this.wire.secure(this.at.host, this.at.tls)
    }
    const auth = scrambled(plugin, password, scramble)
    this.send(Buffer.concat([
      head, Buffer.from(`${user}\0`, 'utf8'), lenenc(auth.length), auth,
      database ? Buffer.from(`${database}\0`, 'utf8') : Buffer.alloc(0), Buffer.from(`${plugin}\0`),
    ]))

    for (;;) {
      const answer = await this.read()
      if (answer[0] === 0x00) return
      if (answer[0] === 0xff) throw serverError(answer)
      if (answer[0] === 0xfe) { // switch to another plugin
        const s = new Reader(answer.subarray(1))
        plugin = s.nul()
        scramble = s.rest()
        if (scramble[scramble.length - 1] === 0) scramble = scramble.subarray(0, -1)
        this.send(scrambled(plugin, password, scramble))
        continue
      }
      if (answer[0] === 0x01) { // more data for the plugin
        const data = answer.subarray(1)
        if (plugin === 'caching_sha2_password' && data[0] === 0x03) continue // the cached password matched; OK follows
        if (plugin === 'caching_sha2_password' && data[0] === 0x04) { this.send(this.at.tls ? Buffer.from(`${password}\0`, 'utf8') : Buffer.from([0x02])); continue } // ask for the key
        // The server's public key: send the password encrypted with it.
        const key = data.toString('utf8')
        if (!key.includes('PUBLIC KEY')) throw new Error('The server asked for something DevFlow does not understand while signing in.')
        const secret = xor(Buffer.from(`${password}\0`, 'utf8'), scramble)
        this.send(crypto.publicEncrypt({ key, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING }, secret))
        continue
      }
      throw new Error('Unexpected answer from the server while signing in.')
    }
  }

  /**
   * Runs one or more statements. Each result: { columns: [{ name, type }], rows: (string|null)[][], affected, insertId,
   * command }. Past `maxRows` a result's rows are counted but not kept (`truncated`).
   */
  async query(sql, { maxRows = 1000 } = {}) {
    this.seq = 0
    this.send(Buffer.concat([Buffer.from([0x03]), Buffer.from(sql, 'utf8')]))
    const results = []
    for (;;) {
      const first = await this.read()
      if (first[0] === 0xff) { const error = serverError(first); error.results = results; throw error }
      if (first[0] === 0x00) {
        const r = new Reader(first); r.u8()
        const affected = r.lenenc(), insertId = r.lenenc(), status = r.u16()
        results.push({ columns: [], rows: null, affected, insertId, command: 'OK' })
        if (status & MORE_RESULTS) continue
        return results
      }
      if (first[0] === 0xfb) throw new Error('LOAD DATA LOCAL is not allowed here.')
      const count = new Reader(first).lenenc()
      const columns = []
      const binary = []
      for (let i = 0; i < count; i++) {
        const c = new Reader(await this.read())
        c.lenencText(); c.lenencText(); const table = c.lenencText(); c.lenencText(); const name = c.lenencText(); c.lenencText(); c.lenenc()
        const charset = c.u16(); c.u32(); const type = c.u8()
        columns.push({ name, table, type: NUMBER_TYPES.has(type) ? 'number' : DATE_TYPES.has(type) ? 'date' : type === JSON_TYPE ? 'json' : charset === 63 && BLOB_TYPES.has(type) ? 'binary' : 'text' })
        binary.push(charset === 63 && BLOB_TYPES.has(type))
      }
      await this.read() // EOF after the columns
      const rows = []
      let total = 0, more = false
      for (;;) {
        const p = await this.read()
        if (p[0] === 0xfe && p.length < 9) { const r = new Reader(p); r.u8(); r.u16(); more = !!(r.u16() & MORE_RESULTS); break }
        if (p[0] === 0xff) { const error = serverError(p); error.results = results; throw error }
        total++
        if (rows.length >= maxRows) continue
        const r = new Reader(p)
        rows.push(columns.map((_, i) => { const v = r.lenencBytes(); return v === null ? null : binary[i] ? hex(v) : v.toString('utf8') }))
      }
      results.push({ columns, rows, total, truncated: total > rows.length, command: 'SELECT' })
      if (!more) return results
    }
  }

  /** Stops what is running on this connection, from another one. */
  async cancel() {
    const other = await MySql.connect(this.at)
    try { await other.query(`KILL QUERY ${Number(this.thread)}`) } finally { other.close() }
  }

  get closed() { return this.wire.closed }
  close() {
    try { if (!this.wire.closed) { this.seq = 0; this.send(Buffer.from([0x01])) } } catch { /* gone already */ }
    this.wire.close()
  }
}

const hex = bytes => (bytes.length > 64 ? `0x${bytes.subarray(0, 64).toString('hex')}… (${bytes.length} bytes)` : `0x${bytes.toString('hex')}`)

/** Quoting for statements DevFlow writes itself. */
export const mysqlName = name => `\`${String(name).replace(/`/g, '``')}\``
export const mysqlValue = value => (value === null || value === undefined ? 'NULL'
  : `'${String(value).replace(/\\/g, '\\\\').replace(/\0/g, '\\0').replace(/'/g, "''")}'`)
