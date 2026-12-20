import { create } from 'zustand'

export type Theme = 'light' | 'dark' | 'system'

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
  paletteOpen: boolean
  navOpen: boolean
  toasts: Toast[]
  setTheme(theme: Theme): void
  setPalette(open: boolean): void
  setNav(open: boolean): void
  toast(t: Omit<Toast, 'id'>): void
  dismiss(id: number): void
}

let toastId = 0

export const useUi = create<UiState>((set, get) => ({
  theme: (localStorage.getItem('devflow-theme') as Theme) || 'system',
  paletteOpen: false,
  navOpen: false,
  toasts: [],
  setTheme: theme => {
    localStorage.setItem('devflow-theme', theme)
    applyTheme(theme)
    set({ theme })
  },
  setPalette: paletteOpen => set({ paletteOpen }),
  setNav: navOpen => set({ navOpen }),
  toast: t => {
    const id = ++toastId
    set({ toasts: [...get().toasts.slice(-2), { ...t, id }] })
    setTimeout(() => get().dismiss(id), t.undo || t.tone === 'error' ? 7000 : 3500)
  },
  dismiss: id => set({ toasts: get().toasts.filter(t => t.id !== id) }),
}))

const media = window.matchMedia('(prefers-color-scheme: dark)')
export function applyTheme(theme: Theme) {
  const dark = theme === 'dark' || (theme === 'system' && media.matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
}
media.addEventListener('change', () => applyTheme(useUi.getState().theme))
