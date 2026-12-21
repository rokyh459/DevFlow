import React, { useCallback, useEffect, useState } from 'react'
import { create } from 'zustand'
import { Database } from 'lucide-react'
import { ENGINES, db, loadServers, SERVERS_KEY, type DbEngine, type DbError, type DbServer } from '../../core/databases/client'
import { useUi } from '../../app/state'

/** Bumped after a change, so every list on the page reads again. */
export const useDbTick = create<{ n: number; bump(): void }>(set => ({ n: 0, bump: () => set(s => ({ n: s.n + 1 })) }))
export const refreshDb = () => useDbTick.getState().bump()

/** Reads from the helper while `key` is set; reads again on a new key, `reload()` or `refreshDb()`. Keeps the last answer while reading. */
export function useLoad<T>(key: string | null, read: () => Promise<T>) {
  const tick = useDbTick(s => s.n)
  const [again, setAgain] = useState(0)
  const [state, setState] = useState<{ key: string | null; data?: T; error?: DbError | null; loading: boolean }>({ key: null, loading: false })
  useEffect(() => {
    if (!key) return
    let live = true
    setState(s => ({ key, data: s.key === key ? s.data : undefined, error: null, loading: true }))
    read().then(data => { if (live) setState({ key, data, error: null, loading: false }) }, (error: DbError) => { if (live) setState({ key, error, loading: false }) })
    return () => { live = false }
    // `read` is new on every render; the key says what it reads.
  }, [key, tick, again])
  const reload = useCallback(() => setAgain(n => n + 1), [])
  const same = state.key === key
  return { data: same ? state.data : undefined, error: same ? state.error ?? null : null, loading: !same || state.loading, reload }
}

/** The servers saved on this computer, kept in step with chrome.storage. */
export function useServers(): DbServer[] | undefined {
  const [servers, setServers] = useState<DbServer[] | undefined>(undefined)
  useEffect(() => {
    loadServers().then(setServers)
    if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) return
    const listen = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && changes[SERVERS_KEY]) setServers((changes[SERVERS_KEY].newValue as DbServer[] | undefined) ?? [])
    }
    chrome.storage.onChanged.addListener(listen)
    return () => chrome.storage.onChanged.removeListener(listen)
  }, [])
  return servers
}

export type HelperState = { state: 'checking' } | { state: 'ready'; version: string } | { state: 'missing' | 'old' | 'broken'; message: string }

/** Whether the helper can run database requests here. `check(true)` connects to it again first, after an install. */
export function useHelper() {
  const [helper, setHelper] = useState<HelperState>({ state: 'checking' })
  const check = useCallback(async (fresh = false) => {
    setHelper({ state: 'checking' })
    try {
      const { version, engines } = await db.ping(fresh)
      setHelper(engines?.includes('mongodb') && engines.includes('sqlite')
        ? { state: 'ready', version } : { state: 'old', message: 'Update the helper for MongoDB and SQLite.' })
    } catch (e) {
      const error = e as DbError
      setHelper({ state: error.code === 'no-helper' ? 'missing' : error.code === 'old-helper' ? 'old' : 'broken', message: error.message })
    }
  }, [])
  useEffect(() => { void check() }, [check])
  return { helper, check }
}

/** What kind of server it is, in the colour it is known by here. */
export const EngineMark = ({ engine, size = 'm' }: { engine: DbEngine; size?: 's' | 'm' }) =>
  <span className={`db-mark ${ENGINES[engine]?.tone ?? ''} ${size}`} aria-hidden="true"><Database size={size === 's' ? 13 : 17} strokeWidth={1.9} /></span>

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
