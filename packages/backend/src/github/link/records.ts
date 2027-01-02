import type { Exchange } from './records/types'
import { appSide } from './records/app'
import { extensionSide } from './records/extension'
import Dexie from 'dexie'
import { deleteWorkspace, LIST_KEY, listWorkspaces as allWorkspaces } from '@devflow/core/workspace/registry'
import { databaseName, databaseOf, keyWorkspace } from '@devflow/core/workspace/scope'
import { type RecordsEnv, type ClientSide, type Peer, type Store, type Msg, PAUSE } from './records/types'
import { sharedStore, workspaceStore } from './records/store'
import { SHARED, SHARED_TABLES, TABLES, SETTINGS } from './records/shape'

/*
 * Projects, tasks, notes, docs and the rest, the same in the extension and the desktop app, live and without GitHub.
 *
 * The app decides, so the two can't disagree for long. The extension keeps, for every record, what the app last had
 * (`linkBase`). It sends what differs from that; the app takes it, or merges it with a change of its own, and answers
 * with what it has now. The app sends the extension whatever changed there. Meeting again after one was closed is the
 * same: the extension says what it last knew, and each sends what is new.
 *
 * A delete is only "gone, and it was here before". Data that was wiped has another `id` than the one the extension
 * knew, so that is a first meeting, where nothing is deleted.
 */

export function createRecords(env: RecordsEnv) {
  const peers = new Set<Peer>()
  const area = env.area ?? chrome.storage.local
  const databases = env.database ?? databaseOf
  const listWorkspaces = env.workspaces ?? allWorkspaces
  const sharedOnly = sharedStore(area, listWorkspaces, env.removeWorkspace ?? deleteWorkspace)
  /** Null for a workspace that isn't here: opening its database would make it. */
  const storeOf = async (ws: string): Promise<Store | null> =>
    ws === SHARED ? sharedOnly : (await listWorkspaces()).some(w => w.id === ws) ? workspaceStore(databases(ws)) : null

  let turn: Promise<unknown> = Promise.resolve()
  const inTurn = (fn: () => Promise<unknown>) => (turn = turn.then(fn).catch(e => console.warn('[DevFlow] link:', (e as Error).message)))

  /**
   * Something went wrong halfway through a workspace: the two go over what each has again, as when they first meet. Without
   * that, a change that was noticed already is never sent, or an answer is waited for that won't come. Each time after a
   * longer pause, and not for ever.
   */
  const failed = new Map<string, { times: number; at: number }>()
  function startOver(peer: Peer, ws: string, e: unknown) {
    const last = failed.get(ws), times = last && Date.now() - last.at < 60_000 ? last.times + 1 : 1
    failed.set(ws, { times, at: Date.now() })
    console.warn(`[DevFlow] link: ${(e as Error).message}${times > 5 ? '' : ' Starting over.'}`)
    if (times > 5) return
    setTimeout(() => void inTurn(async () => {
      if (!peers.has(peer)) return
      if (env.role === 'extension') return greet(peer, ws)
      peer.seen.delete(ws)
      peer.send({ type: 'rec', ws, op: 'again' })
    }), 100 * 2 ** times)
  }

  /** The extension: once no more comes, as what was in a deleted project may be deleted by a later message. */
  const settling = new Map<string, ReturnType<typeof setTimeout>>()
  function settleSoon(ws: string, s: ClientSide) {
    clearTimeout(settling.get(ws))
    settling.set(ws, setTimeout(() => {
      settling.delete(ws)
      void inTurn(async () => { const gone = s.gone; s.gone = new Map(); await env.settle?.(ws, gone) })
    }, PAUSE * 5))
  }

  const ctx: Exchange = { env, peers, databases, listWorkspaces, storeOf }
  const { hello, takePush, tellRows, tellBacked } = appSide(ctx)
  const { greet, greetAll, takeRows, push } = extensionSide(ctx)

  async function receive(peer: Peer, m: Msg) {
    if (env.role === 'app') {
      if (m.op === 'hello') await hello(peer, m)
      else if (m.op === 'push') await takePush(peer, m)
      return
    }
    if (m.op === 'old') { env.state?.('old'); return }
    const s = peer.mine.get(m.ws)
    if (!s) return
    if (m.op === 'again') await greet(peer, m.ws)
    else if (m.op === 'welcome') {
      await (await storeOf(m.ws))?.run(async tx => {
        if (m.fresh) await tx.clearBases()
        await tx.peer(m.id)
        s.hashes = new Map([...await tx.bases()].map(([k, b]) => [k, b.hash]))
      })
    } else if (m.op === 'rows') await takeRows(m.ws, s, m.rows)
    else if (m.op === 'ready') {
      s.ready = true
      s.dirty = new Set(m.ws === SHARED ? SHARED_TABLES : TABLES)
      env.state?.('on')
    } else if (m.op === 'pushed' && s.pending) {
      const sent = s.pending, changed = new Map(m.rows.map(r => [r.key, r]))
      await takeRows(m.ws, s, [...sent].map(([key, row]) => changed.get(key) ?? { key, row }), sent)
      s.pending = null
      if (m.ws === SHARED) await greetAll(peer)
    } else if (m.op === 'backed') env.backed?.(m.ws, m.config, m.shas)
    await push(peer, m.ws)
    if (s.gone.size) settleSoon(m.ws, s)
  }

  /* Noticing changes: Dexie says which tables of which database were written, also by a page. */

  const dirty = new Map<string, Set<string>>()
  let timer: ReturnType<typeof setTimeout> | null = null
  function changed(ws: string, tables: string[]) {
    if (!peers.size) return
    const set = dirty.get(ws) ?? new Set<string>()
    for (const t of tables) set.add(t)
    dirty.set(ws, set)
    timer ??= setTimeout(() => {
      timer = null
      const all = [...dirty]
      dirty.clear()
      void inTurn(async () => {
        for (const [w, set] of all) {
          if (env.role === 'app') {
            try {
              await tellRows(w, [...set])
              if (set.has('backup')) await tellBacked(w, peers, false)
            } catch (e) { for (const p of peers) if (p.seen.has(w)) startOver(p, w, e) }
          } else for (const p of peers) {
            const s = p.mine.get(w)
            if (s) for (const t of set) s.dirty.add(t)
            await push(p, w).catch(e => startOver(p, w, e))
          }
        }
      })
    }, PAUSE)
  }
  const nameOf = (ws: string) => (env.database ? env.database(ws).name : databaseName(ws))
  const onMutated = (parts: Record<string, unknown>) => {
    const found = new Map<string, Set<string>>()
    for (const part of Object.keys(parts)) {
      const [, name, table] = /^idb:\/\/(.+)\/([^/]+)\/[^/]*$/.exec(part) ?? []
      if (table && TABLES.includes(table)) found.set(name, (found.get(name) ?? new Set()).add(table))
    }
    if (found.size && peers.size) void listWorkspaces().then(list => { for (const w of list) { const t = found.get(nameOf(w.id)); if (t) changed(w.id, [...t]) } })
  }
  Dexie.on('storagemutated', onMutated as never)

  return {
    /** chrome.storage.local changed. */
    storageChanged(keys: string[]) {
      if (keys.includes(LIST_KEY)) changed(SHARED, SHARED_TABLES)
      else if (keys.some(k => SETTINGS.some(s => keyWorkspace(k, s) !== null))) changed(SHARED, ['settings'])
    },
    /** The other side, reached through `send`. The extension begins, with `start`, each time the app comes up. */
    attach(send: (m: Msg) => void) {
      const peer: Peer = { send, seen: new Map(), mine: new Map() }
      return {
        start() { peers.add(peer); if (env.role === 'extension') { peer.mine.clear(); void inTurn(() => greet(peer, SHARED)) } },
        receive: (m: Msg) => inTurn(() => receive(peer, m).catch(e => startOver(peer, m.ws, e))),
        stop() { if (peers.delete(peer) && !peers.size) env.state?.(null); peer.seen.clear(); peer.mine.clear() },
      }
    },
    /** Tests: everything that was asked for is done. */
    idle: () => turn,
    end() { Dexie.on('storagemutated').unsubscribe(onMutated as never); if (timer) clearTimeout(timer); settling.forEach(clearTimeout) },
  }
}
export type Records = ReturnType<typeof createRecords>
