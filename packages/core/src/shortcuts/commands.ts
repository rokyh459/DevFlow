/*
 * Everything a shortcut can do, in one list: the search, the list of shortcuts, the tooltips and Settings all read it.
 * What each one runs is in packages/kit/src/shortcuts/commands.tsx; a page's own are given by the page while it is open (useCommands).
 */

/** Where it works: anywhere, or only while that is open. The panel of a task opens over any page. */
export type Scope = 'app' | 'project' | 'folder' | 'repo' | 'doc' | 'api' | 'task' | 'routine' | 'run' | 'journal' | 'insights' | 'data' | 'files' | 'mail' | 'calendar' | 'photos' | 'notifications'
export type Group = 'General' | 'Create' | 'Go to' | 'Settings' | 'In a project' | 'In a project’s folder' | 'In a project’s GitHub' | 'In an open doc' | 'In API requests' | 'In an open task' | 'On the Today page' | 'While a routine runs' | 'In the journal' | 'In Insights' | 'In a database, cache or storage' | 'In Google files' | 'In Gmail' | 'In Google Calendar' | 'In Photos' | 'In Notifications'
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
    ['passwords.lock', 'Lock passwords', 'Alt+L', { find: 'secure close master' }],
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
    ['new.expense', 'New expense', 'C X', { find: 'create add money spent spend cost' }],
    ['new.income', 'New income', 'C Y', { find: 'create add money earned salary' }],
    ['new.password', 'New password', 'C Z', { find: 'create add login account credential' }],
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
    ['expenses', 'Expenses', 'G Q', 'money spent month bills budget savings loans'], ['expenses/transactions', 'Transactions', 'G Shift+Q', 'money history spent earned'],
    ['passwords', 'Passwords', 'G Z', 'logins accounts 2fa keys'],
    ['databases', 'Databases', 'G B'], ['caches', 'Caches', 'G Shift+C'], ['storage', 'Object storage', 'G O'], ['api', 'API', 'G W', 'http request curl rest'],
    ['google/gmail', 'Gmail', 'G M', 'mail email'], ['google/calendar', 'Calendar', 'G L'], ['google/drive', 'Drive', 'G F', 'files'], ['google/docs', 'Docs and Sheets', 'G E', 'google'], ['google/photos', 'Photos', 'G Shift+F'],
    ['github', 'GitHub profile', 'G G'], ['github/notifications', 'GitHub notifications', 'G Shift+N'], ['github/pulls', 'GitHub pull requests', 'G Shift+P'], ['github/issues', 'GitHub issues', 'G Shift+I'], ['github/search', 'Search GitHub', 'G Shift+S'],
    ['github/repositories', 'GitHub repositories', 'G Shift+R'], ['github/stars', 'GitHub stars', 'G Shift+T'], ['github/gists', 'GitHub gists', 'G Shift+G'], ['github/projects', 'GitHub project boards', 'G Shift+B'], ['github/packages', 'GitHub packages', 'G Shift+K'],
    ['github/organizations', 'GitHub organizations', 'G Shift+O'], ['github/people', 'GitHub people', 'G Shift+E'], ['github/settings', 'GitHub account', 'G Shift+A'],
    ['notifications', 'Notifications', 'G U'], ['approvals', 'Approvals', 'G V'], ['activity', 'Activity', 'G A', 'history'], ['trash', 'Trash', 'G X', 'deleted'], ['settings', 'Settings', 'G S'],
  ] as [string, string, string | string[], string?][]).map(([path, label, keys, find]) => [`go.${path}`, label, keys, find ? { find } : {}])),
  ...of('Settings', 'app', ([
    ['workspace', 'General', 'W'], ['account', 'GitHub', 'H'], ['connections', 'Google', 'G'], ['notifications', 'Notifications', 'N'], ['routine', 'Routine', 'R'], ['expenses',
      'Expenses', 'E'], ['passwords', 'Passwords', 'P'],
    ['docs', 'Docs', 'F'], ['backup', 'Backup', 'B'], ['storage', 'Storage', 'S'], ['trash', 'Trash', 'X'],
    ['agents', 'AI agents', 'I'], ['statuses', 'Statuses', 'T'], ['appearance', 'Appearance', 'A'], ['modules', 'Modules', 'M'], ['shortcuts', 'Shortcuts', 'K'], ['data', 'Your data', 'D'],
  ] as const).map(([id, label, key]) => [`settings.${id}`, `${label} settings`, `, ${key}`])),
  ...of('In a project', 'project', [
    ['project.overview', 'Overview', '1'], ['project.roadmap', 'Roadmap', '2'], ['project.tasks', 'Tasks', '3'], ['project.handoff', 'Handoff', '4'], ['project.notes', 'Notes', '5'], ['project.docs', 'Docs', '6'],
    ['project.data', 'Data', '7'], ['project.github', 'GitHub', '8'], ['project.google', 'Google', '9'], ['project.activity', 'Activity', '0'], ['project.expenses', 'Expenses', 'Shift+B'],
    ['project.deployments', 'Deployments', 'Shift+H', { find: 'deploy environments staging production hosting live credentials keys secrets env services servers' }],
    ['project.folder', 'Folder', '`', { find: 'local code git changes editor terminal' }],
    ['project.edit', 'Edit the project', 'Shift+P'], ['project.refresh', 'Check GitHub now', 'Shift+R', { find: 'refresh repo' }],
  ]),
  // V, then a letter, is one of the views where a page inside a project has them: the numbers are the project's tabs.
  ...of('In a project’s folder', 'folder', [
    ['folder.work', 'Start work, or stop it', 'Shift+W', { find: 'run docker containers compose dev server' }], ['folder.editor', 'Open it in your editor', 'Shift+O', { find: 'code vscode' }], ['folder.terminal', 'Open a terminal in it', 'Shift+T', { find: 'shell console' }],
    ['folder.refresh', 'Read the folder again', 'R', { find: 'refresh reload git' }], ['folder.changes', 'Changes', 'V C', { find: 'git diff commit' }], ['folder.services', 'Services', 'V S', { find: 'scripts containers docker' }], ['folder.env', '.env', 'V E', { find: 'variables' }], ['folder.map', 'Map of the code', 'V M'],
    ['folder.rescan', 'Read the code for the map again', 'Shift+M', { find: 'rescan refresh' }],
  ]),
  ...of('In a project’s GitHub', 'repo', [
    ['repo.summary', 'Overview of the repo', 'V O'], ['repo.code', 'Code', 'V F', { find: 'files' }], ['repo.commits', 'Commits', 'V C'], ['repo.pulls', 'Pull requests', 'V P'], ['repo.issues', 'Issues', 'V I'], ['repo.actions', 'Actions', 'V A', { find: 'checks runs ci' }],
    ['repo.releases', 'Releases', 'V R'], ['repo.tags', 'Tags', 'V T'], ['repo.branches', 'Branches', 'V B'], ['repo.labels', 'Labels', 'V L'], ['repo.discussions', 'Discussions', 'V D'], ['repo.security', 'Security', 'V S'], ['repo.insights', 'Insights of the repo', 'V N'], ['repo.settings', 'Settings of the repo', 'V E'],
    ['repo.open', 'Open this on GitHub', 'Shift+O'],
  ]),
  ...of('In an open doc', 'doc', [
    ['doc.next', 'The next doc', 'J'], ['doc.prev', 'The doc before', 'K'], ['doc.list', 'Show or hide the list of docs', 'I'], ['doc.edit', 'Edit the web page', 'W', { find: 'html write' }], ['doc.rename', 'Change its title', 'R', { find: 'rename description' }],
    ['doc.history', 'Earlier versions', 'H', { find: 'history' }], ['doc.print', 'Print it', 'Q', { find: 'pdf' }], ['doc.locate', 'Copy its location for AI', 'Shift+L'], ['doc.trash', 'Move the doc to Trash', '#', { find: 'delete remove' }],
  ]),
  ...of('In API requests', 'api', [
    ['api.send', 'Send the request, or cancel it', 'Alt+R', { find: 'run connect' }], ['api.save', 'Save the request', 'Mod+S'], ['api.url', 'Go to the address', 'U', { find: 'url' }], ['api.next', 'The next open request', 'J', { find: 'tab' }], ['api.prev', 'The open request before', 'K', { find: 'tab' }], ['api.close', 'Close the request', 'Shift+W', { find: 'tab' }],
    ['api.params', 'Params', 'V P', { find: 'query' }], ['api.auth', 'Auth', 'V A', { find: 'token password' }], ['api.headers', 'Headers', 'V H'], ['api.body', 'Body', 'V B', { find: 'json' }], ['api.scripts', 'Scripts', 'V S', { find: 'tests' }], ['api.settings', 'Settings of the request', 'V E', { find: 'timeout redirects' }], ['api.about', 'Docs of the request', 'V D', { find: 'examples' }],
    ['api.copy', 'Duplicate the request', 'Shift+U'], ['api.curl', 'Copy it as cURL', 'Y'], ['api.code', 'Show it as code', 'Shift+Y'], ['api.variables', 'Variables', 'Shift+V', { find: 'environments' }], ['api.history', 'What was sent before', 'H', { find: 'history' }], ['api.import', 'Import requests', 'I', { find: 'postman curl openapi' }],
  ]),
  ...of('In an open task', 'task', [
    ['task.done', 'Check it off, or open it again', 'X', { find: 'done finish complete' }], ['task.status', 'Change its status', 'S'], ['task.priority', 'Change its priority', 'P'], ['task.size', 'Change its size', 'Z'], ['task.due', 'Change when it is due', 'D', { find: 'date' }],
    ['task.edit', 'Edit its title', 'E', { find: 'rename' }], ['task.plan', 'Plan time for it', 'B', { find: 'block schedule' }], ['task.focus', 'Focus on it', 'O', { find: 'timer pomodoro' }], ['task.locate', 'Copy its location for AI', 'L'], ['task.trash', 'Move it to Trash', 'Shift+X', { find: 'delete remove' }],
  ]),
  ...of('On the Today page', 'routine', [
    ['routine.today', 'Back to today', '0'], ['routine.day', 'Show a day', '1'], ['routine.week', 'Show a week', '2'], ['routine.month', 'Show a month', '3'],
  ]),
  ...of('While a routine runs', 'run', [
    ['run.done', 'Done, on to the next step', 'Y', { find: 'check finish' }], ['run.next', 'Go on, and leave it open', 'J', { find: 'not now' }], ['run.back', 'The step before', 'K'], ['run.skip', 'Skip the step', 'W', { find: 'not today' }], ['run.timer', 'Start or pause its timer', 'R', { find: 'resume' }],
  ]),
  ...of('In the journal', 'journal', [
    ['journal.today', 'Back to today', '0'], ['journal.day', 'Look back on a day', '1'], ['journal.week', 'Look back on a week', '2'], ['journal.prev', 'The day or week before', 'K'], ['journal.next', 'The day or week after', 'J'],
  ]),
  ...of('In Insights', 'insights', [
    ['insights.4w', 'Show 4 weeks', '1'], ['insights.3m', 'Show 3 months', '2'], ['insights.1y', 'Show a year', '3'],
    ['insights.export', 'Export as CSV', 'Shift+C', { find: 'download spreadsheet' }],
  ]),
  ...of('In a database, cache or storage', 'data', [
    ['data.add', 'Add a row, document or key', 'A', { find: 'new insert record' }], ['data.table', 'New table or collection', 'Shift+T', { find: 'create add' }], ['data.database', 'New database or bucket', 'Shift+N', { find: 'create add' }],
    ['data.folder', 'New folder in the bucket', 'Shift+A', { find: 'create add' }], ['data.upload', 'Upload files to the bucket', 'U'], ['data.refresh', 'Read it again', 'R', { find: 'refresh reload' }],
  ]),
  ...of('In Google files', 'files', [['files.folder', 'New Drive folder', 'Shift+A', { find: 'create add' }], ['files.upload', 'Upload files to Drive', 'U'], ['files.refresh', 'Get the latest from Google', 'R', { find: 'refresh reload' }]]),
  ...of('In Gmail', 'mail', [
    ['mail.next', 'The next conversation', 'J'], ['mail.prev', 'The conversation before', 'K'], ['mail.reply', 'Reply', 'R', { find: 'answer' }], ['mail.all', 'Reply to all', 'A', { find: 'answer' }], ['mail.forward', 'Forward', 'W'], ['mail.archive', 'Archive it, or move it back to the inbox', 'Y'],
    ['mail.star', 'Star it, or take the star off', '*'], ['mail.unread', 'Mark it as unread', 'Shift+U'], ['mail.trash', 'Move it to the trash, or take it out', '#', { find: 'delete remove restore' }], ['mail.full', 'Full screen, or back', 'M'], ['mail.refresh', 'Get the latest mail', 'Shift+R', { find: 'reload' }],
  ]),
  ...of('In Google Calendar', 'calendar', [
    ['calendar.today', 'Back to today', '0'], ['calendar.month', 'Show a month', '1'], ['calendar.week', 'Show a week', '2'], ['calendar.list', 'Show a list', '3'], ['calendar.prev', 'Earlier', 'K'], ['calendar.next', 'Later', 'J'],
    ['calendar.add', 'New event on this day', 'A', { find: 'create' }], ['calendar.refresh', 'Get the latest events', 'R', { find: 'reload' }],
  ]),
  ...of('In Photos', 'photos', [['photos.pick', 'Pick from Google Photos', 'A', { find: 'add' }], ['photos.upload', 'Add photos from this computer', 'U', { find: 'upload' }]]),
  // Approving has no key on purpose: what an agent may change is never decided by a key pressed by mistake.
  ...of('In Notifications', 'notifications', [
    ['notifications.read', 'Mark all as read', 'M'], ['notifications.unread', 'Only what is unread, or all', 'U'], ['notifications.all', 'From everywhere', '1'], ['notifications.app', 'From DevFlow', '2'], ['notifications.github', 'From GitHub', '3'], ['notifications.google', 'From Google', '4'],
  ]),
]

export const COMMAND = new Map(COMMANDS.map(c => [c.id, c]))

/** Pages that are inside a project, whose own keys work there too. */
const IN_PROJECT = new Set<Scope>(['folder', 'repo', 'doc', 'api'])
/** Can both be heard at once, with neither page giving way to the other? The panel of a task is over the page. */
export const together = (a: Scope, b: Scope) => a === b || (a !== 'app' && b !== 'app' && (a === 'task' || b === 'task' || (a === 'project' && IN_PROJECT.has(b)) || (b === 'project' && IN_PROJECT.has(a))))
