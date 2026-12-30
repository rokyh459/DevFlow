import { ulid } from 'ulid'
import { flushStorage, seal, unseal, vaultKey } from '../vault'
import type { DbServer } from './types'
import { send, DbError } from './call'
import { isFound, apartKey, loadScan, setScan, placeKey } from './found'

/* ── The servers this computer knows ── */

export const SERVERS_KEY = 'devflow_db_servers'

/** As stored: the password sealed (vault.ts). `sealed` stays on a server only while it can't be opened. */
type Stored = DbServer & { sealed?: string }
/** The key secrets are sealed with (vault.ts), from the helper. */
export const secretKey = () => vaultKey(() => send<{ key?: string }>({ op: 'secretKey' }).then(r => r.key ?? (() => { throw new DbError('The helper on this computer is too old to keep passwords safe. Restart the browser, or run its installer again.', 'old-helper') })()))
/** One change to the list at a time, whichever page makes it. */
const alone = <T>(work: () => Promise<T>): Promise<T> => (typeof navigator !== 'undefined' && navigator.locks ? navigator.locks.request(SERVERS_KEY, work) as Promise<T> : work())

async function open(): Promise<Stored[]> {
  const got = await chrome.storage.local.get(SERVERS_KEY), list = Array.isArray(got[SERVERS_KEY]) ? got[SERVERS_KEY] as Stored[] : []
  if (!list.some(s => s.sealed)) return list
  const key = await secretKey().catch(() => null)
  return Promise.all(list.map(async s => {
    if (!s.sealed) return s
    const password = key && await unseal(key, s.id, s.sealed).catch(() => null)
    if (password === null) return { ...s, password: '' }
    const { sealed: _, ...rest } = s
    return { ...rest, password }
  }))
}
/** Written with every password sealed. Without the key nothing new is written in the clear: it fails instead. */
async function store(servers: Stored[]) {
  const key = servers.some(s => s.password) ? await secretKey() : null
  await chrome.storage.local.set({ [SERVERS_KEY]: await Promise.all(servers.map(async s => (s.password ? { ...s, password: '', sealed: await seal(key!, s.id, s.password) } : s))) })
}

let cleaning: Promise<void> | null = null
/** Seals the passwords an earlier DevFlow left in the clear, and pushes the old text out of the browser's file, which keeps what was overwritten until it is rewritten. */
const clean = () => (cleaning ??= alone(async () => {
  const got = (await chrome.storage.local.get(SERVERS_KEY))[SERVERS_KEY] as Stored[] | undefined
  if (!got?.some(s => s.password)) return
  await store(await open())
  await flushStorage(SERVERS_KEY, async () => store(await open()))
}).catch(() => { cleaning = null }))

/** The saved servers at once, without their passwords: what a page can be drawn with while those are opened. */
export async function peekServers(): Promise<DbServer[]> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return []
  const got = (await chrome.storage.local.get(SERVERS_KEY))[SERVERS_KEY] as Stored[] | undefined
  return Array.isArray(got) ? got.map(({ sealed: _, ...s }) => ({ ...s, password: '' })) : []
}
export async function loadServers(): Promise<DbServer[]> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return []
  void clean()
  return open()
}

export const saveServer = (server: Omit<DbServer, 'id' | 'createdAt'> & { id?: string }): Promise<DbServer> => alone(async () => {
  const all = await open()
  const old = server.id ? all.find(s => s.id === server.id) : undefined
  const { sealed: _, ...given } = server as Stored
  // Its projects are chosen elsewhere (linkServers), maybe while this form was open.
  const saved: DbServer = { ...given, projects: old ? old.projects : given.projects, only: old ? old.only : given.only, id: old?.id ?? ulid(), createdAt: old?.createdAt ?? new Date().toISOString() }
  // Left empty because it couldn't be opened, not because it was cleared.
  const kept: Stored = old?.sealed && !saved.password ? { ...saved, sealed: old.sealed } : saved
  await store(old ? all.map(s => (s.id === saved.id ? kept : s)) : [...all, kept])
  return saved
})
/** Several at once, as one write: two writes side by side would each lose the other's. */
export const saveServers = (added: Omit<DbServer, 'id' | 'createdAt'>[], changed: DbServer[]) => alone(async () => {
  const all = await open(), createdAt = new Date().toISOString()
  // Another tab may have scanned too and added the same ones first.
  const fresh = added.filter(a => !all.some(s => isFound(s, a)))
  const next = (s: Stored): Stored => { const c = changed.find(x => x.id === s.id); if (!c) return s; const { sealed, ...rest } = c as Stored; const kept = sealed && !rest.password ? c : rest; return { ...kept, projects: s.projects, only: s.only } }
  await store([...all.map(next), ...fresh.map(a => ({ ...a, id: ulid(), createdAt }))])
  return fresh.length
})

export interface Link { server: string; project: string; /** Only these of its databases; `[]` forgets the choice. Left out, what was chosen before stays. */ databases?: string[] }
/** Puts connections in projects and takes them out. As stored, so this needs no key. */
export const linkServers = (link: Link[], unlink: Link[]) => alone(async () => {
  const all = ((await chrome.storage.local.get(SERVERS_KEY))[SERVERS_KEY] ?? []) as Stored[]
  // What was taken out by hand stays out: said first, or a scan going on now could put it back.
  const keys = (list: Link[]) => list.flatMap(l => { const s = all.find(s => s.id === l.server); return s?.container ? [apartKey(s, l.project)] : [] }), out = keys(unlink), into = keys(link)
  if (out.length || into.length) { const { apart = [] } = await loadScan(), next = [...new Set([...apart, ...out])].filter(k => !into.includes(k)); if (next.join() !== apart.join()) await setScan({ apart: next }) }
  await chrome.storage.local.set({ [SERVERS_KEY]: all.map(s => {
    const own = (list: typeof link) => list.filter(l => l.server === s.id).map(l => l.project), out = own(unlink), into = own(link)
    if (!out.length && !into.length) return s
    const only = { ...s.only }
    for (const l of link) if (l.server === s.id && l.databases) only[l.project] = l.databases
    for (const p of Object.keys(only)) if (out.includes(p) || !only[p].length) delete only[p]
    const { only: _, ...rest } = s
    return { ...rest, projects: [...new Set([...(s.projects ?? []), ...into])].filter(p => !out.includes(p)), ...(Object.keys(only).length ? { only } : {}) }
  }) })
})

export const removeServer = (id: string) => alone(async () => {
  // Taken out as it is stored: this needs no key.
  const all = ((await chrome.storage.local.get(SERVERS_KEY))[SERVERS_KEY] ?? []) as Stored[], gone = all.find(s => s.id === id)
  // What was removed by hand stays removed: the scan doesn't bring it back. Said first, or a scan going on now could.
  if (gone && gone.source !== 'manual') await setScan({ ignored: [...new Set([...(await loadScan()).ignored, placeKey(gone)])] })
  await chrome.storage.local.set({ [SERVERS_KEY]: all.filter(s => s.id !== id) })
})
