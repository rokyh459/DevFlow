import { APPROVALS, GITHUB, GOOGLE, MONEY, NAV, ROUTINE, SERVICES as DATA, UNSORTED } from './nav'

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
export const PAGES = NAV.map(i => i.path).flatMap(underSkills)
export const isProject = (path: string) => path.startsWith('projects/')
/** New projects land in this group, or in the last one if it was removed. */
export const PROJECTS_GROUP = 'projects'
/** That group shows this many (more when more are pinned) until “Show more”. */
export const PROJECTS_SHOWN = 5
/** All tasks, docs and notes, in a project or not. (Its id is from when it held only what had no project.) */
export const UNSORTED_GROUP = 'unsorted'
export const LOOSE = UNSORTED.map(i => i.path)
/** The person's GitHub account. */
export const GITHUB_GROUP = 'github'
export const ACCOUNT = GITHUB.map(i => i.path)
export const githubGroup = (name = 'GitHub'): NavSection => ({ id: GITHUB_GROUP, name, items: [...ACCOUNT] })
/** The connected Google services. */
export const GOOGLE_GROUP = 'google'
const SERVICES = GOOGLE.map(i => i.path)
export const googleGroup = (): NavSection => ({ id: GOOGLE_GROUP, name: 'Google', items: [...SERVICES] })
/** Databases, caches and object storage: a group, under Google's. */
export const TOOLS_GROUP = 'tools'
export const TOOLS = DATA.map(i => i.path)
export const toolsGroup = (): NavSection => ({ id: TOOLS_GROUP, name: 'Data', items: [...TOOLS] })
/** The daily routine. */
export const ROUTINE_GROUP = 'routine'
const DAILY = ROUTINE.map(i => i.path)
export const routineGroup = (): NavSection => ({ id: ROUTINE_GROUP, name: 'Routine', items: [...DAILY] })
/** Money: what is earned and spent. */
export const MONEY_GROUP = 'money'
const SPENT = MONEY.map(i => i.path)
export const moneyGroup = (): NavSection => ({ id: MONEY_GROUP, name: 'Money', items: [...SPENT] })
export const unsortedGroup = (name = 'Everything'): NavSection => ({ id: UNSORTED_GROUP, name, items: [...LOOSE] })

export const defaultLayout = (): NavLayout => ({
  sections: [{ id: 'top', name: '', items: PAGES.filter(p => ![...LOOSE, ...ACCOUNT, ...SERVICES, ...TOOLS, ...DAILY, ...SPENT].includes(p)) }, routineGroup(), moneyGroup(), unsortedGroup(), { id: PROJECTS_GROUP, name: 'Your projects', items: [] }, githubGroup(), googleGroup(), toolsGroup()],
  labels: {}, hidden: [], folded: [], all: false,
})

/** Where something that has no place yet goes: pages to the first group, the rest to their own. */
export const homeOf = (path: string, sections: NavSection[]) => {
  if (LOOSE.includes(path)) return Math.max(0, sections.findIndex(s => s.id === UNSORTED_GROUP))
  if (ACCOUNT.includes(path)) return Math.max(0, sections.findIndex(s => s.id === GITHUB_GROUP))
  if (SERVICES.includes(path)) return Math.max(0, sections.findIndex(s => s.id === GOOGLE_GROUP))
  if (TOOLS.includes(path)) return Math.max(0, sections.findIndex(s => s.id === TOOLS_GROUP))
  if (DAILY.includes(path)) return Math.max(0, sections.findIndex(s => s.id === ROUTINE_GROUP))
  if (SPENT.includes(path)) return Math.max(0, sections.findIndex(s => s.id === MONEY_GROUP))
  if (!isProject(path)) return 0
  const i = sections.findIndex(s => s.id === PROJECTS_GROUP)
  return i < 0 ? sections.length - 1 : i
}
