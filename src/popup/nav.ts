import { create } from 'zustand'

/**
 * Popup navigation: five tabs along the bottom, and a stack of detail screens pushed over the current tab
 * (a task, a project, a repo…). The popup is a small app of its own: everything is done in place, and the
 * full DevFlow tab is only one click away for the rare thing that needs room.
 */
export type Tab = 'today' | 'inbox' | 'projects' | 'code' | 'notes'
export const TABS: Tab[] = ['today', 'inbox', 'projects', 'code', 'notes']

export type Screen =
  | { kind: 'task'; id: string }
  | { kind: 'project'; id: string }
  | { kind: 'bug'; id: string }
  | { kind: 'repo'; fullName: string }
  | { kind: 'note'; id: string }
  | { kind: 'search' }

const TAB_KEY = 'devflow-popup-tab'
const STACK_KEY = 'devflow-popup-stack'
/** Reopening the popup within this long returns to the screen you were on (it closes whenever focus leaves it). */
const RESUME_MS = 90_000

interface NavState {
  tab: Tab
  stack: Screen[]
  setTab(tab: Tab): void
  push(screen: Screen): void
  pop(): void
  /** Replace the top screen (e.g. a new note opens its editor in place of the list). */
  replace(screen: Screen): void
}

const savedTab = (): Tab => {
  const t = localStorage.getItem(TAB_KEY) as Tab | null
  return t && TABS.includes(t) ? t : 'today'
}

const savedStack = (): Screen[] => {
  try {
    const raw = JSON.parse(localStorage.getItem(STACK_KEY) ?? 'null') as { at: number; stack: Screen[] } | null
    return raw && Date.now() - raw.at < RESUME_MS ? raw.stack.filter(s => s.kind !== 'search') : []
  } catch {
    return []
  }
}

const persist = (stack: Screen[]) => localStorage.setItem(STACK_KEY, JSON.stringify({ at: Date.now(), stack }))

export const useNav = create<NavState>((set, get) => ({
  tab: savedTab(),
  stack: savedStack(),
  setTab: tab => {
    localStorage.setItem(TAB_KEY, tab)
    persist([])
    set({ tab, stack: [] })
  },
  push: screen => {
    const stack = [...get().stack, screen].slice(-8)
    persist(stack)
    set({ stack })
  },
  pop: () => {
    const stack = get().stack.slice(0, -1)
    persist(stack)
    set({ stack })
  },
  replace: screen => {
    const stack = [...get().stack.slice(0, -1), screen]
    persist(stack)
    set({ stack })
  },
}))

/** Keep the resume timestamp fresh while the popup is open. */
export const touchNav = () => persist(useNav.getState().stack)

export const open = (screen: Screen) => useNav.getState().push(screen)
export const back = () => useNav.getState().pop()

/** Open a page of the full app in a tab (for the few things the popup doesn't do), then close the popup. */
export function openInApp(path: string, params?: Record<string, string>) {
  const qs = params ? `?${new URLSearchParams(params)}` : ''
  const url = chrome.runtime.getURL(`index.html#/${path}${qs}`)
  chrome.tabs.create({ url })
  window.close()
}

export function openUrl(url: string) {
  if (typeof chrome !== 'undefined' && chrome.tabs) chrome.tabs.create({ url, active: true })
  else window.open(url, '_blank', 'noreferrer')
}
