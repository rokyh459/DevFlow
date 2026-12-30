import { useCallback, useEffect, useRef, useState } from 'react'
import { cached } from '@devflow/core/github/reads'
import { useGhosted } from '@devflow/ui/Ghost'

/** A GitHub read for the screen: its answer, what went wrong, and a way to try again. A null key reads nothing; in a skeleton the answer is `sample`. */
export function useRead<T>(asked: string | null, load: () => Promise<T>, sample?: T) {
  const ghosted = useGhosted(), key = ghosted ? null : asked
  const [state, setState] = useState<{ key: string | null; data?: T; error?: string }>({ key: null })
  const [n, setN] = useState(0)
  const loadRef = useRef(load)
  loadRef.current = load
  useEffect(() => {
    if (!key) return
    let live = true
    setState(s => (s.key === key ? { ...s, error: undefined } : { key }))
    cached(`${key}#${n}`, () => loadRef.current()).then(
      data => { if (live) setState({ key, data }) },
      e => { if (live) setState({ key, error: (e as Error).message }) })
    return () => { live = false }
  }, [key, n])
  const mine = state.key === key
  return {
    data: ghosted ? sample : mine ? state.data : undefined,
    error: mine ? state.error : undefined,
    loading: !!key && mine ? state.data === undefined && !state.error : !!key,
    reload: useCallback(() => setN(x => x + 1), []),
  }
}

/** A list GitHub gives in pages: the first page at once, the next ones on "Load more". In a skeleton it is `sample`. */
export function usePages<T>(asked: string | null, loadPage: (page: number) => Promise<{ items: T[]; more: boolean }>, sample?: T[]) {
  const ghosted = useGhosted(), key = ghosted ? null : asked
  const [state, setState] = useState<{ key: string | null; items: T[]; page: number; more: boolean; busy: boolean; error?: string }>({ key: null, items: [], page: 0, more: false, busy: false })
  const loadRef = useRef(loadPage)
  loadRef.current = loadPage
  const fetchPage = useCallback((k: string, page: number, reset: boolean) => {
    setState(s => ({ ...(reset ? { key: k, items: [], page: 0, more: false } : s), busy: true, error: undefined }))
    cached(`${k}#p${page}`, () => loadRef.current(page)).then(
      r => setState(s => (s.key !== k ? s : { key: k, items: reset ? r.items : [...s.items, ...r.items], page, more: r.more, busy: false })),
      e => setState(s => (s.key !== k ? s : { ...s, busy: false, error: (e as Error).message })))
  }, [])
  useEffect(() => { if (key) fetchPage(key, 1, true) }, [key])
  const mine = state.key === key
  return {
    items: ghosted ? sample ?? [] : mine ? state.items : [], more: !ghosted && mine && state.more, busy: !ghosted && (!mine || state.busy), error: mine ? state.error : undefined,
    loaded: ghosted ? !!sample : mine && state.page > 0,
    loadMore: () => { if (key && !state.busy) fetchPage(key, state.page + 1, false) },
    retry: () => { if (key) fetchPage(key, Math.max(1, state.page + (state.items.length ? 1 : 0)), !state.items.length) },
  }
}

/**
 * More of a list than the snapshot holds: nothing is read until the table asks for the next page, starting at
 * page `start`, and rows already there (by `idOf`) aren't repeated.
 */
export function useMorePages<T>(key: string, have: T[], idOf: (item: T) => string, start: number, enabled: boolean, loadPage: (page: number) => Promise<{ items: T[]; more: boolean }>) {
  const [state, setState] = useState<{ key: string; items: T[]; page: number; more: boolean; busy: boolean; failed: boolean }>({ key, items: [], page: start - 1, more: true, busy: false, failed: false })
  const loadRef = useRef(loadPage)
  loadRef.current = loadPage
  const s = state.key === key ? state : { key, items: [], page: start - 1, more: true, busy: false, failed: false }
  if (s !== state) setState(s)
  const load = () => {
    if (s.busy || !s.more) return
    const page = s.page + 1
    setState({ ...s, busy: true, failed: false })
    cached(`${key}#more${page}`, () => loadRef.current(page)).then(
      r => setState(x => (x.key !== key ? x : { ...x, items: [...x.items, ...r.items], page, more: r.more, busy: false })),
      () => setState(x => (x.key !== key ? x : { ...x, busy: false, failed: true })))
  }
  const seen = new Set(have.map(idOf))
  const items = [...have, ...s.items.filter(i => !seen.has(idOf(i)))]
  return { items, more: enabled && s.more ? { load, loading: s.busy, failed: s.failed } : null }
}
