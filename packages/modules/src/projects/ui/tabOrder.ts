import { create } from 'zustand'
import { placeAfter } from '@devflow/ui/drag'

/** On this computer, as the sidebar's order is, and the same for every project. */
const KEY = 'devflow-project-tabs'
const read = (): string[] => {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(kept) ? kept.filter(p => typeof p === 'string') : []
  } catch { return [] }
}

/** Every tab there is, in the order that was kept. One that is newer than that order goes after the tab it follows by default. */
export function inOrder(kept: string[], all: readonly string[]): string[] {
  const known = [...new Set(kept)].filter(p => all.includes(p))
  return all.reduce((list, path, i) => (list.includes(path) ? list : placeAfter(list, path, i ? all[i - 1] : null)), known)
}

interface TabOrder {
  kept: string[]
  /** Puts a tab right after another (null: first). Those that are off keep their place. */
  move(all: readonly string[], path: string, after: string | null): void
}
export const useTabOrder = create<TabOrder>((set, get) => ({
  kept: read(),
  move: (all, path, after) => {
    const kept = placeAfter(inOrder(get().kept, all), path, after)
    set({ kept })
    localStorage.setItem(KEY, JSON.stringify(kept))
  },
}))
