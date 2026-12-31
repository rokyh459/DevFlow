import { useHoldSnapshot } from '../routing/snapshot'
import { inPopup, inTab } from '../routing/surface'
import { useCallback, useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { connectGoogle, getGoogle, GOOGLE_KEY, GoogleError, type GoogleAccount } from '@devflow/core/google/auth'
import { wsKey } from '@devflow/core/workspace/scope'
import { SERVICES, type GoogleService } from '@devflow/core/google/config'
import { getFileStore, type FileStore } from '@devflow/core/google/fileStore'
import { currentLogin } from '@devflow/core/session'
import { useUi } from '../data/state'
import { useGhosted } from '@devflow/ui/Ghost'
import type { ResultOf } from '@devflow/core/actions/results'

const storage = () => (typeof chrome !== 'undefined' ? chrome.storage : undefined)

/** The connected Google account on this device, kept current across the app's windows. undefined while loading. */
export function useGoogle(): GoogleAccount | null | undefined {
  const [account, setAccount] = useState<GoogleAccount | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    const read = () => getGoogle().then(a => { if (live) setAccount(a) })
    read()
    const onStore = (changes: Record<string, unknown>) => { if (wsKey(GOOGLE_KEY) in changes) read() }
    storage()?.onChanged.addListener(onStore)
    return () => { live = false; storage()?.onChanged.removeListener(onStore) }
  }, [])
  useHoldSnapshot(account === undefined)
  return account
}

/** Where new files go by default: the GitHub backup, or Google Drive once it is connected and chosen. */
export function useFileStore(): FileStore {
  const google = useGoogle()
  const [store, setStore] = useState<FileStore>('github')
  useEffect(() => {
    getFileStore().then(setStore)
    const onStore = (changes: Record<string, unknown>) => { if ('devflow_file_store' in changes) getFileStore().then(setStore) }
    storage()?.onChanged.addListener(onStore)
    return () => storage()?.onChanged.removeListener(onStore)
  }, [google?.services.join()])
  return store
}

/** Connect services from a click, and say how it went. True when something was connected. */
export async function connectServices(services: GoogleService[], opts: { wholeDrive?: boolean; deadlines?: boolean; addPhotos?: boolean } = {}): Promise<boolean> {
  const toast = useUi.getState().toast
  const names = (list: GoogleService[]) => new Intl.ListFormat('en').format(list.map(s => SERVICES[s].label))
  // Google's window would take the focus and close the popup halfway: it goes on in a tab.
  if (inPopup()) { await inTab(); return false }
  try {
    const { connected, missing } = await connectGoogle(services, opts)
    touch('all')
    toast({ text: opts.deadlines ? 'DevFlow can keep its own calendar now' : opts.addPhotos ? 'DevFlow can add to your Google Photos now' : opts.wholeDrive ? 'DevFlow can see your whole Drive now' : missing.length ? `Connected ${names(connected)}. Not allowed in Google: ${names(missing)}.` : `${services.length > 1 ? 'All Google services' : names(connected)} connected` })
    return true
  } catch (e) {
    toast({ text: (e as Error).message, tone: (e as GoogleError).code === 'cancelled' ? undefined : 'error' })
    return false
  }
}

/* ── What Google holds, read when a page shows it ── */

/** Drive and Docs show the same files. */
export type GoogleArea = 'files' | 'calendar' | 'gmail'
const useVersions = create<Record<GoogleArea, number>>(() => ({ files: 0, calendar: 0, gmail: 0 }))
/** Something changed there: every open list of it is read again. */
export const touch = (area: GoogleArea | 'all') => useVersions.setState(v => (area === 'all' ? { files: v.files + 1, calendar: v.calendar + 1, gmail: v.gmail + 1 } : { [area]: v[area] + 1 }))
export const areaOf = (action: string): GoogleArea => (action.startsWith('calendar.') ? 'calendar' : action.startsWith('gmail.') ? 'gmail' : 'files')

/** In memory only, for as long as this tab is open: going back to a list shows it at once while it is read again. */
const cache = new Map<string, unknown>()
export const forgetGoogle = () => cache.clear()

export interface Pages<T> {
  items: T[] | undefined
  error: Error | null
  /** Reading again while the last answer stays on screen. */
  loading: boolean
  more: (() => void) | null
  reload: () => void
  /** Show a change at once, before Google has answered. */
  patch: (fn: (items: T[]) => T[]) => void
}
/** A list that comes in pages. `key` names what is asked for; null asks nothing. In a skeleton it is `sample`. */
export function useGooglePages<T>(area: GoogleArea, wanted: string | null, load: (page?: string) => Promise<{ items: T[]; next?: string }>, sample?: T[]): Pages<T> {
  const ghosted = useGhosted(), key = ghosted ? null : wanted
  type State = { key: string | null; items?: T[]; next?: string; pages: number; error: Error | null; loading: boolean }
  const version = useVersions(v => v[area])
  const [again, setAgain] = useState(0)
  const fresh = (): State => ({ pages: 1, error: null, loading: !!key, ...(key ? cache.get(key) as Partial<State> | undefined : undefined), key })
  const [held, setState] = useState<State>(fresh)
  // Another list was asked for: never show the last one's rows under its name, not even for one frame.
  const state = held.key === key ? held : fresh()
  const asked = useRef(0)
  // Changes made here while Google is still answering: what it answers may be from before them.
  const since = useRef<((items: T[]) => T[])[]>([])
  const read = useRef(load)
  read.current = load
  const keep = (s: State) => { if (s.key) cache.set(s.key, { items: s.items, next: s.next, pages: s.pages }); return s }
  const run = useCallback(async (pages: number) => {
    const id = ++asked.current
    since.current = []
    setState(s => ({ ...(s.key === key ? s : fresh()), loading: true, error: null }))
    try {
      const items: T[] = []
      let next: string | undefined
      let n = 0
      do { const r = await read.current(next); items.push(...r.items); next = r.next; n++ } while (next && n < pages)
      if (id === asked.current) setState(keep({ key, items: since.current.reduce((list, fn) => fn(list), items), next, pages: n, error: null, loading: false }))
    } catch (e) { if (id === asked.current) setState(s => ({ ...s, error: e as Error, loading: false })) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  useEffect(() => {
    if (key) void run((cache.get(key) as State | undefined)?.pages ?? 1)
    return () => { asked.current++ }
  }, [key, version, again, run])
  const more = async () => {
    const id = ++asked.current
    setState(s => ({ ...s, loading: true }))
    try {
      const r = await read.current(state.next)
      if (id === asked.current) setState(s => keep({ ...s, items: [...(s.items ?? []), ...r.items], next: r.next, pages: s.pages + 1, loading: false }))
    } catch (e) { if (id === asked.current) setState(s => ({ ...s, error: e as Error, loading: false })) }
  }
  return {
    items: ghosted ? sample : state.items, error: state.error, loading: state.loading, more: state.next ? more : null,
    reload: () => setAgain(n => n + 1), patch: fn => { since.current.push(fn); setState(s => (s.items ? keep({ ...s, items: fn(s.items) }) : s)) },
  }
}

/** One thing from Google: a file, a conversation, a month of events. */
export function useGoogleData<T>(area: GoogleArea, key: string | null, load: () => Promise<T>, sample?: T) {
  const { items, error, loading, reload, patch } = useGooglePages<T>(area, key, async () => ({ items: [await load()] }), sample === undefined ? undefined : [sample])
  return { data: items?.[0], error, loading, reload, patch: (fn: (data: T) => T) => patch(([d]) => [fn(d)]) }
}

/**
 * Change something in Google. The click is the permission; deleting for good is confirmed by the caller.
 * `still`: the page already shows the change itself (patch), so the list isn't read again for it.
 */
export async function googleAct<N extends string>(name: N, input: unknown, opts: { quiet?: boolean; still?: boolean } = {}): Promise<ResultOf<N> | null> {
  try {
    const [{ runRepoAction }] = await Promise.all([import('@devflow/core/actions/repoActions'), import('@devflow/core/google/actions')])
    const { result, summary } = await runRepoAction(name, input, await currentLogin())
    if (!opts.quiet) useUi.getState().toast({ text: summary })
    if (!opts.still) touch(areaOf(name))
    return (result ?? {}) as ResultOf<N>
  } catch (e) {
    useUi.getState().toast({ text: (e as Error).message, tone: 'error' })
    touch(areaOf(name)) // what was shown early is put right
    return null
  }
}
