import { useEffect, useState } from 'react'
import { getAuth, type GitHubAuth } from '../core/session'
import { onChange } from '../core/events'
import { useRecords } from './hooks'
import { trackedMs } from '../core/time'

/*
 * Small shared helpers for the full app and the toolbar popup. Kept out of Shell.tsx so the popup
 * doesn't pull in the whole app frame to format a time.
 */

/** The connected GitHub account (null when not connected, undefined while loading). Follows changes from any tab. */
export const useAuth = () => {
  const [auth, setAuth] = useState<GitHubAuth | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    const load = () => getAuth().then(a => { if (live) setAuth(a) })
    load()
    const listener = (changes: Record<string, unknown>) => { if ('devflow_github' in changes) load() }
    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) chrome.storage.onChanged.addListener(listener)
    const off = onChange(() => load())
    return () => { live = false; off(); if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) chrome.storage.onChanged.removeListener(listener) }
  }, [])
  return auth
}

/** Your running timer, if any. */
export function useRunningTimer() {
  const auth = useAuth()
  const entries = useRecords('timeEntry', e => !e.endAt, [auth?.login])
  return entries?.find(e => e.createdBy === (auth?.login ?? null)) ?? null
}

/**
 * A task's timer counter: your time on it since its last Reset, ticking while your timer runs on it.
 * Pausing (stop) and resuming (start) keeps adding to the same counter.
 */
export function useTaskTimer(taskId: string | null | undefined, resetAt: string | null | undefined) {
  const auth = useAuth()
  const me = auth?.login ?? null
  const entries = useRecords('timeEntry', e => !!taskId && e.taskId === taskId && e.createdBy === me, [taskId, me])
  const running = entries?.find(e => !e.endAt) ?? null
  const now = useNow(running ? 1000 : 60_000)
  return { ms: trackedMs(entries ?? [], resetAt ?? null, now), running, now }
}

export const formatDuration =(ms: number, seconds = true) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  if (!seconds) return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`
  return `${h ? `${h}:` : ''}${String(m).padStart(h ? 2 : 1, '0')}:${String(sec).padStart(2, '0')}`
}

export function useNow(interval = 1000) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), interval)
    return () => clearInterval(t)
  }, [interval])
  return now
}

export function ago(iso: string) {
  const s = Math.round((Date.now() - Date.parse(iso)) / 1000)
  if (s < 45) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)}m ago`
  if (s < 86400) return `${Math.round(s / 3600)}h ago`
  const d = Math.round(s / 86400)
  return d < 7 ? `${d}d ago` : new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
