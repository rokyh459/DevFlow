import { AUTH_KEY } from '@devflow/core/session'
import { GOOGLE_KEY } from '@devflow/core/google/auth'
import { listWorkspaces } from '@devflow/core/workspace/registry'
import { keyWorkspace, wsKey } from '@devflow/core/workspace/scope'
import { MET_KEY, type Ask, type Asks } from '@devflow/core/link/ask'
import type { Records } from './records'
import type { Msg } from './records/types'
import { canon, look, merge, readEntry, type Entry, type Kind, type Meta } from './share'

/*
 * The link between the extension and the desktop app on this computer. The background worker of each keeps one of
 * these; what carries the messages is the caller's (native messaging there, a socket here).
 *
 * Each side sends all it knows about its sign-ins (`state`), when they meet and after every change. Sending it twice
 * changes nothing, so there is nothing to confirm or to repeat.
 */

const BASES: [string, Kind][] = [[AUTH_KEY, 'github'], [GOOGLE_KEY, 'google']]
/** When each sign-in changed, by its storage key. Written together with the sign-ins that came over the link. */
export const META_KEY = 'devflow_link'

export type State = Record<string, Entry>
type Message =
  | { type: 'state'; items: State }
  | { type: 'ask'; id: string; method: keyof Asks; params: Asks[keyof Asks]['params']; workspace: string }
  | { type: 'answer'; id: string; answer: unknown }
  /** Send the sign-ins again: there is a workspace here now that they may be for. */
  | { type: 'tell' }
  /** A piece of a message too long to go in one. */
  | { type: 'part'; id: string; last: boolean; text: string }
  | Msg

export type Answers = { [M in keyof Asks]?: (params: Asks[M]['params'], workspace: string) => Promise<Asks[M]['answer'] | null> }
interface Peer { send: (m: Message) => void; live: boolean; sent: string }

const kindOf = (key: string) => BASES.find(([base]) => keyWorkspace(key, base) !== null)?.[1] ?? null
const ASK_TIMEOUT = 12_000
/** Chrome takes messages of up to 1 MB from a program; a character is at most 3 bytes of it. */
const PART = 300_000

/** `send` for messages of any length. */
export function inParts(send: (m: unknown) => void) {
  return (m: unknown) => {
    const text = JSON.stringify(m)
    if (text.length <= PART) return send(m)
    const id = crypto.randomUUID()
    for (let i = 0; i < text.length;) {
      let end = Math.min(text.length, i + PART)
      // Not through the middle of an emoji: half of one can't be sent.
      if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end--
      send({ type: 'part', id, last: end === text.length, text: text.slice(i, end) })
      i = end
    }
  }
}

/** `answers` is looked in at each question, so more can be added later. */
export function createLink(answers: Answers, publish: (items: State) => void = () => {}, records?: Records) {
  const peers = new Set<Peer>()
  const waiting = new Map<string, (a: unknown) => void>()
  let published = ''

  /** One thing at a time: reading, merging and writing must not mix. */
  let turn: Promise<unknown> = Promise.resolve()
  const inTurn = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = turn.then(fn)
    turn = run.catch(e => console.warn('[DevFlow] link:', (e as Error).message))
    return run
  }

  /** The sign-ins of this side's workspaces, and since when; notes what changed while nobody looked. */
  async function read(touched: string[] = []): Promise<State> {
    const keys = (await listWorkspaces()).flatMap(w => BASES.map(([base]) => wsKey(base, w.id)))
    const got = await chrome.storage.local.get([...keys, META_KEY])
    const metas = (got[META_KEY] ?? {}) as Record<string, Meta>
    const items: State = {}
    for (const key of keys) items[key] = look(kindOf(key)!, got[key], metas[key], Date.now(), touched.includes(key))
    const next = metasOf(items)
    if (canon(next) !== canon(metas)) await chrome.storage.local.set({ [META_KEY]: next })
    return items
  }
  const metasOf = (items: State) => Object.fromEntries(Object.entries(items).map(([k, { value: _, ...meta }]) => [k, meta]))

  function tell(items: State) {
    const text = canon(items)
    for (const p of peers) if (p.sent !== text) { p.sent = text; p.send({ type: 'state', items }) }
    if (published !== text) { published = text; publish(items) }
  }

  async function take(raw: unknown) {
    const mine = await read()
    const next: State = { ...mine }
    const write: Record<string, unknown> = {}
    const stale: string[] = []
    for (const [key, theirRaw] of Object.entries((raw ?? {}) as Record<string, unknown>)) {
      const kind = kindOf(key)
      const theirs = kind && mine[key] ? readEntry(kind, theirRaw) : null // a workspace only they have: not ours to keep
      if (!kind || !theirs) continue
      // It uses another workspace's sign-in: only where that workspace is here too.
      const of = theirs.account?.startsWith('=') ? theirs.account.slice(1) : null
      if (of && !(wsKey(AUTH_KEY, of) in mine)) continue
      next[key] = merge(kind, mine[key], theirs)
      if (canon(next[key].value) === canon(mine[key].value)) continue
      write[key] = next[key].value
      // The old token may do more, or be another account's: a fresh one is fetched when it is needed.
      if (kind === 'google') stale.push(wsKey('google_token', keyWorkspace(key, GOOGLE_KEY)!))
    }
    if (stale.length) await chrome.storage.session.remove(stale)
    // The sign-ins and their times in one write: that is how `changed` knows they came from here.
    await chrome.storage.local.set({ ...write, [META_KEY]: metasOf(next), [MET_KEY]: true })
    tell(next)
  }

  const ask: Ask = async (method, params, workspace) => {
    const live = [...peers].filter(p => p.live)
    if (!live.length) return null
    const id = crypto.randomUUID()
    return new Promise(resolve => {
      let left = live.length
      const done = (a: unknown) => { clearTimeout(timer); waiting.delete(id); resolve(a as never) }
      const timer = setTimeout(() => done(null), method === 'backup' || method === 'deadlines' ? 5 * 60_000 : ASK_TIMEOUT)
      waiting.set(id, a => { if (a || --left === 0) done(a ?? null) })
      for (const p of live) p.send({ type: 'ask', id, method, params, workspace })
    })
  }

  return {
    ask,
    /** chrome.storage.local changed. */
    changed(keys: string[]) {
      records?.storageChanged(keys)
      if (keys.includes(META_KEY)) return // came over the link, or only the times
      const touched = keys.filter(kindOf)
      if (touched.length) void inTurn(async () => tell(await read(touched))).catch(() => {})
    },
    /** A message kept for this side while it wasn't running. */
    offline: (m: unknown) => (((m as Message)?.type === 'state') ? inTurn(() => take((m as { items: State }).items)).catch(() => {}) : Promise.resolve()),
    /** Send what this side has, to whoever is there. */
    announce: () => inTurn(async () => tell(await read())).catch(() => {}),
    /** A workspace came over the link: its sign-ins can come now too. */
    again() {
      for (const p of peers) { p.sent = ''; p.send({ type: 'tell' }) }
      return this.announce()
    },
    /** The other side, reached through `send`. `live`: it runs, so it can be asked things. */
    attach(sendOne: (m: unknown) => void, live = true) {
      const send = inParts(sendOne) as Peer['send']
      const peer: Peer = { send, live, sent: '' }
      const rec = records?.attach(send)
      const parts = new Map<string, string>()
      peers.add(peer)
      void this.announce()
      if (live) rec?.start()
      const announce = () => this.announce()
      return {
        async receive(m: Message): Promise<void> {
          if (m?.type === 'part') {
            const text = (parts.get(m.id) ?? '') + m.text
            if (!m.last) { parts.set(m.id, text); return }
            parts.delete(m.id)
            return this.receive(JSON.parse(text))
          }
          if (m?.type === 'rec') return void await rec?.receive(m)
          if (m?.type === 'tell') { peer.sent = ''; return announce() }
          if (m?.type === 'state') return void await inTurn(() => take(m.items)).catch(() => {})
          if (m?.type === 'answer') return waiting.get(m.id)?.(m.answer)
          if (m?.type !== 'ask') return
          const answer = answers[m.method] as ((p: unknown, w: string) => Promise<unknown>) | undefined
          const a = answer ? await answer(m.params, String(m.workspace)).catch(() => null) : null
          send({ type: 'answer', id: m.id, answer: a })
        },
        /** It started or stopped running; a stopped one's questions aren't waited for. */
        setLive(on: boolean) { if (on !== peer.live) { if (on) rec?.start(); else rec?.stop() } peer.live = on; if (!on) for (const f of [...waiting.values()]) f(null) },
        close() { rec?.stop(); parts.clear(); peers.delete(peer); for (const f of [...waiting.values()]) f(null) },
      }
    },
  }
}
export type Link = ReturnType<typeof createLink>
