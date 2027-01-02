import type { ModuleDef, ModuleGroup, Owned } from './types'

/** Every module and its parts, in the order Settings shows them. What isn't in here is DevFlow itself, and always on. */

const part = (id: string, label: string, about: string, owned: Owned & Pick<ModuleDef, 'needs' | 'oneOf' | 'asks'> = {}): ModuleDef => ({ id, label, about, ...owned })

export const MODULES: readonly ModuleDef[] = [
  {
    id: 'projects', group: 'Plan', label: 'Projects', about: 'What you work on, each with its tasks, notes and docs.', scope: 'shared',
    pages: ['projects', 'projects/*'], commands: ['new.project', 'project.*', 'new.status'], tools: ['project_*', 'status_*'], records: ['project'], settings: ['statuses'],
  },
  part('projects.folders', 'Folders', 'Folders for the notes and docs of a project.', { oneOf: ['notes', 'docs'], commands: ['new.folder'], tools: ['folder_*'], records: ['folder'] }),
  {
    id: 'tasks', group: 'Plan', label: 'Tasks', about: 'What there is to do, in a list or on a board.', scope: 'shared',
    pages: ['inbox'], commands: ['new.task', 'project.tasks', 'task.*', 'new.status'], kinds: ['app.task_due', 'app.task_overdue'], tools: ['tasks', 'task_*', 'inbox_add', 'status_*'], records: ['task'], settings: ['statuses'],
  },
  {
    id: 'roadmap', group: 'Plan', label: 'Roadmap', about: 'Phases and milestones of a project.', needs: ['projects', 'tasks'], scope: 'shared',
    commands: ['new.phase', 'new.milestone', 'project.roadmap'], kinds: ['app.milestone_due'], tools: ['roadmap_*', 'milestone_*', 'phase_*'], records: ['phase', 'milestone'],
  },
  { id: 'handoffs', group: 'Plan', label: 'Handoffs', about: 'Where the work stands, for whoever goes on with it.', needs: ['projects'], scope: 'shared', commands: ['new.handoff', 'project.handoff'], tools: ['handoff_done'] },
  part('handoffs.tasks', 'Handoffs of a task', 'Who stops in the middle of a task says where it stands.', { needs: ['tasks'], tools: ['task_handoff'] }),
  {
    id: 'deployments', group: 'Plan', label: 'Deployments', about: 'Where a project runs, what is live there, and what was deployed.', needs: ['projects'], scope: 'shared',
    commands: ['project.deployments'], tools: ['deployments', 'deployment_place_write', 'deployment_add'], records: ['place', 'deploy'],
  },
  part('deployments.watch', 'Watch Production', 'Every 5 minutes: whether it answers, and whether a deploy failed.', { kinds: ['app.place_down', 'app.deploy_failed'] }),

  { id: 'notes', group: 'Write', label: 'Notes', about: 'Short texts, in a project or on their own.', scope: 'shared', pages: ['inbox/notes'], commands: ['new.note', 'project.notes'], tools: ['note_*'] },
  {
    id: 'docs', group: 'Write', label: 'Docs', about: 'Plans, specs, drawings, diagrams and files.', scope: 'shared',
    pages: ['inbox/docs', 'inbox/docs/*'], commands: ['new.doc', 'project.docs', 'doc.*'], tools: ['doc_*'], records: ['doc'],
  },
  part('docs.drawings', 'Drawings', 'Boxes, arrows and sketches inside a doc.'),
  part('docs.erd', 'ER diagrams', 'Tables and how they belong together, inside a doc.', { tools: ['erd_read', 'erd_edit'] }),
  part('docs.sources', 'Listen to files', 'Keeps docs and folders in step with files on your computers. You decide about each change.', {
    asks: 'helper', kinds: ['app.source_changed'], settings: ['docs'], tools: ['file_sources', 'file_link', 'file_changes'],
  }),
  part('docs.review', 'Weekly review', 'A doc about your week, written from your tasks.', { needs: ['projects', 'tasks'], commands: ['new.review'] }),
  { id: 'snippets', group: 'Write', label: 'Snippets', about: 'Pieces of code to use again.', scope: 'shared', pages: ['snippets'], commands: ['new.snippet'], tools: ['snippet_*'], records: ['snippet'] },
  { id: 'skills', group: 'Write', label: 'Skills', about: 'What your agents know, from your skills repos.', scope: 'shared', pages: ['skills', 'skills/*'], commands: ['new.skill'], tools: ['skills', 'skill_*'] },

  {
    id: 'routine', group: 'Every day', label: 'Routine', about: 'Your day: routines, habits and what is planned.', scope: 'personal',
    pages: ['routine', 'routine/routines', 'routine/run/*'], commands: ['new.habit', 'new.routine', 'routine.*', 'run.*'],
    kinds: ['app.routine', 'app.habit'], tools: ['routine_*'], settings: ['routine'],
  },
  part('routine.plan', 'Planning time', 'Blocks of time for tasks and habits on the Today page.', { commands: ['new.block', 'task.plan'] }),
  part('routine.timer', 'Focus timer', 'Work and breaks, counted down in the corner.', { commands: ['focus', 'task.focus'], kinds: ['app.timer'] }),
  part('routine.streaks', 'Streaks', 'How many days in a row, and a reminder before one ends.', { kinds: ['app.streak'] }),
  part('routine.journal', 'Journal', 'A few questions at the end of the day or the week.', { pages: ['routine/journal'], commands: ['new.journal', 'journal.*'], kinds: ['app.review'] }),
  part('routine.insights', 'Insights', 'How your habits go over weeks and months.', { pages: ['routine/insights'], commands: ['insights.*'] }),
  part('routine.auto', 'Habits that check themselves', 'Checked off by finished tasks, focus time or GitHub.'),
  part('routine.templates', 'Templates', 'Routines to start from, and your own to use again.', { commands: ['new.template'] }),
  part('routine.calendar', 'In Google Calendar', 'Keeps your routines in your calendar.'),
  {
    id: 'expenses', group: 'Every day', label: 'Expenses', about: 'What you earn and spend, and where it goes.', scope: 'personal',
    pages: ['expenses', 'expenses/transactions'], commands: ['new.expense', 'new.income'],
    records: ['moneyAccount', 'moneyCategory', 'moneyEntry'], settings: ['expenses'], tools: ['expenses_*'],
  },
  part('expenses.plan', 'Every month', 'Bills and income that come back, and limits for categories.', {
    records: ['moneyPlan', 'moneyTemplate'], kinds: ['app.bill', 'app.budget'],
  }),
  part('expenses.goals', 'Savings goals', 'What you save for, and how far you are.', { records: ['moneyGoal'] }),
  part('expenses.loans', 'Loans', 'What you lent and borrowed, and what is left of it.', { records: ['moneyDebt'] }),
  part('expenses.projects', 'Project costs', 'What a project cost and brought in, in a tab of its own.', { needs: ['projects'], commands: ['project.expenses'] }),
  {
    id: 'passwords', group: 'Every day', label: 'Passwords', about: 'Logins, cards and keys, encrypted with a password only you know.', scope: 'personal',
    pages: ['passwords'], commands: ['new.password', 'passwords.*'], records: ['secret'], settings: ['passwords'],
  },
  part('passwords.reminders', 'Reminders of passwords', 'Before a key, card or plan ends. The day is readable in your backup, what it is for isn’t.', { kinds: ['app.secret_due'] }),
  part('passwords.projects', 'Project credentials', 'A project’s services, keys and servers, in its Deployments tab.', {
    needs: ['deployments'], tools: ['credentials', 'credentials_write'],
  }),

  { id: 'github', group: 'Connected', label: 'GitHub', about: 'Your account and the repos of your projects.', scope: 'personal', pages: ['add'] },
  part('github.account', 'Your account', 'Notifications, pull requests, issues, repos and gists.', {
    pages: ['github', 'github/*'], commands: ['new.repo', 'new.gist', 'new.board'], kinds: ['github.*'], tools: ['github_account', 'github_account_write'],
  }),
  part('github.repos', 'Project repos', 'Code, issues, pull requests and Actions of a project’s repo.', {
    needs: ['projects'],
    commands: ['new.issue', 'new.pull', 'new.branch', 'new.tag', 'new.release', 'project.github', 'project.refresh', 'repo.*'], kinds: ['repo.*'], tools: ['repo_*'],
  }),
  part('github.automation', 'Tasks follow GitHub', 'Links branches and pull requests to tasks, and moves them.', { needs: ['github.repos', 'tasks'], kinds: ['app.automation_moved'] }),
  {
    id: 'google', asks: 'google', group: 'Connected', label: 'Google', about: 'Gmail, Calendar, Drive, Docs, Sheets and Photos.', scope: 'personal',
    pages: ['google'], commands: ['project.google', 'files.*'], tools: ['google_*', 'project_google', 'contacts_search', 'form_read'], settings: ['connections'],
  },
  part('google.gmail', 'Gmail', 'Read and write mail, and put it in projects.', { pages: ['google/gmail', 'google/gmail/*'], commands: ['new.mail', 'mail.*'], kinds: ['google.gmail'], tools: ['gmail_*'] }),
  part('google.calendar', 'Calendar', 'Your events, and due dates among them.', { pages: ['google/calendar', 'google/calendar/*'], commands: ['new.event', 'calendar.*'], kinds: ['google.calendar'], tools: ['calendar_*'] }),
  part('google.drive', 'Drive', 'Your files, and a place to keep attached ones.', { pages: ['google/drive', 'google/drive/*'], kinds: ['google.drive_comment', 'google.drive_shared'], tools: ['drive_*'] }),
  part('google.docs', 'Docs, Sheets and Slides', 'Read and edit them here.', { pages: ['google/docs', 'google/docs/*'], commands: ['new.gdoc', 'new.gsheet'], tools: ['docs_write', 'sheets_*', 'slides_*'] }),
  part('google.photos', 'Photos', 'Add your photos and videos, or keep them there.', { pages: ['google/photos', 'google/photos/*'], commands: ['photos.*'], tools: ['photos_write'] }),

  { id: 'data', asks: 'helper', group: 'On this computer', label: 'Data', about: 'Databases, caches and object storage.', scope: 'personal', commands: ['data.*'] },
  part('data.databases', 'Databases', 'PostgreSQL, MySQL, MariaDB, MongoDB and SQLite.', { pages: ['databases', 'databases/*'], commands: ['new.database'], tools: ['erd_import'] }),
  part('data.caches', 'Caches', 'Redis, and what works like it.', { pages: ['caches', 'caches/*'], commands: ['new.cache'] }),
  part('data.storage', 'Object storage', 'Buckets and files, with the S3 API.', { pages: ['storage', 'storage/*'], commands: ['new.storage'] }),
  { id: 'api', asks: 'anyHost', group: 'On this computer', label: 'API requests', about: 'Send requests and keep them in collections.', scope: 'shared', pages: ['api'], commands: ['new.request', 'api.*'], records: ['request', 'collection'] },
  { id: 'local', asks: 'helper', group: 'On this computer', label: 'Project folders', about: 'The folder of a project, its Git changes and a map of its code.', needs: ['projects'], scope: 'personal', commands: ['project.folder', 'folder.*'], tools: ['code_map'] },
  { id: 'agents', asks: 'helper', group: 'On this computer', label: 'AI agents', about: 'Lets Claude Code, Codex and others work in DevFlow.', scope: 'personal', kinds: ['app.approval', 'app.handoff', 'app.agent_change'], settings: ['agents'] },
  {
    id: 'inspect', asks: 'recordTabs', group: 'On this computer', label: 'Inspect', about: 'Shows the requests any page makes, and makes tasks of them.',
    scope: 'personal', pages: ['inspect'], tools: ['page_audit'],
  },
  { id: 'capture', asks: 'recordTabs', group: 'On this computer', label: 'Bug reports', about: 'Records a bug on any page and makes a task of it.', needs: ['tasks'], scope: 'shared', pages: ['bug'] },
]

export const MODULE: ReadonlyMap<string, ModuleDef> = new Map(MODULES.map(m => [m.id, m]))
export const GROUPS = [...new Set(MODULES.flatMap(m => (m.group ? [m.group] : [])))] as ModuleGroup[]
export const parentOf = (id: string) => (id.includes('.') ? id.slice(0, id.lastIndexOf('.')) : null)
export const partsOf = (id: string) => MODULES.filter(m => parentOf(m.id) === id)

/* ── Whose something is ── */

type List = keyof Owned
const LISTS: List[] = ['pages', 'commands', 'kinds', 'tools', 'records', 'settings']
/** Made on the first question: exact ids, and the starts of ids, the longest first. Each with all that claim it. */
let index: Record<List, { exact: Map<string, string[]>; starts: [string, string[]][] }> | null = null
const indexed = () => (index ??= Object.fromEntries(LISTS.map(list => {
  const all = new Map<string, string[]>()
  for (const m of MODULES) for (const id of m[list] ?? []) all.set(id, [...(all.get(id) ?? []), m.id])
  return [list, { exact: new Map([...all].filter(([id]) => !id.endsWith('*'))), starts: [...all].filter(([id]) => id.endsWith('*')).map(([id, m]) => [id.slice(0, -1), m] as [string, string[]]).sort((a, b) => b[0].length - a[0].length) }]
})) as NonNullable<typeof index>)

/** The modules or parts something belongs to; none for what is DevFlow's own. */
export function ownersOf(list: List, id: string): readonly string[] {
  const { exact, starts } = indexed()[list]
  const own = exact.get(id) ?? starts.find(([start]) => id.startsWith(start))?.[1]
  if (own || list !== 'commands') return own ?? []
  return id.startsWith('go.') ? ownersOf('pages', id.slice(3)) : id.startsWith('settings.') ? ownersOf('settings', id.slice(9)) : []
}
export const ownerOf = (list: List, id: string): string | null => ownersOf(list, id)[0] ?? null
