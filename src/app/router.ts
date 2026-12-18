import { useSyncExternalStore } from 'react'

/**
 * Hash routes: #/today, #/projects/<id>/board, #/notes/<id>, … with an optional ?task=<id> for the detail pane.
 * Hash routing works the same in the full tab, the side panel and for agents opening a URL.
 */
export interface Route {
  path: string[]
  params: URLSearchParams
}

const parse = (): Route => {
  const raw = location.hash.replace(/^#\/?/, '')
  const [path, query = ''] = raw.split('?')
  return { path: path.split('/').filter(Boolean).map(decodeURIComponent), params: new URLSearchParams(query) }
}

let current = parse()
const listeners = new Set<() => void>()
window.addEventListener('hashchange', () => {
  current = parse()
  listeners.forEach(l => l())
})

export const useRoute = () => useSyncExternalStore(fn => { listeners.add(fn); return () => listeners.delete(fn) }, () => current)

export const href = (path: string, params?: Record<string, string | null | undefined>) => {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params ?? {})) if (v) q.set(k, v)
  const qs = q.toString()
  return `#/${path.replace(/^\//, '')}${qs ? `?${qs}` : ''}`
}

export const navigate = (path: string, params?: Record<string, string | null | undefined>) => {
  location.hash = href(path, params)
}

/** Change one query param, keeping the current page. */
export const setParam = (key: string, value: string | null) => setParams({ [key]: value })
/** Each opens the panel at the side, so one in the address replaces another. */
const DETAILS = ['task', 'milestone', 'pr', 'issue', 'commit', 'compare', 'release', 'run', 'discussion', 'event', 'cal', 'mail']
/** Change several at once, as one step back in history, or (`replace`) as part of the step that led here. */
export const setParams = (values: Record<string, string | null>, replace = false) => {
  const { path, params } = parse()
  const opens = DETAILS.some(k => values[k])
  const kept = [...params].filter(([k]) => !opens || !DETAILS.includes(k))
  const to = href(path.join('/'), { ...Object.fromEntries(kept), ...values })
  if (replace) location.replace(to)
  else location.hash = to
}
