import { create } from 'zustand'
import { APPROVALS, NAV } from './nav'
import { useUi } from '../data/state'
import { type NavLayout, NAV_KEY, type NavSection, homeOf, defaultLayout } from './navGroups'
import { NAV_VERSION, normalize, saved, placeItem, placeSection } from './navLayout'
import { useSidebar } from './sidebar'

interface NavLayoutState extends NavLayout {
  editing: boolean
  projects: string[] | null
  /** The pinned ones of them. */
  pins: string[]
  /** Which projects there are and which are pinned, in their default order. Places of ones that went away are kept until the next edit. */
  setProjects(paths: string[], pins: string[]): void
  setEditing(on: boolean): void
  /** Moves a page into a group at an index (the index in that group without the page). */
  moveItem(path: string, toSection: string, index: number): void
  /**
   * Moves a page one step up or down, crossing into the next group at the ends. Pages that aren't shown (a Google
   * service that isn't connected) and groups of nothing else are stepped over, so every press is one visible step.
   */
  nudgeItem(path: string, by: -1 | 1, shown?: (path: string) => boolean): void
  moveSection(id: string, index: number): void
  /** Lets go of a dragged page or project, or a group, right after another (null: first). */
  dropItem(path: string, section: string, after: string | null): void
  dropSection(id: string, after: string | null): void
  /** All projects, or only the first few. */
  showAll(all: boolean): void
  addSection(name?: string): string
  renameSection(id: string, name: string): void
  removeSection(id: string, shown?: (path: string) => boolean): void
  renameItem(path: string, label: string): void
  hideItem(path: string): void
  showItem(path: string): void
  toggleFold(id: string): void
  reset(): void
}

const newId = () => `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

export const useNavLayout = create<NavLayoutState>((set, get) => {
  const save = (next: Partial<NavLayout>) => {
    const { sections, labels, hidden, folded, all } = { ...get(), ...next }
    const layout = normalize({ sections, labels, hidden, folded, all }, get().projects, get().pins)
    set(layout)
    localStorage.setItem(NAV_KEY, JSON.stringify({ ...layout, version: NAV_VERSION }))
  }
  const without = (path: string) => get().sections.map(sec => ({ ...sec, items: sec.items.filter(p => p !== path) }))
  return {
    ...normalize(saved(), null),
    editing: false,
    projects: null,
    pins: [],
    setProjects: (projects, pins) => set({ projects, pins, ...normalize(saved(), projects, pins) }),
    setEditing: editing => set({ editing }),
    moveItem: (path, toSection, index) => {
      const sections = without(path)
      const target = sections.find(sec => sec.id === toSection)
      if (!target) return
      target.items.splice(Math.max(0, Math.min(index, target.items.length)), 0, path)
      save({ sections, hidden: get().hidden.filter(p => p !== path) })
    },
    nudgeItem: (path, by, shown = () => true) => {
      const { sections, pins } = get()
      const pinned = pins.includes(path)
      const si = sections.findIndex(sec => sec.items.includes(path))
      if (si < 0) return
      const i = sections[si].items.indexOf(path)
      let j = i + by
      // Pinned ones stay above the rest: past the last of its own kind, it goes on to the next group.
      while (sections[si].items[j] && (!shown(sections[si].items[j]) || pins.includes(sections[si].items[j]) !== pinned)) j += by
      if (j >= 0 && j < sections[si].items.length) return get().moveItem(path, sections[si].id, j)
      let to = si + by
      while (sections[to]?.items.length && !sections[to].items.some(shown)) to += by
      const next = sections[to]
      if (next) get().moveItem(path, next.id, by < 0 ? next.items.length : 0)
    },
    moveSection: (id, index) => {
      const sections = [...get().sections]
      const i = sections.findIndex(sec => sec.id === id)
      if (i < 0) return
      const [sec] = sections.splice(i, 1)
      sections.splice(Math.max(0, Math.min(index, sections.length)), 0, sec)
      save({ sections })
    },
    dropItem: (path, section, after) => save({ sections: placeItem(get().sections, path, section, after, get().pins), hidden: get().hidden.filter(p => p !== path) }),
    dropSection: (id, after) => save({ sections: placeSection(get().sections, id, after) }),
    showAll: all => save({ all }),
    addSection: (name = 'New group') => {
      const id = newId()
      save({ sections: [...get().sections, { id, name, items: [] }] })
      return id
    },
    renameSection: (id, name) => save({ sections: get().sections.map(sec => (sec.id === id ? { ...sec, name } : sec)) }),
    removeSection: (id, shown = () => true) => {
      // Its pages move to the group before it that is shown (or after it, for the first), never out of the sidebar.
      const sections = [...get().sections]
      const i = sections.findIndex(sec => sec.id === id)
      if (i < 0 || sections.length < 2) return
      const [gone] = sections.splice(i, 1)
      const seen = (sec: NavSection) => !sec.items.length || sec.items.some(shown)
      const before = sections.slice(0, i).filter(seen).pop()
      const heir = before ?? sections.slice(i).find(seen) ?? sections[0]
      sections[sections.indexOf(heir)] = { ...heir, items: !before ? [...gone.items, ...heir.items] : [...heir.items, ...gone.items] }
      save({ sections })
    },
    renameItem: (path, label) => {
      const labels = { ...get().labels }
      const name = label.trim()
      const original = [...NAV, APPROVALS].find(i => i.path === path)?.label
      if (!name || name === original) delete labels[path]
      else labels[path] = label
      save({ labels })
    },
    hideItem: path => save({ sections: without(path), hidden: [...get().hidden, path] }),
    showItem: path => {
      const sections = get().sections.map(sec => ({ ...sec, items: [...sec.items] }))
      sections[homeOf(path, sections)].items.push(path)
      save({ sections, hidden: get().hidden.filter(p => p !== path) })
    },
    toggleFold: id => {
      const folded = get().folded
      save({ folded: folded.includes(id) ? folded.filter(f => f !== id) : [...folded, id] })
    },
    reset: () => save(defaultLayout()),
  }
})

/** Opens edit mode (expanding the rail first) and optionally focuses one field: a page's or a group's name. */
export function editSidebar(focus?: { path?: string; section?: string }) {
  if (useSidebar.getState().collapsed) useSidebar.getState().setCollapsed(false)
  useUi.getState().setNav(true) // on a narrow window the sidebar is a drawer
  useNavLayout.getState().setEditing(true)
  if (!focus) return
  const selector = focus.path ? `[data-edit-path="${focus.path}"]` : `[data-edit-section="${focus.section}"]`
  // Wait for the edit rows to render.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const input = document.querySelector<HTMLInputElement>(`${selector} input`)
    input?.focus()
    input?.select()
  }))
}
