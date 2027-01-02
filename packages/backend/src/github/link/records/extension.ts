import type { Exchange, Peer, ClientSide, Item, Row } from './types'
import { recordShape, hashOf, tableOf, merges, lasting, noteGone, SHARED } from './shape'
import { readRow } from './store'
import { mergeRows, firstMeeting } from './merge'

/** The extension's half of the exchange: it greets, takes what the app has, and sends what changed here. */
export function extensionSide({ env, listWorkspaces, storeOf }: Exchange) {
  async function greet(peer: Peer, ws: string) {
    const store = await storeOf(ws)
    if (!store) return
    peer.mine.set(ws, { ready: false, hashes: new Map(), dirty: new Set(), pending: null, refused: new Map(), gone: new Map() })
    await store.run(async tx => {
      const have = [...await tx.bases()].map(([k, b]) => [k, b.hash] as [string, string])
      peer.send({ type: 'rec', ws, op: 'hello', shape: recordShape(), id: await tx.peer(), have })
    })
  }
  const greetAll = async (peer: Peer) => { for (const w of await listWorkspaces()) if (!peer.mine.has(w.id)) await greet(peer, w.id) }

  /** What the app has now. `sent`: what it was sent, when this is its answer to that. */
  async function takeRows(ws: string, s: ClientSide, rows: Item[], sent?: Map<string, Row | null>) {
    const store = await storeOf(ws)
    if (!store) return
    const touched = new Set<string>()
    await store.run(async tx => {
      for (const { key, row: theirs, unsaved, refused } of rows) {
        // Already on its way there: the answer to that has this in it.
        if (!sent && s.pending?.has(key)) continue
        const row = readRow(key, theirs)
        if (row === undefined) continue
        const here = await tx.get(key), h = hashOf(here), t = hashOf(theirs)
        const met = sent ? true : s.hashes.has(key)
        const from = sent ? hashOf(sent.get(key) ?? null) : s.hashes.get(key) ?? ''
        let next = here
        if (refused) s.refused.set(key, h)
        else if (h === t) next = here
        else if (met ? h === from : here === null) next = row
        else if (met && t === from) next = here
        else if (here === null) next = row // deleted here, changed there
        else if (row !== null) {
          const base = sent ? sent.get(key) ?? null : (await tx.base(key))?.value ?? null
          const r = met ? mergeRows(key, base, row, here) : firstMeeting(key, here, row, await tx.saved(key, here), !unsaved)
          next = r.row
          for (const c of r.conflicts) { await tx.put(`conflicts/${c.id}`, c); s.dirty.add('conflicts') }
        }
        const n = hashOf(next)
        if (next === null) noteGone(s.gone, key, here)
        if (n !== h) { await tx.put(key, next); touched.add(tableOf(key)) }
        if (n !== t) s.dirty.add(tableOf(key))
        if (theirs === null) { s.hashes.delete(key); await tx.setBase(key, null) }
        else { s.hashes.set(key, t); await tx.setBase(key, { hash: t, ...(merges(key) ? { value: theirs } : {}) }) }
      }
    })
    if (touched.size) env.took(ws, [...touched])
  }

  async function push(peer: Peer, ws: string) {
    const s = peer.mine.get(ws)
    if (!s?.ready || s.pending || !s.dirty.size) return
    const store = await storeOf(ws)
    if (!store) return
    const tables = store.tables.filter(t => s.dirty.has(t))
    s.dirty.clear()
    const rows: Item[] = []
    await store.run(async tx => {
      const add = async (key: string, row: Row | null) => {
        const b = s.hashes.has(key) ? await tx.base(key) : undefined
        rows.push({ key, row, was: s.hashes.get(key) ?? null, ...(b?.value !== undefined ? { base: b.value } : {}) })
      }
      for (const t of tables) {
        const here = new Set<string>()
        for (const [key, row] of await tx.all(t)) {
          here.add(key)
          const h = hashOf(row)
          if (s.hashes.get(key) !== h && s.refused.get(key) !== h) await add(key, row)
        }
        for (const key of s.hashes.keys()) if (tableOf(key) === t && !here.has(key) && !lasting(key)) await add(key, null)
      }
    })
    if (rows.length) {
      s.pending = new Map(rows.map(r => [r.key, r.row]))
      peer.send({ type: 'rec', ws, op: 'push', rows })
    } else if (ws === SHARED) await greetAll(peer)
  }

  return { greet, greetAll, takeRows, push }
}
