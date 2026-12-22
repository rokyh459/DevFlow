import { createReadStream, createWriteStream } from 'node:fs'
import { once } from 'node:events'
import { finished } from 'node:stream/promises'
import { createGzip } from 'node:zlib'
import { randomUUID } from 'node:crypto'
import { open } from './mongo.js'

/**
 * MongoDB backups in the format of `mongodump --archive --gzip`, so either can read the other's. An archive is a magic
 * number, a header, a document about each collection, then blocks of documents, each led by whose they are.
 */
const MAGIC = Buffer.from([0x6d, 0xe2, 0x99, 0x81]), END = Buffer.alloc(4, 0xff)
export const isArchive = head => head.subarray(0, 4).equals(MAGIC)

/* The checksum mongorestore wants for each collection: CRC-64 (ECMA), in two halves since numbers here hold 53 bits. */
const HI = new Uint32Array(256), LO = new Uint32Array(256)
for (let i = 0; i < 256; i++) {
  let hi = 0, lo = i
  for (let k = 0; k < 8; k++) { const odd = lo & 1; lo = ((lo >>> 1) | (hi << 31)) >>> 0; hi >>>= 1; if (odd) { hi = (hi ^ 0xc96c5795) >>> 0; lo = (lo ^ 0xd7870f42) >>> 0 } }
  HI[i] = hi; LO[i] = lo
}
class Crc {
  hi = 0xffffffff; lo = 0xffffffff
  add(b) { let { hi, lo } = this; for (let i = 0; i < b.length; i++) { const n = (lo ^ b[i]) & 255; lo = ((lo >>> 8) | (hi << 24)) ^ LO[n]; hi = (hi >>> 8) ^ HI[n] } this.hi = hi >>> 0; this.lo = lo >>> 0 }
  /** Low and high, as signed halves. */
  get halves() { return [~this.lo, ~this.hi] }
}

const inside = name => /^system\./.test(name) && name !== 'system.js'

export async function save(server, database, to, { table, data = true }) {
  const { client, BSON } = await open(server)
  try {
    const { EJSON, Int32, Long } = BSON, db = client.db(database)
    const all = (await db.listCollections().toArray()).filter(c => (table ? c.name === table : !inside(c.name))).sort((a, b) => (a.name < b.name ? -1 : 1))
    if (table && !all.length) throw new Error(`There is no collection ${table}.`)
    const file = createWriteStream(to), zip = createGzip({ level: 6 })
    const done = Promise.all([finished(file), finished(zip)])
    done.catch(() => {})
    zip.pipe(file)
    file.on('error', e => zip.destroy(e))
    const write = async b => { if (!zip.write(b)) await Promise.race([once(zip, 'drain'), done]) }
    const doc = d => BSON.serialize(d)
    // mongorestore compares this with its own server's, and refuses an archive without one.
    const version = await client.db('admin').command({ buildInfo: 1 }).then(i => i.version, () => '7.0.0')
    await write(MAGIC)
    await write(doc({ concurrent_collections: new Int32(1), version: '0.1', server_version: version, tool_version: '100.10.0' }))
    for (const c of all) {
      const indexes = c.type === 'view' ? [] : await db.collection(c.name).listIndexes({ promoteValues: false }).toArray()
      await write(doc({ db: database, collection: c.name, metadata: EJSON.stringify({ options: c.options ?? {}, indexes, ...(c.info?.uuid ? { uuid: c.info.uuid.toString('hex').replaceAll('-', '') } : {}), collectionName: c.name, type: c.type }, { relaxed: false }), size: new Int32(0), type: c.type }))
    }
    await write(END)
    for (const c of all) {
      const name = c.type === 'timeseries' ? `system.buckets.${c.name}` : c.name, crc = new Crc()
      const lead = (EOF, CRC) => doc({ db: database, collection: name, EOF, CRC })
      await write(lead(false, Long.ZERO))
      if (data && c.type !== 'view') for await (const raw of db.collection(name).find({}, { raw: true, sort: { $natural: 1 } })) { crc.add(raw); await write(raw) }
      await write(END); await write(lead(true, new Long(...crc.halves))); await write(END)
    }
    zip.end()
    await done
  } finally { await client.close() }
}

/** Reads an archive as { db, collection, … } leads, documents and ends, checking it is whole. */
async function* read(file, BSON) {
  let buffer = Buffer.alloc(0), started = false
  const cut = () => new Error('This archive is damaged or cut short')
  for await (const chunk of createReadStream(file, { highWaterMark: 1 << 20 })) {
    buffer = buffer.length ? Buffer.concat([buffer, chunk]) : chunk
    let at = 0
    if (!started) { at = 4; started = true }
    while (buffer.length - at >= 4) {
      const size = buffer.readInt32LE(at)
      if (size === -1) { yield null; at += 4; continue }
      if (size < 5 || size > 48 * 1024 * 1024) throw cut()
      if (buffer.length - at < size) break
      yield buffer.subarray(at, at + size)
      at += size
    }
    buffer = buffer.subarray(at)
  }
  if (buffer.length) throw cut()
}

/** A document as the driver can write it again. JavaScript moves keys that are whole numbers to the front, so one with such keys is kept as a Map. */
function reviver(BSON) {
  const exact = { promoteValues: false, bsonRegExp: true, useBigInt64: false }
  const moved = v => {
    if (Array.isArray(v)) return v.some(moved)
    if (!v || typeof v !== 'object' || v._bsontype || v instanceof Date || ArrayBuffer.isView(v)) return false
    const keys = Object.keys(v)
    return (keys.length > 1 && /^\d+$/.test(keys[0])) || keys.some(k => moved(v[k]))
  }
  const map = (raw, list) => {
    const got = list ? [] : new Map()
    for (const [type, nameAt, nameLength, at, length] of BSON.onDemand.parseToElements(raw)) {
      const name = Buffer.from(raw.buffer, raw.byteOffset + nameAt, nameLength).toString('utf8'), value = raw.subarray(at, at + length)
      let v
      if (type === 3 || type === 4) v = map(value, type === 4)
      else { // On its own, as the only field of a document.
        const one = Buffer.alloc(length + 8)
        one.writeInt32LE(one.length, 0); one[4] = type; one[5] = 118; value.copy(one, 7)
        v = BSON.deserialize(one, exact).v
      }
      if (list) got.push(v); else got.set(name, v)
    }
    return got
  }
  return raw => { const d = BSON.deserialize(raw, exact); return moved(d) ? map(raw, false) : d }
}

/** Every collection is loaded under a name of its own first and takes its place only once all of them are there. */
export async function load(server, database, file, replace) {
  const { client, BSON } = await open(server), tag = `devflow_restore_${randomUUID().slice(0, 8)}_`
  const { EJSON, Long } = BSON, db = client.db(database), revive = reviver(BSON)
  const made = [], late = []
  let swapping = false
  try {
    const there = new Map((await db.listCollections({}, { nameOnly: true }).toArray()).filter(c => !inside(c.name)).map(c => [c.name, c.type]))
    const metas = new Map(), ended = new Set(), sums = new Map()
    let place = 'header', lead = null, batch = [], size = 0
    const target = name => (name.startsWith('system.buckets.') ? `system.buckets.${tag}${name.slice(15)}` : tag + name)
    const flush = async () => {
      if (!batch.length) return
      const docs = batch; batch = []; size = 0
      await db.collection(target(lead.collection)).insertMany(docs, { forceServerObjectId: true, ...(lead.collection.startsWith('system.') ? {} : { bypassDocumentValidation: true }) })
    }
    const prepare = async () => {
      if (!metas.size) return
      const dbs = [...new Set([...metas.values()].map(m => m.db))]
      const from = dbs.length === 1 ? dbs[0] : dbs.includes(database) ? database : null
      if (from === null) throw new Error(`This archive holds several databases (${dbs.slice(0, 4).join(', ')}). Export the one you want by itself`)
      for (const [key, m] of metas) if (m.db !== from) metas.delete(key)
      const same = [...metas.values()].map(m => m.collection).filter(n => there.has(n))
      if (same.length && !replace) throw new Error(`${same.slice(0, 3).join(', ')}${same.length > 3 ? ` and ${same.length - 3} more` : ''} ${same.length === 1 ? 'is' : 'are'} already here. Choose to replace everything, or drop ${same.length === 1 ? 'it' : 'them'} first`)
      for (const m of metas.values()) {
        const info = m.metadata ? EJSON.parse(m.metadata, { relaxed: false }) : {}
        m.options = info.options ?? {}; m.indexes = info.indexes ?? []; m.type = m.type || info.type || (m.options.viewOn ? 'view' : 'collection')
        if (m.type === 'view') { late.push(m); continue }
        const { idIndex: _, ...options } = m.options
        if (m.type === 'timeseries' && options.timeseries?.granularity) delete options.timeseries.bucketMaxSpanSeconds
        await db.command({ create: tag + m.collection, ...options })
        made.push(m)
      }
    }
    for await (const raw of read(file, BSON)) {
      if (place === 'header') { place = 'about'; continue }
      if (place === 'about') {
        if (raw) { const m = BSON.deserialize(raw); if (!inside(m.collection)) metas.set(`${m.db}.${m.collection}`, m) } else { await prepare(); place = 'lead' }
        continue
      }
      if (place === 'lead') {
        if (!raw) continue
        lead = BSON.deserialize(raw, { promoteLongs: false })
        lead.key = `${lead.db}.${lead.collection.replace(/^system\.buckets\./, '')}`
        if (!sums.has(lead.key)) sums.set(lead.key, new Crc())
        if (lead.EOF) {
          ended.add(lead.key)
          if (metas.has(lead.key) && !new Long(...sums.get(lead.key).halves).equals(lead.CRC)) throw new Error(`${lead.collection} in this archive is damaged`)
        }
        place = 'documents'
        continue
      }
      if (!raw) { await flush(); place = 'lead'; continue }
      if (!metas.has(lead.key)) continue
      sums.get(lead.key).add(raw)
      batch.push(revive(raw)); size += raw.length
      if (batch.length >= 1000 || size > 8 * 1024 * 1024) await flush()
    }
    if (place === 'header' || place === 'about' || [...metas].some(([key, m]) => m.type !== 'view' && !ended.has(key))) throw new Error('This archive is damaged or cut short')
    for (const m of made) {
      const indexes = m.indexes.filter(i => i.name !== '_id_').map(({ ns: _, ...i }) => i)
      if (indexes.length) await db.command({ createIndexes: tag + m.collection, indexes })
    }
    // All of it is here. From now on names only change hands.
    swapping = replace
    if (replace) for (const [name, type] of there) if (type !== 'collection' || !made.some(m => m.collection === name && m.type === 'collection')) await db.collection(name).drop()
    for (const m of made) {
      if (m.type !== 'timeseries') { await db.collection(tag + m.collection).rename(m.collection, { dropTarget: replace }); continue }
      // A time series can't be renamed: it is made again, and its buckets copied.
      const { timeseries, ...options } = m.options
      await db.command({ create: m.collection, timeseries, ...options })
      for (const { name, ...i } of m.indexes) await db.command({ createIndexes: m.collection, indexes: [{ name, ...i }] })
      let some = []
      const add = async () => { if (some.length) await db.collection(`system.buckets.${m.collection}`).insertMany(some, { forceServerObjectId: true }); some = [] }
      for await (const raw of db.collection(`system.buckets.${tag}${m.collection}`).find({}, { raw: true })) { some.push(revive(raw)); if (some.length >= 200) await add() }
      await add()
      await db.collection(tag + m.collection).drop()
    }
    // A view may look at another view; MongoDB makes one whatever it looks at.
    for (const m of late) await db.command({ create: m.collection, ...m.options })
  } catch (error) {
    for (const m of made) await db.collection(tag + m.collection).drop().catch(() => {})
    throw swapping ? Object.assign(error, { lost: true }) : error
  } finally { await client.close() }
}
