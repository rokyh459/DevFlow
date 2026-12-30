import React, { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { create } from 'zustand'
import { Archive, Database, Zap } from 'lucide-react'
import { ENGINES, db, loadServers, peekServers, SERVERS_KEY, usedBy, type Change, type DbEngine, type DbError, type DbServer } from '@devflow/core/databases/client'
import { useHoldSnapshot } from '../routing/snapshot'
import { isOn } from '@devflow/core/modules/flags'
import { useUi } from '../data/state'
import { useGhosted } from '@devflow/ui'
import './computer.css'

/** Bumped after a change, so every list on the page reads again. */
export const useDbTick = create<{ n: number; bump(): void }>(set => ({ n: 0, bump: () => set(s => ({ n: s.n + 1 })) }))
export const refreshDb = () => useDbTick.getState().bump()

/** The last answers, by key, so going back to a page shows it at once instead of building it up again. Only in memory: they are the databases' own data. */
const answers = new Map<string, unknown>()
const KEEP = 60
function remember(key: string, data: unknown) {
  answers.delete(key)
  answers.set(key, data)
  if (answers.size > KEEP) answers.delete(answers.keys().next().value!)
}

/** True while a saved connection's password is still being opened: its page is drawn already, and nothing is read yet. */
export const Opening = createContext(false)

/**
 * Reads from the helper while `key` is set; reads again on a new key, `reload()` or `refreshDb()`. Shows the last answer
 * (or what went wrong) while reading, and after a reload the picture of the page stays until the first one is in.
 * `keep: false` for an answer that is no use later.
 */
export function useLoad<T>(key: string | null, read: () => Promise<T>, { keep = true } = {}) {
  const tick = useDbTick(s => s.n), opening = useContext(Opening), idle = useGhosted() || opening
  const [again, setAgain] = useState(0)
  const [state, setState] = useState<{ key: string | null; data?: T; error?: DbError | null; loading: boolean }>({ key: null, loading: false })
  const known = () => (key ? answers.get(key) as T | undefined : undefined)
  useEffect(() => {
    if (!key || idle) return
    let live = true
    setState(s => (s.key === key ? { ...s, loading: true } : { key, data: known(), error: null, loading: true }))
    read().then(data => { if (keep) remember(key, data); if (live) setState({ key, data, error: null, loading: false }) }, (error: DbError) => { answers.delete(key); if (live && !unsaid(error)) setState({ key, error, loading: false }) })
    return () => { live = false }
    // `read` is new on every render; the key says what it reads.
  }, [key, tick, again, idle])
  const reload = useCallback(() => setAgain(n => n + 1), [])
  const same = state.key === key
  const data = same ? state.data : known(), error = same ? state.error ?? null : null
  useHoldSnapshot(key !== null && data === undefined && !error)
  return { data, error, loading: !same || state.loading, reload }
}

/** The servers saved on this computer, kept in step with chrome.storage. */
let saved: DbServer[] | undefined
/** Read again once the helper is there: it has the key to the passwords. */
const reread = new Set<() => void>()
export function useServers(): DbServer[] | undefined {
  return useKnownServers().servers
}
let peeked: DbServer[] | undefined
/** `servers` ready to connect to, and `known`: the same without their passwords until then, which is there almost at once. */
export function useKnownServers() {
  const [known, setKnown] = useState(peeked)
  useEffect(() => { if (!saved) void peekServers().then(list => { peeked = list; setKnown(list) }) }, [])
  const [servers, set] = useState(saved)
  useEffect(() => {
    const setServers = (list: DbServer[]) => { saved = list; set(list) }
    const read = () => void loadServers().then(setServers)
    read()
    reread.add(read)
    if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) return () => { reread.delete(read) }
    const listen = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && changes[SERVERS_KEY]) read()
    }
    chrome.storage.onChanged.addListener(listen)
    return () => { reread.delete(read); chrome.storage.onChanged.removeListener(listen) }
  }, [])
  useHoldSnapshot(servers === undefined)
  return { servers, known: servers ?? known }
}

/** How many databases, caches and storages a project has. Asks the helper for nothing: a project page is no reason to start it. */
export function useLinkedCount(projectId: string) {
  const [known, setKnown] = useState<DbServer[]>()
  useEffect(() => {
    let here = true
    const read = () => void peekServers().then(list => { if (here) setKnown(list) })
    read()
    if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) return () => { here = false }
    const listen = (changes: Record<string, chrome.storage.StorageChange>, area: string) => { if (area === 'local' && changes[SERVERS_KEY]) read() }
    chrome.storage.onChanged.addListener(listen)
    return () => { here = false; chrome.storage.onChanged.removeListener(listen) }
  }, [])
  return known?.filter(s => isOn(`data.${ENGINES[s.engine]?.kind}`)).flatMap(s => usedBy(s, projectId)).length
}

export type HelperState = { state: 'checking' } | { state: 'ready'; version: string } | { state: 'missing' | 'old' | 'broken'; message: string }
let lastHelper: HelperState = { state: 'checking' }
/** Pages read before it is known whether the helper is there. If it isn't, the page says how to get it: no error first. */
const unsaid = (e: DbError) => lastHelper.state === 'checking' && (e.code === 'no-helper' || e.code === 'old-helper')

/** Whether the helper can run database requests here. `check(true)` connects to it again first, after an install. What it was last time shows until the answer is in. */
export function useHelper() {
  const [helper, set] = useState(lastHelper)
  const check = useCallback(async (fresh = false) => {
    const setHelper = (h: HelperState) => { if (h.state === 'ready' && lastHelper.state !== 'ready') reread.forEach(f => f()); lastHelper = h; set(h) }
    try {
      const { version, engines } = await db.ping(fresh)
      setHelper(engines?.includes('redis') && engines.includes('s3')
        ? { state: 'ready', version } : { state: 'old', message: 'The DevFlow helper is out of date.' })
    } catch (e) {
      const error = e as DbError
      setHelper({ state: error.code === 'no-helper' ? 'missing' : error.code === 'old-helper' ? 'old' : 'broken', message: error.message })
    }
  }, [])
  useEffect(() => { void check() }, [check])
  // Noticed by itself once it is there. An old one is asked only when the person comes back: that restarts it, under any agent that uses it.
  const { state } = helper
  useHoldSnapshot(state === 'checking')
  useEffect(() => {
    if (state !== 'missing' && state !== 'old') return
    const again = () => { if (document.visibilityState === 'visible') void check(true) }
    const timer = state === 'missing' ? setInterval(again, 4000) : undefined
    addEventListener('focus', again)
    return () => { clearInterval(timer); removeEventListener('focus', again) }
  }, [state, check])
  return { helper, check }
}

/** What kind of server it is, in the colour it is known by here. */
export function EngineMark({ engine, size = 'm' }: { engine: DbEngine; size?: 's' | 'm' }) {
  const Icon = { databases: Database, caches: Zap, storage: Archive }[ENGINES[engine]?.kind ?? 'databases']
  return <span className={`db-mark ${ENGINES[engine]?.tone ?? ''} ${size}`} aria-hidden="true"><Icon size={size === 's' ? 13 : 17} strokeWidth={1.9} /></span>
}
/** Where a server's page is. */
export const serverPath = (s: Pick<DbServer, 'id' | 'engine'>) => `${ENGINES[s.engine].kind}/${s.id}`

/** Runs a change, says what happened, and reads the page again. */
export async function change(work: () => Promise<unknown>, said: string) {
  try {
    await work()
    useUi.getState().toast({ text: said })
    refreshDb()
    return true
  } catch (e) {
    useUi.getState().toast({ text: (e as Error).message, tone: 'error' })
    return false
  }
}

export const count = (n: number | null | undefined) => (n === null || n === undefined ? '—' : n.toLocaleString())

/** A change to the schema: made, said and read again. Gives why it failed, for the form that asked for it. */
export async function alter(server: DbServer, database: string | null, what: Change, said: string): Promise<string | null> {
  try { await db.change(server, database, what) } catch (e) { return (e as Error).message }
  useUi.getState().toast({ text: said })
  refreshDb()
  return null
}
