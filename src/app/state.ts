import { create } from 'zustand'

export type Theme = 'light' | 'dark' | 'system'
/** The colour themes (ui/palettes.css), each in light and dark. */
export const PALETTES = [
  { value: 'blue', label: 'Blue' }, { value: 'violet', label: 'Violet' }, { value: 'emerald', label: 'Emerald' },
  { value: 'amber', label: 'Amber' }, { value: 'crimson', label: 'Crimson' }, { value: 'onyx', label: 'Onyx' },
] as const
export type Palette = typeof PALETTES[number]['value']

interface Toast {
  id: number
  text: string
  tone?: 'error'
  /** Runs that Undo takes back. */
  undo?: string[]
  /** Another way back that isn't an Undo of DevFlow's own (restoring a deleted branch on GitHub). */
  action?: { label: string; run: () => void }
}

interface UiState {
  theme: Theme
  palette: Palette
  navOpen: boolean
  toasts: Toast[]
  setTheme(theme: Theme): void
  setPalette(palette: Palette): void
  setNav(open: boolean): void
  toast(t: Omit<Toast, 'id'>): void
  dismiss(id: number): void
}

let toastId = 0

export const useUi = create<UiState>((set, get) => ({
  theme: (globalThis.localStorage?.getItem('devflow-theme') as Theme) || 'system',
  palette: PALETTES.find(p => p.value === globalThis.localStorage?.getItem('devflow-palette'))?.value ?? 'blue',
  navOpen: false,
  toasts: [],
  setTheme: theme => {
    localStorage.setItem('devflow-theme', theme)
    applyTheme(theme)
    set({ theme })
  },
  setPalette: palette => {
    localStorage.setItem('devflow-palette', palette)
    applyPalette(palette)
    set({ palette })
  },
  setNav: navOpen => set({ navOpen }),
  toast: t => {
    const id = ++toastId
    set({ toasts: [...get().toasts.slice(-2), { ...t, id }] })
    setTimeout(() => get().dismiss(id), t.undo || t.action || t.tone === 'error' ? 7000 : 3500)
  },
  dismiss: id => set({ toasts: get().toasts.filter(t => t.id !== id) }),
}))

// Optional, so the store also loads where there is no window (the tests).
const media = globalThis.matchMedia?.('(prefers-color-scheme: dark)')
export function applyTheme(theme: Theme) {
  const dark = theme === 'dark' || (theme === 'system' && !!media?.matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
}
export function applyPalette(palette: Palette) { document.documentElement.dataset.palette = palette }
media?.addEventListener('change', () => applyTheme(useUi.getState().theme))
