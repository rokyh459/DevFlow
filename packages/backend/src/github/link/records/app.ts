import type { EntityRecord } from '@devflow/core/model/schemas'
import type { Exchange, Peer, Msg, Item, Row } from './types'
import { recordShape, hashOf, lasting, noteGone, SHARED, tableOf, typeOf } from './shape'
import { sendRows } from './send'
import { readRow } from './store'
import { mergeRows } from './merge'

/** The app's half of the exchange: it has the last word, and tells every browser what changed. */
export function appSide({ env, peers, databases, storeOf }: Exchange) {
  async function hello(peer: Peer, m: Extract<Msg, { op: 'hello' }>) {
    if (m.shape !== recordShape()) { env.state?.('old'); return peer.send({ type: 'rec', ws: m.ws, op: 'old' }) }
    const store = await storeOf(m.ws)
    if (!store) return
    await store.run(async tx => {
      const id = await tx.id(), fresh = m.id !== id
      const had = new Map(fresh ? [] : m.have)
      const hashes = new Map<string, string>(), rows: Item[] = []
      for (const table of store.tables) for (const [key, row] of await tx.all(table)) {
        const h = hashOf(row)
        hashes.set(key, h)
        if (had.get(key) !== h) rows.push({ key, row, ...(fresh && !(await tx.saved(key, row)) ? { unsaved: true } : {}) })
      }
      for (const key of had.keys()) if (!hashes.has(key) && !lasting(key)) rows.push({ key, row: null })
      peer.seen.set(m.ws, { id, hashes })
      peer.send({ type: 'rec', ws: m.ws, op: 'welcome', id, fresh })
      sendRows(peer, m.ws, rows)
      peer.send({ type: 'rec', ws: m.ws, op: 'ready' })
    })
    env.state?.('on')
    if (m.ws !== SHARED) await tellBacked(m.ws, [peer])
  }

  async function takePush(peer: Peer, m: Extract<Msg, { op: 'push' }>) {
    const store = await storeOf(m.ws), seen = peer.seen.get(m.ws)
    if (!store || !seen) return peer.send({ type: 'rec', ws: m.ws, op: 'again' })
    const touched = new Set<string>(), gone = new Map<string, EntityRecord>()
    const answer = await store.run(async tx => {
      if ((await tx.id()) !== seen.id) return null
      const out: Item[] = []
      for (const { key, row: raw, base = null, was } of m.rows) {
        const here = await tx.get(key), h = hashOf(here)
        const row = readRow(key, raw)
        if (row === undefined) { out.push({ key, row: here, refused: true }); seen.hashes.set(key, h); continue }
        let next = here
        if (hashOf(row) === h || (row === null && lasting(key))) next = here
        else if (here === null || h === (was ?? '')) next = row
        else if (row !== null) {
          const r = mergeRows(key, base, here, row)
          next = r.row
          for (const c of r.conflicts) { await tx.put(`conflicts/${c.id}`, c); touched.add('conflicts') }
        } // deleted there, changed here: the change wins
        const n = hashOf(next)
        if (next === null) noteGone(gone, key, here)
        if (n !== h) { await tx.put(key, next); touched.add(tableOf(key)) }
        if (next === null) seen.hashes.delete(key); else seen.hashes.set(key, n)
        if (n !== hashOf(raw)) out.push({ key, row: next })
      }
      return out
    })
    if (!answer) return peer.send({ type: 'rec', ws: m.ws, op: 'again' })
    peer.send({ type: 'rec', ws: m.ws, op: 'pushed', rows: answer })
    if (!touched.size) return
    env.took(m.ws, [...touched])
    if ([...touched].some(t => t in typeOf)) await env.settle?.(m.ws, gone)
    // Other browsers with the extension, and what was put in order just now.
    await tellRows(m.ws, Object.keys(typeOf).some(t => touched.has(t)) ? [...new Set([...touched, ...Object.keys(typeOf)])] : [...touched])
  }

  async function tellRows(ws: string, tables: string[]) {
    const there = [...peers].filter(p => p.seen.has(ws))
    const store = there.length ? await storeOf(ws) : null
    if (!store) return
    await store.run(async tx => {
      const id = await tx.id()
      const now = new Map<string, Map<string, [string, Row]>>()
      for (const t of tables) if (store.tables.includes(t)) now.set(t, new Map((await tx.all(t)).map(([k, r]) => [k, [hashOf(r), r]])))
      for (const peer of there) {
        const seen = peer.seen.get(ws)
        if (!seen) continue // it left meanwhile
        if (seen.id !== id) { peer.seen.delete(ws); peer.send({ type: 'rec', ws, op: 'again' }); continue }
        const rows: Item[] = []
        for (const t of now.values()) for (const [key, [h, row]] of t) if (seen.hashes.get(key) !== h) { rows.push({ key, row }); seen.hashes.set(key, h) }
        for (const key of [...seen.hashes.keys()]) if (now.get(tableOf(key))?.has(key) === false && !lasting(key)) { rows.push({ key, row: null }); seen.hashes.delete(key) }
        sendRows(peer, ws, rows)
      }
    })
  }

  const toldBacked = new Map<string, string>()
  async function tellBacked(ws: string, to: Iterable<Peer>, again = true) {
    if (!(await storeOf(ws))) return
    const db = databases(ws)
    const c = await db.backup.get('backup')
    if (!c?.lastSyncAt || (!again && toldBacked.get(ws) === c.lastSyncAt)) return
    toldBacked.set(ws, c.lastSyncAt)
    const shas = Object.fromEntries((await db.syncBase.toArray()).filter(b => !b.ignored).map(b => [b.path, b.sha]))
    for (const p of to) if (p.seen.has(ws)) p.send({ type: 'rec', ws, op: 'backed', shas, config: { owner: c.owner, repo: c.repo, branch: c.branch, lastCommit: c.lastCommit, lastSyncAt: c.lastSyncAt, lastPushedAt: c.lastPushedAt ?? null } })
  }

  return { hello, takePush, tellRows, tellBacked }
}
