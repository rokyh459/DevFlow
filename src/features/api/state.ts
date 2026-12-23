import { useCallback, useEffect, useState } from 'react'
import { create } from 'zustand'
import { HISTORY_KEY, loadApi, loadHistory, SETTINGS_KEY, type ApiAnswer, type ApiSettings, type Sent } from '../../core/api/client'
import type { RequestDraft } from '../../core/api/request'

export type Result = { answer: ApiAnswer } | { error: string }
/** What is typed but not saved, and the last answers, by request: going to another request and back keeps them. Only in memory. */
interface Work { drafts: Record<string, RequestDraft>; results: Record<string, Result | undefined>; busy: Record<string, number | undefined> }
export const useWork = create<Work>(() => ({ drafts: {}, results: {}, busy: {} }))
export const setDraft = (id: string, draft: RequestDraft | null) => useWork.setState(s => { const { [id]: _, ...rest } = s.drafts; return { drafts: draft ? { ...rest, [id]: draft } : rest } })
export const setResult = (id: string, result: Result | undefined) => useWork.setState(s => ({ results: { ...s.results, [id]: result } }))
export const setBusy = (id: string, turn: number | undefined) => useWork.setState(s => ({ busy: { ...s.busy, [id]: turn } }))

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
