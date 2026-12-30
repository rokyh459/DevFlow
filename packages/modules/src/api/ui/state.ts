import { useCallback, useEffect, useState } from 'react'
import { create } from 'zustand'
import { HISTORY_KEY, loadApi, loadHistory, loadOpen, saveOpen, SETTINGS_KEY, type ApiSettings, type Sent } from '@devflow/core/api/client'
import { draftOf, type RequestDraft } from '@devflow/core/api/request'
import type { Outcome } from '@devflow/core/api/run'

/**
 * The requests that are open side by side, what is typed in them but not saved, and their last answers. The first two are there
 * again after a reload (sealed, on this computer); an answer is only in memory.
 */
interface Work { tabs: string[]; drafts: Record<string, RequestDraft>; results: Record<string, Outcome | undefined>; busy: Record<string, number | undefined>; loaded: boolean }
export const useWork = create<Work>(() => ({ tabs: [], drafts: {}, results: {}, busy: {}, loaded: false }))
export const setDraft = (id: string, draft: RequestDraft | null) => useWork.setState(s => { const { [id]: _, ...rest } = s.drafts; return { drafts: draft ? { ...rest, [id]: draft } : rest } })
export const setResult = (id: string, result: Outcome | undefined) => useWork.setState(s => ({ results: { ...s.results, [id]: result } }))
export const setBusy = (id: string, turn: number | undefined) => useWork.setState(s => ({ busy: { ...s.busy, [id]: turn } }))
export const isNew = (id: string) => id.startsWith('new')

/** A new one nobody wrote in. */
const untouched = (d?: RequestDraft) => !d || (!d.url && !d.body && !d.title && !d.headers.length && !d.form.length && !d.pre && !d.post && d.auth.kind === 'none')
/** An untouched new one makes way for it. */
export const openTab = (id: string) => useWork.setState(s => {
  const tabs = s.tabs.filter(t => t === id || !isNew(t) || !untouched(s.drafts[t]))
  return tabs.includes(id) ? (tabs.length === s.tabs.length ? s : { tabs }) : { tabs: [...tabs, id] }
})
/** Closes it, and gives what it had, to put back. */
export function closeTab(id: string) {
  const { tabs, drafts } = useWork.getState(), at = tabs.indexOf(id), draft = drafts[id], next = tabs[at + 1] ?? tabs[at - 1] ?? null
  useWork.setState({ tabs: tabs.filter(t => t !== id) }); setDraft(id, null); setResult(id, undefined); setBusy(id, undefined)
  return { next, draft, back: () => { useWork.setState(s => ({ tabs: [...s.tabs.slice(0, at), id, ...s.tabs.slice(at)] })); if (draft) setDraft(id, draft) } }
}
/** A saved one takes the place of the new one it was. */
export const becomes = (id: string, saved: string) => useWork.setState(s => ({ tabs: s.tabs.map(t => (t === id ? saved : t)).filter((t, i, all) => all.indexOf(t) === i) }))

let loading: Promise<void> | null = null, saving: ReturnType<typeof setTimeout> | undefined
/** Once per page: what was open last time, and from then on every change is kept. */
export const restoreOpen = () => loading ??= loadOpen().catch(() => ({ tabs: [], drafts: {} })).then(o => {
  // What was opened meanwhile wins.
  useWork.setState(s => ({ loaded: true, tabs: [...new Set([...o.tabs, ...s.tabs])], drafts: { ...Object.fromEntries(Object.entries(o.drafts).map(([k, d]) => [k, draftOf(d)])), ...s.drafts } }))
  useWork.subscribe((s, was) => {
    if (s.tabs === was.tabs && s.drafts === was.drafts) return
    clearTimeout(saving)
    saving = setTimeout(() => { const { tabs, drafts } = useWork.getState(); void saveOpen({ tabs, drafts }).catch(() => {}) }, 400)
  })
})

/** Read from this computer's storage, and again whenever another tab writes it. */
function useStored<T>(key: string, load: () => Promise<T>, ready: boolean) {
  const [state, setState] = useState<{ data?: T; error?: Error }>({})
  const reload = useCallback(() => void load().then(data => setState({ data }), error => setState({ error })), [])
  useEffect(() => {
    if (!ready) return
    reload()
    const changed = (c: Record<string, chrome.storage.StorageChange>) => { if (c[key]) reload() }
    chrome.storage.onChanged.addListener(changed)
    return () => chrome.storage.onChanged.removeListener(changed)
  }, [ready])
  return { ...state, reload }
}
export const useApiSettings = (ready: boolean) => useStored<ApiSettings>(SETTINGS_KEY, loadApi, ready)
export const useHistory = (ready: boolean) => useStored<Sent[]>(HISTORY_KEY, loadHistory, ready)
