import { COMMAND } from '../core/shortcuts/commands'
import { db } from '../database/db'
import { openSearch, toggleSearch } from '../features/search/open'
import { inProject, inRepo, openProjects, projectHere, withGoogle } from './create'
import { undoLast } from './hooks'
import { navigate, routeNow } from './router'
import { openCreateList, openShortcuts } from './shortcuts'
import { useSidebar } from './sidebar'
import { editSidebar } from './SidebarNav'
import { useUi } from './state'
import { syncNow } from './syncNow'

/** What the commands that work anywhere do. Each form's code is loaded when it is asked for. */

const home = () => import('../features/home/create')
const routine = () => import('../features/routine/forms')
const account = () => import('../features/account/forms')
const github = () => import('../features/github/details')
const server = (kind: 'databases' | 'caches' | 'storage') => () => import('../features/databases/ServerForm').then(m => m.openServerForm({ open: true, kind }))

const RUN: Record<string, () => unknown> = {
  search: toggleSearch,
  create: openCreateList,
  undo: undoLast,
  sidebar: () => useSidebar.getState().toggle(),
  shortcuts: openShortcuts,
  'page.find': () => {
    const field = [...document.querySelectorAll<HTMLInputElement>('.page :is(.dt-search input, input[type="search"], input[aria-label^="Search"], input[aria-label^="Find"])')].find(x => x.offsetParent)
    if (field) { field.focus(); field.select() } else openSearch()
  },
  focus: () => import('../features/routine/Focus').then(m => m.openFocus()),
  sync: syncNow,
  theme: () => useUi.getState().setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'),
  'edit-sidebar': () => { if (useSidebar.getState().collapsed) useSidebar.getState().toggle(); editSidebar() },

  'new.task': async () => { const [m, projects] = await Promise.all([home(), openProjects()]); m.newTask(projects, projectHere()) },
  'new.note': async () => { const [m, projects] = await Promise.all([home(), openProjects()]); m.newNote(projects, projectHere()) },
  'new.doc': async () => { const [m, projects] = await Promise.all([home(), openProjects()]); m.newDoc(projects, projectHere()) },
  'new.review': async () => { const [m, projects] = await Promise.all([import('../features/home/WeekReview'), openProjects()]); await m.openWeekReview(projects, projectHere()) },
  'new.snippet': () => import('../features/snippets/Snippets').then(m => m.openSnippet({ projectId: projectHere() ?? null })),
  'new.project': () => import('../features/projects/NewProject').then(m => m.newProject()),
  'new.phase': () => inProject('New phase', p => import('../features/roadmap/Roadmap').then(m => m.editPhase(p.id))),
  'new.milestone': () => inProject('New milestone', p => import('../features/roadmap/Roadmap').then(m => m.newMilestone(p))),
  'new.folder': () => inProject('New folder', async p => {
    // In the folder that is open, as the button on the page does.
    const { path, params } = routeNow(), at = path[1] === p.id ? params.get('folder') : null
    ;(await import('../features/folders/Folders')).newFolder(p, (at && await db.folders.get(at)) || null)
  }),
  'new.handoff': () => inProject('Write a handoff', p => import('../features/handoffs/Handoffs').then(m => m.writeHandoff(p))),
  'new.habit': () => routine().then(m => m.openHabit()),
  'new.routine': () => routine().then(m => m.openRoutine()),
  'new.template': () => import('../features/routine/Templates').then(m => m.openTemplate()),
  'new.block': () => import('../features/routine/BlockForm').then(m => m.openBlock()),
  'new.journal': () => import('../features/routine/Journal').then(m => m.openJournal()),
  'new.event': () => withGoogle('calendar', () => import('../features/google/Calendar').then(m => m.newEvent())),
  'new.mail': () => withGoogle('gmail', () => import('../features/google/Compose').then(m => m.compose())),
  'new.gdoc': () => withGoogle('docs', () => import('../features/google/Files').then(m => m.newGoogleFile('doc'))),
  'new.gsheet': () => withGoogle('docs', () => import('../features/google/Files').then(m => m.newGoogleFile('sheet'))),
  'new.issue': () => inRepo('New issue', (p, snap) => import('../features/github/forms').then(m => m.newIssue(p, snap))),
  'new.pull': () => inRepo('New pull request', (p, snap) => import('../features/github/NewPull').then(m => m.newPull(p, snap)), true),
  'new.branch': () => inRepo('New branch', (p, snap) => github().then(m => m.newBranch(p, snap)), true),
  'new.tag': () => inRepo('New tag', (p, snap) => github().then(m => m.newTag(p, { from: snap.defaultBranch ?? 'main' })), true),
  'new.release': () => inRepo('New release', (p, snap) => github().then(m => m.newRelease(p, snap)), true),
  'new.repo': () => account().then(m => m.newRepo()),
  'new.gist': () => account().then(m => m.openGist()),
  'new.board': () => import('../features/account/board').then(m => m.newBoard()),
  'new.skill': async () => {
    const [{ loadLibraries }, m, { connectedRepos }] = await Promise.all([import('../core/skills/library'), import('../features/skills/forms'), import('../core/skills/prefs')])
    const used = (await connectedRepos()).map(r => r.fullName.toLowerCase())
    if (!used.length) return m.connectSkills(used)
    const mine = (await loadLibraries()).libraries.filter(l => l.canPush)
    if (mine.length) m.newSkill(mine)
    else useUi.getState().toast({ text: 'Your account can’t add skills to the connected repos.', action: { label: 'Connect another', run: () => m.connectSkills(used) } })
  },
  'new.database': server('databases'),
  'new.cache': server('caches'),
  'new.storage': server('storage'),
  'new.request': async () => { const [m, r] = await Promise.all([import('../features/api/ApiClient'), import('../core/api/request')]); navigate('api'); m.startRequest(r.blankRequest(projectHere() ?? null)) },
  'new.status': () => import('../features/statuses/status').then(m => m.statusForm('task')),
  'new.workspace': () => import('./WorkspaceSwitcher').then(m => m.newWorkspace()),
}

export function run(id: string): unknown {
  if (RUN[id]) return RUN[id]()
  if (id.startsWith('go.')) return navigate(id.slice(3))
  if (id.startsWith('settings.')) return navigate(`settings/${id.slice(9)}`)
  // A page's own, and the page is gone.
  throw new Error(`“${COMMAND.get(id)?.label ?? id}” only works while its page is open.`)
}
