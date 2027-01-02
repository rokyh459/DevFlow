import { type NavSection, type NavLayout, PAGES, isProject, ALWAYS, homeOf, LOOSE, PROJECTS_GROUP, unsortedGroup, UNSORTED_GROUP, googleGroup, GOOGLE_GROUP, ACCOUNT, githubGroup, TOOLS_GROUP, moneyGroup, MONEY_GROUP, TOOLS, toolsGroup, ROUTINE_GROUP, routineGroup, NAV_KEY, defaultLayout } from './navGroups'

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

/** Version 17 added Money: a group under the routine's, or under the first one. */
function withMoney(old: NavLayout): NavLayout {
  if (old.sections.some(g => g.id === MONEY_GROUP)) return old
  const at = Math.max(0, old.sections.findIndex(g => g.id === ROUTINE_GROUP)) + 1
  return { ...old, sections: [...old.sections.slice(0, at), moneyGroup(), ...old.sections.slice(at)] }
}

/** Version 18: Overview is on the first page of Money, and Reports in History. Where only the one that stays was hidden, it takes the other's place. */
const SIX = ['expenses', 'expenses/overview', 'expenses/plan', 'expenses/transactions', 'expenses/goals', 'expenses/reports']
function withFewerMoney(old: NavLayout): NavLayout {
  let { sections, hidden } = old
  for (const [gone, stays] of [['expenses/overview', 'expenses'], ['expenses/reports', 'expenses/transactions']]) {
    if (!hidden.includes(stays) || hidden.includes(gone)) continue
    hidden = hidden.filter(p => p !== stays)
    sections = sections.map(g => ({ ...g, items: g.items.map(p => (p === gone ? stays : p)) }))
  }
  return { ...old, hidden, sections: sections.map(g => (g.items.join() === SIX.join() ? { ...g, items: moneyGroup().items } : g)) }
}

/** Version 19: Money is one page. It is hidden only when every page it had was. */
function withOneMoney(old: NavLayout): NavLayout {
  const shown = old.sections.some(g => g.items.some(p => p.startsWith('expenses/')))
  if (!shown || !old.hidden.includes('expenses')) return old
  const first = old.sections.findIndex(g => g.items.some(p => p.startsWith('expenses/')))
  return { ...old, hidden: old.hidden.filter(p => p !== 'expenses'), sections: old.sections.map((g, i) => (i === first ? { ...g, items: [...g.items, 'expenses'] } : g)) }
}

/** Version 20: Transactions has a page again, under Expenses wherever that is, and hidden where that is. */
function withTransactions(old: NavLayout): NavLayout {
  const page = 'expenses/transactions'
  if (old.hidden.includes(page) || old.sections.some(g => g.items.includes(page))) return old
  if (old.hidden.includes('expenses')) return { ...old, hidden: [...old.hidden, page] }
  return { ...old, sections: old.sections.map(g => ({ ...g, items: g.items.flatMap(p => (p === 'expenses' ? [p, page] : [p])) })) }
}

/** Each takes a layout one version further, from version 3 on. */
const STEPS = [
  withUnsorted, withGoogle, withEverything, withGitHub, withWaiting, withTools, withEngines, withServices, withRoutine, withToday, withJournal, withSkills, withApprovals,
  withMoney, withFewerMoney, withOneMoney, withTransactions,
]
export const NAV_VERSION = 3 + STEPS.length

export function saved(): NavLayout {
  try {
    const s = JSON.parse(localStorage.getItem(NAV_KEY) ?? 'null')
    if (s?.version >= 3 && Array.isArray(s.sections) && Array.isArray(s.hidden)) {
      return STEPS.slice(s.version - 3).reduce((layout, step) => step(layout), s as NavLayout)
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
