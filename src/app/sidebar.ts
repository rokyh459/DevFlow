import { create } from 'zustand'
import { APPROVALS, GITHUB, GOOGLE, NAV, ROUTINE, SERVICES as DATA, UNSORTED } from './nav'

/**
 * The sidebar's width and collapsed state, kept in localStorage so it looks the same after a reload.
 * public/theme-init.js applies the saved values before the first paint (no jump); this keeps them in sync after.
 */
export const SIDEBAR_KEY = 'devflow-sidebar'
export const SIDEBAR_MIN = 192 // px (12rem)
export const SIDEBAR_MAX = 352 // px (22rem)
export const SIDEBAR_DEFAULT = 240
/** Dragging narrower than this collapses to the icon rail. */
export const SIDEBAR_SNAP = 148

interface SidebarState {
  width: number
  collapsed: boolean
  resizing: boolean
  setWidth(width: number): void
  setCollapsed(collapsed: boolean): void
  toggle(): void
  setResizing(on: boolean): void
}

const clamp = (w: number) => Math.round(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, w)))

function load(): { width: number; collapsed: boolean } {
  try {
    const saved = JSON.parse(localStorage.getItem(SIDEBAR_KEY) ?? '{}')
    return { width: clamp(Number(saved.width) || SIDEBAR_DEFAULT), collapsed: !!saved.collapsed }
  } catch {
    return { width: SIDEBAR_DEFAULT, collapsed: false }
  }
}

function apply({ width, collapsed }: { width: number; collapsed: boolean }) {
  const root = document.documentElement
  root.style.setProperty('--sidebar-w', `${width}px`)
  root.dataset.sidebar = collapsed ? 'collapsed' : 'expanded'
  localStorage.setItem(SIDEBAR_KEY, JSON.stringify({ width, collapsed }))
}

export const useSidebar = create<SidebarState>((set, get) => ({
  ...load(),
  resizing: false,
  setWidth: width => { const w = clamp(width); apply({ width: w, collapsed: get().collapsed }); set({ width: w }) },
  setCollapsed: collapsed => { apply({ width: get().width, collapsed }); set({ collapsed }) },
  toggle: () => get().setCollapsed(!get().collapsed),
  setResizing: resizing => {
    document.documentElement.classList.toggle('sidebar-resizing', resizing)
    set({ resizing })
  },
}))

/**
 * The nav's layout belongs to the user: their groups (named or not) in their order, the pages in each, names
 * they gave pages, and pages they hid. Edited in the sidebar's edit mode; kept per device, like the width.
 * Projects are entries too, as projects/<id>. Anything without a place gets one, so nothing goes missing.
 */
export const NAV_KEY = 'devflow-nav'

export interface NavSection { id: string; name: string; items: string[] }
export interface NavLayout { sections: NavSection[]; labels: Record<string, string>; hidden: string[]; folded: string[]; /** All projects show, not only the first few. */ all?: boolean }

/** Approvals can be moved like any page, but not hidden: an agent waits there. */
export const ALWAYS = APPROVALS.path
const underSkills = (p: string) => (p === 'skills' ? [p, ALWAYS] : [p])
const PAGES = NAV.map(i => i.path).flatMap(underSkills)
const isProject = (path: string) => path.startsWith('projects/')
/** New projects land in this group, or in the last one if it was removed. */
export const PROJECTS_GROUP = 'projects'
/** That group shows this many (more when more are pinned) until “Show more”. */
export const PROJECTS_SHOWN = 5
/** All tasks, docs and notes, in a project or not. (Its id is from when it held only what had no project.) */
export const UNSORTED_GROUP = 'unsorted'
const LOOSE = UNSORTED.map(i => i.path)
/** The person's GitHub account. */
export const GITHUB_GROUP = 'github'
const ACCOUNT = GITHUB.map(i => i.path)
const githubGroup = (name = 'GitHub'): NavSection => ({ id: GITHUB_GROUP, name, items: [...ACCOUNT] })
/** The connected Google services. */
export const GOOGLE_GROUP = 'google'
const SERVICES = GOOGLE.map(i => i.path)
const googleGroup = (): NavSection => ({ id: GOOGLE_GROUP, name: 'Google', items: [...SERVICES] })
/** Databases, caches and object storage: a group, under Google's. */
export const TOOLS_GROUP = 'tools'
const TOOLS = DATA.map(i => i.path)
const toolsGroup = (): NavSection => ({ id: TOOLS_GROUP, name: 'Data', items: [...TOOLS] })
/** The daily routine. */
export const ROUTINE_GROUP = 'routine'
const DAILY = ROUTINE.map(i => i.path)
const routineGroup = (): NavSection => ({ id: ROUTINE_GROUP, name: 'Routine', items: [...DAILY] })
const unsortedGroup = (name = 'Everything'): NavSection => ({ id: UNSORTED_GROUP, name, items: [...LOOSE] })

export const defaultLayout = (): NavLayout => ({
  sections: [{ id: 'top', name: '', items: PAGES.filter(p => ![...LOOSE, ...ACCOUNT, ...SERVICES, ...TOOLS, ...DAILY].includes(p)) }, routineGroup(), unsortedGroup(), { id: PROJECTS_GROUP, name: 'Your projects', items: [] }, githubGroup(), googleGroup(), toolsGroup()],
  labels: {}, hidden: [], folded: [], all: false,
})

/** Where something that has no place yet goes: pages to the first group, the rest to their own. */
const homeOf = (path: string, sections: NavSection[]) => {
  if (LOOSE.includes(path)) return Math.max(0, sections.findIndex(s => s.id === UNSORTED_GROUP))
  if (ACCOUNT.includes(path)) return Math.max(0, sections.findIndex(s => s.id === GITHUB_GROUP))
  if (SERVICES.includes(path)) return Math.max(0, sections.findIndex(s => s.id === GOOGLE_GROUP))
  if (TOOLS.includes(path)) return Math.max(0, sections.findIndex(s => s.id === TOOLS_GROUP))
  if (DAILY.includes(path)) return Math.max(0, sections.findIndex(s => s.id === ROUTINE_GROUP))
  if (!isProject(path)) return 0
  const i = sections.findIndex(s => s.id === PROJECTS_GROUP)
  return i < 0 ? sections.length - 1 : i
}

/** Pinned projects come first in their group; the rest keeps its order. */
const pinsFirst = (items: string[], pins: string[]) => (pins.length ? [...items.filter(p => pins.includes(p)), ...items.filter(p => !pins.includes(p))] : items)

/** The groups with a page or project moved into one of them, right after another there (null: first). */
export function placeItem(sections: NavSection[], path: string, section: string, after: string | null, pins: string[]): NavSection[] {
  if (!sections.some(s => s.id === section)) return sections
  return sections.map(s => {
    const items = s.items.filter(p => p !== path)
    if (s.id !== section) return { ...s, items }
    items.splice(after === null ? 0 : items.indexOf(after) + 1, 0, path)
    return { ...s, items: pinsFirst(items, pins) }
  })
}
/** The groups with one moved right after another (null: first). */
export function placeSection(sections: NavSection[], id: string, after: string | null): NavSection[] {
  const moved = sections.find(s => s.id === id)
  if (!moved || after === id) return sections
  const rest = sections.filter(s => s !== moved)
  rest.splice(after === null ? 0 : rest.findIndex(s => s.id === after) + 1, 0, moved)
  return rest
}

/**
 * Drops unknown pages and duplicates, gives everything unplaced a place, keeps at least one group.
 * `projects` is null until they have loaded; until then their places are kept as they are.
 */
export function normalize(layout: NavLayout, projects: string[] | null, pins: string[] = []): NavLayout {
  const known = (p: string) => PAGES.includes(p) || (isProject(p) && (!projects || projects.includes(p)))
  const seen = new Set<string>()
  const fresh = (p: string) => known(p) && !seen.has(p) && !!seen.add(p)
  const hidden = layout.hidden.filter(p => p !== ALWAYS && fresh(p))
  let sections = layout.sections.map(sec => ({ ...sec, items: sec.items.filter(fresh) }))
  if (!sections.length) sections = [{ id: 'top', name: '', items: [] }]
  for (const p of [...PAGES, ...(projects ?? [])]) if (!seen.has(p)) sections[homeOf(p, sections)].items.push(p)
  sections = sections.map(sec => ({ ...sec, items: pinsFirst(sec.items, pins) }))
  const ids = new Set(sections.map(sec => sec.id))
  return { sections, labels: layout.labels ?? {}, hidden, folded: (layout.folded ?? []).filter(id => ids.has(id)), all: !!layout.all }
}

/** In version 3 Unsorted was one page. It becomes a group above the projects, with the name it had; hidden stays hidden. */
function withUnsorted(old: NavLayout): NavLayout {
  const { inbox, ...labels } = old.labels ?? {}
  const sections = old.sections.map(g => ({ ...g, items: g.items.filter(p => !LOOSE.includes(p)) }))
  const at = sections.findIndex(g => g.id === PROJECTS_GROUP)
  sections.splice(at < 0 ? sections.length : at, 0, { ...unsortedGroup(inbox), items: [] })
  const rest = old.hidden.filter(p => !LOOSE.includes(p))
  return { sections, labels, hidden: old.hidden.includes('inbox') ? [...rest, ...LOOSE] : rest, folded: (old.folded ?? []).map(id => (id === 'inbox' ? UNSORTED_GROUP : id)) }
}

/** Version 5 added the Google services: their group goes below the projects. */
function withGoogle(old: NavLayout): NavLayout {
  const sections = [...old.sections]
  const at = sections.findIndex(g => g.id === PROJECTS_GROUP)
  sections.splice(at < 0 ? sections.length : at + 1, 0, googleGroup())
  return { ...old, sections }
}

/** Version 6: Google's group is below the projects, and the group that held only unsorted things holds everything. Names people gave stay. */
function withEverything(old: NavLayout): NavLayout {
  const sections = old.sections.map(g => (g.id === UNSORTED_GROUP && g.name === 'Unsorted' ? { ...g, name: unsortedGroup().name } : g))
  const from = sections.findIndex(g => g.id === GOOGLE_GROUP), to = sections.findIndex(g => g.id === PROJECTS_GROUP)
  if (from >= 0 && from < to) sections.splice(to, 0, ...sections.splice(from, 1))
  return { ...old, sections }
}

/** In version 6 the GitHub account was one page with tabs. It becomes a group below the projects, with the name it had; hidden stays hidden. */
function withGitHub(old: NavLayout): NavLayout {
  const { github, ...labels } = old.labels ?? {}
  const sections = old.sections.map(g => ({ ...g, items: g.items.filter(p => !ACCOUNT.includes(p)) }))
  const at = sections.findIndex(g => g.id === PROJECTS_GROUP)
  sections.splice(at < 0 ? sections.length : at + 1, 0, githubGroup(github))
  return { ...old, sections, labels, hidden: old.hidden.includes('github') ? [...old.hidden.filter(p => !ACCOUNT.includes(p)), ...ACCOUNT] : old.hidden }
}

/** Version 8 added what waits for the person in every repo: right under their profile, wherever they put it. Where the whole group was hidden, they are too. */
const WAITING = ['github/notifications', 'github/pulls', 'github/issues', 'github/search']
function withWaiting(old: NavLayout): NavLayout {
  if (ACCOUNT.every(p => WAITING.includes(p) || old.hidden.includes(p))) return { ...old, hidden: [...old.hidden, ...WAITING] }
  const at = old.sections.findIndex(g => g.items.some(p => ACCOUNT.includes(p)))
  if (at < 0) return old
  const items = [...old.sections[at].items], profile = items.indexOf('github')
  items.splice(profile < 0 ? items.findIndex(p => ACCOUNT.includes(p)) : profile + 1, 0, ...WAITING)
  return { ...old, sections: old.sections.map((g, i) => (i === at ? { ...g, items } : g)) }
}

/** Version 9 added Databases: a group of its own right under Google's, wherever that is. */
function withTools(old: NavLayout): NavLayout {
  if (old.sections.some(g => g.id === TOOLS_GROUP)) return old
  const sections = old.sections.map(g => ({ ...g, items: g.items.filter(p => !TOOLS.includes(p)) }))
  const at = sections.findIndex(g => g.id === GOOGLE_GROUP)
  sections.splice(at < 0 ? sections.length : at + 1, 0, toolsGroup())
  return { ...old, sections, hidden: old.hidden.filter(p => !TOOLS.includes(p)) }
}

function withEngines(old: NavLayout): NavLayout {
  const sections = old.sections.map(g => g.id === TOOLS_GROUP && !g.name ? { ...g, name: 'Database' } : g)
  if (!sections.some(g => g.id === TOOLS_GROUP)) sections.push({ ...toolsGroup(), items: [] })
  return { ...old, sections }
}

/** Version 11: a page per engine became Databases, Caches and Object storage. Their group's name says so, unless it was changed. */
function withServices(old: NavLayout): NavLayout {
  return { ...old, sections: old.sections.map(g => (g.id === TOOLS_GROUP && g.name === 'Database' ? { ...g, name: 'Data' } : g)) }
}

/** Version 12 added the routine: a group right under the first one. */
function withRoutine(old: NavLayout): NavLayout {
  if (old.sections.some(g => g.id === ROUTINE_GROUP)) return old
  return { ...old, sections: [...old.sections.slice(0, 1), routineGroup(), ...old.sections.slice(1)] }
}

/** Version 13 added Today, above Routines wherever that is. */
function withToday(old: NavLayout): NavLayout {
  if (old.sections.some(g => g.items.includes('routine'))) return old
  return { ...old, sections: old.sections.map(g => ({ ...g, items: g.items.flatMap(p => (p === 'routine/routines' ? ['routine', p] : [p])) })) }
}

/** Version 14 added Insights and Journal, under Routines wherever that is. */
function withJournal(old: NavLayout): NavLayout {
  const fresh = ['routine/insights', 'routine/journal'].filter(p => !old.sections.some(g => g.items.includes(p)))
  return { ...old, sections: old.sections.map(g => ({ ...g, items: g.items.flatMap(p => (p === 'routine/routines' ? [p, ...fresh] : [p])) })) }
}

/** Version 15 added Skills, under Snippets wherever that is. */
function withSkills(old: NavLayout): NavLayout {
  if (old.sections.some(g => g.items.includes('skills'))) return old
  return { ...old, sections: old.sections.map(g => ({ ...g, items: g.items.flatMap(p => (p === 'snippets' ? [p, 'skills'] : [p])) })) }
}

/** Version 16: Approvals, until then always drawn under Skills (or Snippets), has a place of its own. */
function withApprovals(old: NavLayout): NavLayout {
  const after = ['skills', 'snippets'].find(p => old.sections.some(g => g.items.includes(p)))
  if (!after || old.sections.some(g => g.items.includes(ALWAYS))) return old
  return { ...old, sections: old.sections.map(g => ({ ...g, items: g.items.flatMap(p => (p === after ? [p, ALWAYS] : [p])) })) }
}

function saved(): NavLayout {
  try {
    const s = JSON.parse(localStorage.getItem(NAV_KEY) ?? 'null')
    if (s?.version >= 3 && Array.isArray(s.sections) && Array.isArray(s.hidden)) {
      // Each step takes it one version further.
      const steps = [withUnsorted, withGoogle, withEverything, withGitHub, withWaiting, withTools, withEngines, withServices, withRoutine, withToday, withJournal, withSkills, withApprovals]
      return steps.slice(s.version - 3).reduce((layout, step) => step(layout), s as NavLayout)
    }
    // Version 2 arranged pages that are gone. Names given to the ones that stayed carry over.
    if (s?.version === 2) {
      const { inbox, ...labels } = s.labels ?? {}
      const fresh = defaultLayout()
      return { ...fresh, sections: fresh.sections.map(g => (g.id === UNSORTED_GROUP && inbox ? { ...g, name: inbox } : g)), labels: Object.fromEntries(Object.entries<string>(labels).filter(([p]) => PAGES.includes(p))) }
    }
  } catch { /* fall through */ }
  return defaultLayout()
}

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
    localStorage.setItem(NAV_KEY, JSON.stringify({ ...layout, version: 16 }))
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
