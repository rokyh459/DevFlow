import { useEffect, useState } from 'react'
import { useHoldSnapshot } from '../routing/snapshot'
import { AUTH_KEY, getAuth, getLocal, type GitHubAuth } from '@devflow/core/session'
import { MET_KEY, NOW_KEY } from '@devflow/core/link/ask'
import { keyWorkspace } from '@devflow/core/workspace/scope'
import { backend } from '@devflow/backend'
import { BLOCK_LABEL, type DayBlock } from '@devflow/core/model/dayBlock'
import type { Tone } from '@devflow/ui'

/* Small shared helpers for the full app and the popup. */

/** Read again when one of its keys in chrome.storage.local changes, from any tab. Undefined while loading. */
export function useStored<T>(read: () => Promise<T>, isKey: (key: string) => boolean) {
  const [value, setValue] = useState<T | undefined>(undefined)
  useEffect(() => {
    let live = true
    const load = () => read().then(v => { if (live) setValue(v) })
    load()
    const listener = (changes: Record<string, unknown>) => { if (Object.keys(changes).some(isKey)) load() }
    const storage = typeof chrome !== 'undefined' ? chrome.storage?.onChanged : undefined
    storage?.addListener(listener)
    return () => { live = false; storage?.removeListener(listener) }
  }, [])
  useHoldSnapshot(value === undefined)
  return value
}
const isAuthKey = (key: string) => keyWorkspace(key, AUTH_KEY) !== null

/** Who is signed in to DevFlow: whose changes these are (null when signed out, undefined while loading). */
export const useAccount = () => useStored(backend.account, backend.isAccountKey)
/** The connection with GitHub, for what is done there. For who somebody is in DevFlow: useAccount. */
export const useAuth = () => useStored<GitHubAuth | null>(getAuth, isAuthKey)

/**
 * Who made or changed something. What the person did before signing in has no name on it, and what they did after has
 * their login: both are "You". An agent or a teammate goes by name.
 */
export const personOf = (name: string | null | undefined, me: string | null | undefined) => (!name || name.toLowerCase() === me?.toLowerCase() ? 'You' : name)

/** Whether the extension and the desktop app are in step now: 'on', 'old' when one has to be updated, or null. */
export function useLinkNow(): 'on' | 'old' | null {
  const [now, setNow] = useState<'on' | 'old' | null>(null)
  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.storage?.session) return
    const load = () => void chrome.storage.session.get(NOW_KEY).then(r => setNow((r[NOW_KEY] as 'on' | 'old') ?? null))
    const listener = (changes: object, area: string) => { if (area === 'session' && NOW_KEY in changes) load() }
    load()
    chrome.storage.onChanged.addListener(listener)
    return () => chrome.storage.onChanged.removeListener(listener)
  }, [])
  return now
}

/** The other DevFlow on this computer that shares the sign-ins, once the two have met: the desktop app, or the extension. */
export function useSharedWith(): string | null {
  const [met, setMet] = useState(false)
  useEffect(() => { void getLocal(MET_KEY, false).then(setMet) }, [])
  return !met ? null : document.documentElement.dataset.platform === 'desktop' ? 'the Chrome extension' : 'the desktop app'
}

export function useNow(interval = 60_000) {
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
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`
  if (s < 86400) return `${Math.round(s / 3600)}h ago`
  const d = Math.round(s / 86400)
  return d < 7 ? `${d}d ago` : day(iso.slice(0, 10))
}

const DAY = 86_400_000
const local = (ms: number) => new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
export const todayIso = () => local(Date.now())
/** Today's date, which goes on when midnight passes while the page is open. */
export function useTodayIso() {
  const [today, setToday] = useState(todayIso)
  useEffect(() => {
    const look = () => setToday(todayIso())
    const t = setInterval(look, 30_000)
    // A computer that slept shows the new day at once.
    document.addEventListener('visibilitychange', look)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', look) }
  }, [])
  return today
}
export const addDays = (n: number) => local(Date.now() + n * DAY)

type Finished = { status: string; completedAt: string | null }
/** Marked done since midnight, by the clock here. One that was cancelled isn't done. */
export const isDoneToday = (t: Finished) => t.status === 'Done' && !!t.completedAt && local(Date.parse(t.completedAt)) === todayIso()
/** What was done today, the latest first. */
export const doneToday = <T extends Finished>(tasks: readonly T[]) => tasks.filter(isDoneToday).sort((a, b) => b.completedAt!.localeCompare(a.completedAt!))

/** "Dec 20", with the year when it isn't this one. */
export const day = (date: string) => {
  const d = new Date(`${date}T12:00:00`)
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) })
}

/** "14:00" or "2:00 PM", the way this computer shows times. */
export const clock = (time: string) => new Date(`2000-01-01T${time}:00`).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })

/** "Today", "Tomorrow", "Fri", "Dec 20", "3 days late", with the tone people expect, and the time when there is one ("Today 14:00"), else the part of the day ("Tomorrow, morning"). */
export function dueLabel(due: string | null, done = false, time?: string | null, block?: DayBlock | null): { text: string; tone: Tone } | null {
  if (!due) return null
  const at = time ? ` ${clock(time)}` : block ? `, ${BLOCK_LABEL[block].toLowerCase()}` : ''
  const days = Math.round((Date.parse(due) - Date.parse(todayIso())) / DAY)
  if (done) return { text: day(due) + at, tone: undefined }
  if (days < 0) return { text: days === -1 ? '1 day late' : `${-days} days late`, tone: 'red' }
  if (days === 0) return { text: `Today${at}`, tone: time && Date.now() > Date.parse(`${due}T${time}:00`) ? 'red' : 'amber' }
  if (days === 1) return { text: `Tomorrow${at}`, tone: undefined }
  if (days < 7) return { text: new Date(`${due}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short' }) + at, tone: undefined }
  return { text: day(due) + at, tone: undefined }
}

/** When something was finished: "Today, 2:32 PM", "Yesterday, 9:10 AM", "Dec 14, 4:05 PM". By the clock here, not in UTC. */
export function doneLabel(at: string): string {
  const date = local(Date.parse(at)), time = new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  const days = Math.round((Date.parse(todayIso()) - Date.parse(date)) / DAY)
  return `${days === 0 ? 'Today' : days === 1 ? 'Yesterday' : day(date)}, ${time}`
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`
export const fileSize = (n: number) => (n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${Math.round(n / 1024)} KB` : n < 1024 ** 3 ? `${(n / 1024 ** 2).toFixed(1)} MB`
  : n < 1024 ** 4 ? `${(n / 1024 ** 3).toFixed(1)} GB` : `${(n / 1024 ** 4).toFixed(1)} TB`)

export function download(name: string, content: BlobPart, type: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([content], { type }))
  a.download = name
  a.click()
  // Not at once: a big file is still being read by then.
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
}
