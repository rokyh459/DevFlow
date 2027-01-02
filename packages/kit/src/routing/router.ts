import { useSyncExternalStore } from 'react'
import { settingsIn } from '../settings/place'
import { inPopup, onPhone } from './surface'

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

/** Where it is now, outside a component. */
export const routeNow = () => current

export const href = (path: string, params?: Record<string, string | null | undefined>) => {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params ?? {})) if (v) q.set(k, v)
  const qs = q.toString()
  return `#/${path.replace(/^\//, '')}${qs ? `?${qs}` : ''}`
}

/** There is room for Settings as a window over the page; else it is a page. As in windows.css: windows are sheets below this. */
export const WINDOW_ROOM = '(min-width: 56.01rem)'
export const settingsFloat = () => !onPhone() && !inPopup() && !!globalThis.matchMedia?.(WINDOW_ROOM).matches
/** Settings over the page there is (`?settings=<place>`), or as a page where there is no room. */
export const openSettings = (place = 'account') => {
  if (settingsFloat()) setParams({ settings: place })
  else location.hash = href(`settings/${place}`)
}

export const navigate = (path: string, params?: Record<string, string | null | undefined>) => {
  const settings = settingsIn(path)
  if (settings && settingsFloat()) return openSettings(settings)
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

/*
 * Where "back" goes: each history entry this tab made is numbered (in history.state) and its address kept, so the
 * page before this one is known, even after a reload. Opening a side panel or a filter changes only the query, not the
 * page, so back skips those steps and lands on the page itself, as it was left.
 */
const TRAIL_KEY = 'devflow:trail'
const trail: Record<number, string> = (() => { try { return JSON.parse(sessionStorage.getItem(TRAIL_KEY) ?? '{}') } catch { return {} } })()
let step = 0
/** Inspect's tabs are one page: a Back that came with the first switch would push its title aside. */
const pageOf = (hash: string) => {
  const path = hash.replace(/^#\/?/, '').split('?')[0].replace(/\/+$/, '')
  return path.startsWith('inspect/') ? 'inspect' : path || 'home'
}
const mark = () => {
  const known = (history.state as { devflowStep?: number } | null)?.devflowStep
  if (typeof known === 'number') step = known
  else {
    step += 1
    history.replaceState({ ...(history.state ?? {}), devflowStep: step }, '', location.href)
    // A new step forgets the ones that were ahead of it, as the browser does.
    for (const k of Object.keys(trail)) if (Number(k) > step) delete trail[Number(k)]
  }
  trail[step] = location.hash
  try { sessionStorage.setItem(TRAIL_KEY, JSON.stringify(trail)) } catch { /* private mode: back still works this session */ }
}
mark()
window.addEventListener('hashchange', mark)

/** The page before this one, as its address, and how many steps back it is; null when this tab started here. */
const previous = (): { hash: string; steps: number } | null => {
  const here = pageOf(location.hash)
  for (let s = step - 1; s >= 1; s--) {
    const h = trail[s]
    if (h === undefined) return null
    if (pageOf(h) !== here) return { hash: h, steps: step - s }
  }
  return null
}

/** The page "back" would open, as path parts ([projects, abc, board]), or null. Changes with the route. */
export const useBack = () => { useRoute(); const p = previous(); return p && { path: pageOf(p.hash).split('/').map(decodeURIComponent) } }
/** Takes params out of the address the way they came: by the step before this one if that is the same place without them. */
export const dropParams = (keys: string[]) => {
  const { path, params } = current, to = href(path.join('/'), Object.fromEntries([...params].filter(([k]) => !keys.includes(k))))
  if (trail[step - 1] === to) history.back()
  else location.replace(to)
}
/** One step back, as the browser's button does. False: this is where it started. */
export const stepBack = () => { if (trail[step - 1] === undefined) return false; history.back(); return true }
export const goBack = () => { const p = previous(); if (p) history.go(-p.steps) }
/** `#/settings/<place>` came to by its address: the window, over the page there was before it, in place of that step. */
export const settingsOverLast = (place: string) => {
  let at = '#/home'
  for (let s = step - 1; s >= 1 && trail[s] !== undefined; s--) if (!settingsIn(trail[s])) { at = trail[s]; break }
  const [path, query = ''] = at.replace(/^#\/?/, '').split('?')
  location.replace(href(path || 'home', { ...Object.fromEntries(new URLSearchParams(query)), settings: place }))
}
