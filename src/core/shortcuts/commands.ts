/*
 * Everything a shortcut can do, in one list: the search, the list of shortcuts, the tooltips and Settings all read it.
 * What each one runs is in src/app/commands.tsx; a page's own are given by the page while it is open (useCommands).
 */

/** Where it works: anywhere, or only while that is open. The panel of a task opens over any page. */
export type Scope = 'app' | 'project' | 'task' | 'routine' | 'data' | 'files'
export type Group = 'General' | 'Create' | 'Go to' | 'Settings' | 'In a project' | 'In an open task' | 'On the Today page' | 'In a database, cache or storage' | 'In Google files'
export interface Command {
  id: string
  label: string
  group: Group
  scope: Scope
  keys: string[]
  /** What else it is looked for by. */
  find?: string
  /** Text has its own: only where nothing is being typed, whatever the keys. */
  notInText?: true
  /** Also on a drawing board and in an open menu, which have keys of their own. */
  always?: true
}

const of = (group: Group, scope: Scope, list: [id: string, label: string, keys: string | null | string[], more?: Partial<Command>][]): Command[] =>
  list.map(([id, label, keys, more]) => ({ id, label, group, scope, keys: keys === null ? [] : Array.isArray(keys) ? keys : [keys], ...more }))

export const COMMANDS: readonly Command[] = [
  ...of('General', 'app', [
    ['search', 'Search, or run a command', ['Mod+K', '/'], { always: true, find: 'find palette' }],
    ['create', 'Create anything', 'Alt+N', { always: true, find: 'new add list menu' }],
    ['undo', 'Undo your last change', 'Mod+Z', { notInText: true }],
    ['sidebar', 'Collapse or show the sidebar', '['],
    ['shortcuts', 'Keyboard shortcuts', '?', { find: 'keys help hotkeys' }],
    ['page.find', 'Search in the list on this page', 'F', { find: 'filter table' }],
    ['focus', 'Start the focus timer', 'Shift+F', { find: 'pomodoro countdown concentrate' }],
    ['sync', 'Sync now', 'Shift+S', { find: 'backup back up save github' }],
    ['theme', 'Switch light and dark', 'Shift+D', { find: 'theme mode appearance' }],
    ['edit-sidebar', 'Edit sidebar', 'Shift+E', { find: 'groups order names' }],
  ]),
  ...of('Create', 'app', [
    ['new.task', 'New task', ['N', 'C T'], { find: 'create add' }],
    ['new.note', 'New note', 'C N', { find: 'create add write' }],
    ['new.doc', 'New doc', 'C D', { find: 'create add write document' }],
    ['new.snippet', 'New snippet', 'C S', { find: 'create add code' }],
    ['new.project', 'New project', 'C P', { find: 'create add' }],
    ['new.phase', 'New phase', 'C A', { find: 'create add roadmap stage' }],
    ['new.milestone', 'New milestone', 'C M', { find: 'create add roadmap goal' }],
    ['new.folder', 'New folder', 'C F', { find: 'create add notes docs' }],
    ['new.handoff', 'Write a handoff', 'C O', { find: 'create add new agent continue' }],
    ['new.habit', 'New habit', 'C H', { find: 'create add routine daily' }],
    ['new.routine', 'New routine', 'C R', { find: 'create add habits daily' }],
    ['new.template', 'New routine template', 'C W', { find: 'create add routine habits' }],
    ['new.block', 'Plan time', 'C B', { find: 'create new block day schedule timeline today' }],
    ['new.journal', 'Write in today’s journal', 'C J', { find: 'create new entry diary mood' }],
    ['new.event', 'New calendar event', 'C E', { find: 'create add google meeting' }],
    ['new.mail', 'Write an email', 'C Shift+M', { find: 'create new gmail compose send message' }],
    ['new.gdoc', 'New Google Doc', 'C Shift+D', { find: 'create add drive document' }],
    ['new.gsheet', 'New Google Sheet', 'C Shift+H', { find: 'create add drive spreadsheet' }],
    ['new.issue', 'New issue', 'C I', { find: 'create add github bug' }],
    ['new.pull', 'New pull request', 'C U', { find: 'create add github merge pr' }],
    ['new.branch', 'New branch', 'C G', { find: 'create add github git' }],
    ['new.tag', 'New tag', 'C Shift+T', { find: 'create add github git version' }],
    ['new.release', 'New release', 'C L', { find: 'create add github publish version' }],
    ['new.repo', 'New repository', 'C Shift+R', { find: 'create add github repo' }],
    ['new.gist', 'New gist', 'C Shift+G', { find: 'create add github code' }],
    ['new.board', 'New project board', 'C Shift+B', { find: 'create add github kanban' }],
    ['new.skill', 'New skill', 'C K', { find: 'create add agent' }],
    ['new.database', 'New database connection', 'C V', { find: 'create add server postgres mysql sqlite mongodb connect' }],
    ['new.cache', 'New cache connection', 'C Shift+C', { find: 'create add server redis connect' }],
    ['new.storage', 'New object storage connection', 'C Shift+O', { find: 'create add server s3 bucket connect' }],
    ['new.request', 'New API request', 'C Q', { find: 'create add http curl' }],
    ['new.review', 'Weekly review', 'C Shift+E', { find: 'create new week report shipped stuck summary' }],
    ['new.status', 'New task status', 'C Shift+S', { find: 'create add' }],
    ['new.workspace', 'New workspace', 'C Shift+W', { find: 'create add connect existing restore' }],
  ]),
  ...of('Go to', 'app', ([
    ['home', 'Home', 'G H'], ['routine', 'Today', ['T', 'G Y'], 'routine habits day'], ['projects', 'Projects', 'G P'], ['inbox', 'All tasks', 'G T', 'inbox unsorted'], ['inbox/docs', 'All docs', 'G D'], ['inbox/notes', 'All notes', 'G N'],
    ['snippets', 'Snippets', 'G C', 'code'], ['skills', 'Skills', 'G K'], ['routine/routines', 'Routines', 'G R', 'habits'], ['routine/insights', 'Insights', 'G I'], ['routine/journal', 'Journal', 'G J'],
    ['databases', 'Databases', 'G B'], ['caches', 'Caches', 'G Shift+C'], ['storage', 'Object storage', 'G O'], ['api', 'API', 'G W', 'http request curl rest'],
    ['google/gmail', 'Gmail', 'G M', 'mail email'], ['google/calendar', 'Calendar', 'G L'], ['google/drive', 'Drive', 'G F', 'files'], ['google/docs', 'Docs and Sheets', 'G E', 'google'], ['google/photos', 'Photos', 'G Shift+F'],
    ['github', 'GitHub profile', 'G G'], ['github/notifications', 'GitHub notifications', 'G Shift+N'], ['github/pulls', 'GitHub pull requests', 'G Shift+P'], ['github/issues', 'GitHub issues', 'G Shift+I'], ['github/search', 'Search GitHub', 'G Shift+S'],
    ['github/repositories', 'GitHub repositories', 'G Shift+R'], ['github/stars', 'GitHub stars', 'G Shift+T'], ['github/gists', 'GitHub gists', 'G Shift+G'], ['github/projects', 'GitHub project boards', 'G Shift+B'], ['github/packages', 'GitHub packages', 'G Shift+K'],
    ['github/organizations', 'GitHub organizations', 'G Shift+O'], ['github/people', 'GitHub people', 'G Shift+E'], ['github/settings', 'GitHub account', 'G Shift+A'],
    ['notifications', 'Notifications', 'G U'], ['approvals', 'Approvals', 'G V'], ['activity', 'Activity', 'G A', 'history'], ['trash', 'Trash', 'G X', 'deleted'], ['settings', 'Settings', 'G S'],
  ] as [string, string, string | string[], string?][]).map(([path, label, keys, find]) => [`go.${path}`, label, keys, find ? { find } : {}])),
  ...of('Settings', 'app', ([
    ['workspace', 'Workspace', 'W'], ['account', 'GitHub', 'H'], ['connections', 'Google', 'G'], ['notifications', 'Notifications', 'N'], ['routine', 'Routine', 'R'], ['backup', 'Backup', 'B'], ['storage', 'Storage', 'S'],
    ['agents', 'AI agents', 'I'], ['statuses', 'Statuses', 'T'], ['appearance', 'Appearance', 'A'], ['shortcuts', 'Shortcuts', 'K'], ['data', 'Your data', 'D'],
  ] as const).map(([id, label, key]) => [`settings.${id}`, `${label} settings`, `, ${key}`])),
  ...of('In a project', 'project', [
    ['project.overview', 'Overview', '1'], ['project.roadmap', 'Roadmap', '2'], ['project.tasks', 'Tasks', '3'], ['project.handoff', 'Handoff', '4'], ['project.notes', 'Notes', '5'], ['project.docs', 'Docs', '6'],
    ['project.data', 'Data', '7'], ['project.github', 'GitHub', '8'], ['project.google', 'Google', '9'], ['project.activity', 'Activity', '0'],
    ['project.folder', 'Folder', '`', { find: 'local code git changes editor terminal' }],
    ['project.edit', 'Edit the project', 'Shift+P'], ['project.refresh', 'Check GitHub now', 'Shift+R', { find: 'refresh repo' }],
  ]),
  ...of('In an open task', 'task', [
    ['task.done', 'Check it off, or open it again', 'X', { find: 'done finish complete' }], ['task.status', 'Change its status', 'S'], ['task.priority', 'Change its priority', 'P'], ['task.size', 'Change its size', 'Z'], ['task.due', 'Change when it is due', 'D', { find: 'date' }],
    ['task.edit', 'Edit its title', 'E', { find: 'rename' }], ['task.plan', 'Plan time for it', 'B', { find: 'block schedule' }], ['task.focus', 'Focus on it', 'O', { find: 'timer pomodoro' }], ['task.locate', 'Copy its location for AI', 'L'], ['task.trash', 'Move it to Trash', 'Shift+X', { find: 'delete remove' }],
  ]),
  ...of('On the Today page', 'routine', [
    ['routine.today', 'Back to today', '0'], ['routine.day', 'Show a day', '1'], ['routine.week', 'Show a week', '2'], ['routine.month', 'Show a month', '3'],
  ]),
  ...of('In a database, cache or storage', 'data', [
    ['data.add', 'Add a row, document or key', 'A', { find: 'new insert record' }], ['data.table', 'New table or collection', 'Shift+T', { find: 'create add' }], ['data.database', 'New database or bucket', 'Shift+N', { find: 'create add' }],
    ['data.folder', 'New folder in the bucket', 'Shift+A', { find: 'create add' }], ['data.upload', 'Upload files to the bucket', 'U'], ['data.refresh', 'Read it again', 'R', { find: 'refresh reload' }],
  ]),
  ...of('In Google files', 'files', [['files.folder', 'New Drive folder', 'Shift+A', { find: 'create add' }], ['files.upload', 'Upload files to Drive', 'U']]),
]

export const COMMAND = new Map(COMMANDS.map(c => [c.id, c]))

/** Can both be heard at once, with neither page giving way to the other? The panel of a task is over the page. */
export const together = (a: Scope, b: Scope) => a === b || (a !== 'app' && b !== 'app' && (a === 'task' || b === 'task'))
