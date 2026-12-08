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
export const setParam = (key: string, value: string | null) => {
  const { path, params } = parse()
  const next = Object.fromEntries(params)
  if (value) next[key] = value
  else delete next[key]
  navigate(path.join('/'), next)
}
