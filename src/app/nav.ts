import { Webhook, Archive, Bell, BookMarked, Bot, Boxes, Building2, CalendarDays, ChartColumn, CircleDot, Code2, Container, Database, Download, FileCode2, FileSpreadsheet, FileText, FolderKanban, Github, GitPullRequest, GraduationCap, HardDrive, Home, Image, Keyboard, ListChecks, ListTodo, Mail, Package, Palette, Plug, Repeat, Search, Settings, ShieldCheck, SquareKanban, Star, StickyNote, Trash2, type LucideIcon, UserCog, UserRound, Users, Zap, NotebookPen } from 'lucide-react'

export interface NavItem { path: string; label: string; icon: LucideIcon }
/** All tasks, docs and notes, in a project or not: a group of its own in the sidebar, one page each. */
export const UNSORTED: NavItem[] = [
  { path: 'inbox', label: 'Tasks', icon: ListTodo },
  { path: 'inbox/docs', label: 'Docs', icon: FileText },
  { path: 'inbox/notes', label: 'Notes', icon: StickyNote },
]
/** The person's day: what they do every day, and how it goes. */
export const ROUTINE: NavItem[] = [
  { path: 'routine', label: 'Today', icon: ListChecks },
  { path: 'routine/routines', label: 'Routines', icon: Repeat },
  { path: 'routine/insights', label: 'Insights', icon: ChartColumn },
  { path: 'routine/journal', label: 'Journal', icon: NotebookPen },
]
/** The person's own GitHub account, a page for each part of it. */
export const GITHUB: NavItem[] = [
  { path: 'github', label: 'Profile', icon: UserRound },
  { path: 'github/notifications', label: 'Notifications', icon: Bell },
  { path: 'github/pulls', label: 'Pull requests', icon: GitPullRequest },
  { path: 'github/issues', label: 'Issues', icon: CircleDot },
  { path: 'github/search', label: 'Search GitHub', icon: Search },
  { path: 'github/repositories', label: 'Repositories', icon: BookMarked },
  { path: 'github/stars', label: 'Stars', icon: Star },
  { path: 'github/gists', label: 'Gists', icon: FileCode2 },
  { path: 'github/projects', label: 'Project boards', icon: SquareKanban },
  { path: 'github/packages', label: 'Packages', icon: Package },
  { path: 'github/organizations', label: 'Organizations', icon: Building2 },
  { path: 'github/people', label: 'People', icon: Users },
  { path: 'github/settings', label: 'Account', icon: UserCog },
]
/** The connected Google services, each a page of its own. One that isn't connected isn't in the sidebar. */
export const GOOGLE: NavItem[] = [
  { path: 'google/gmail', label: 'Gmail', icon: Mail },
  { path: 'google/calendar', label: 'Calendar', icon: CalendarDays },
  { path: 'google/drive', label: 'Drive', icon: HardDrive },
  { path: 'google/docs', label: 'Docs and Sheets', icon: FileSpreadsheet },
  { path: 'google/photos', label: 'Photos', icon: Image },
]
/** What runs on this computer, or anywhere it can reach: a page for each kind. */
export const SERVICES: NavItem[] = [
  { path: 'databases', label: 'Databases', icon: Database },
  { path: 'caches', label: 'Caches', icon: Zap },
  { path: 'storage', label: 'Object storage', icon: Container },
  { path: 'api', label: 'API', icon: Webhook },
]
export const NAV: NavItem[] = [
  { path: 'home', label: 'Home', icon: Home },
  { path: 'projects', label: 'Projects', icon: FolderKanban },
  { path: 'snippets', label: 'Snippets', icon: Code2 },
  { path: 'skills', label: 'Skills', icon: GraduationCap },
  ...ROUTINE,
  ...SERVICES,
  ...UNSORTED,
  ...GITHUB,
  ...GOOGLE,
]
/** Sections whose pages each have a place of their own in the sidebar: the page open now, as a nav path. */
export const navPath = ([section = 'home', page]: string[]) => (section === 'routine' && page === 'run' ? section : page && ['inbox', 'github', 'google', 'routine'].includes(section) ? `${section}/${page}` : section)
export const APPROVALS: NavItem = { path: 'approvals', label: 'Approvals', icon: ShieldCheck }
export const SETTINGS: NavItem = { path: 'settings', label: 'Settings', icon: Settings }
/** Settings, a page for each part of it. `find`: what else it is looked for by. */
export const SETTINGS_SECTIONS = [
  { id: 'workspace', label: 'Workspace', icon: Boxes, find: 'name logo color delete switch' }, { id: 'account', label: 'GitHub', icon: Github, find: 'account sign out login token permissions' },
  { id: 'connections', label: 'Google', icon: Plug, find: 'connections gmail calendar drive docs sheets photos contacts connect' }, { id: 'notifications', label: 'Notifications', icon: Bell, find: 'sound popup quiet hours alerts' },
  { id: 'routine', label: 'Routine', icon: Repeat, find: 'habits day end week start morning evening streak reminder focus timer pomodoro break plan hours events unfinished journal review questions mood' },
  { id: 'backup', label: 'Backup', icon: Archive, find: 'sync repo restore conflicts' }, { id: 'storage', label: 'Storage', icon: HardDrive, find: 'files space drive size' },
  { id: 'agents', label: 'AI agents', icon: Bot, find: 'mcp claude codex permissions approvals' }, { id: 'statuses', label: 'Statuses', icon: CircleDot, find: 'status colors todo done' },
  { id: 'shortcuts', label: 'Shortcuts', icon: Keyboard, find: 'keyboard keys hotkeys bindings change' },
  { id: 'appearance', label: 'Appearance', icon: Palette, find: 'theme dark light sidebar colors colour palette blue violet emerald amber crimson onyx' }, { id: 'data', label: 'Your data', icon: Download, find: 'export import download' },
  { id: 'trash', label: 'Trash', icon: Trash2, find: 'deleted restore bring back empty delete forever' },
] as const
/** Those that mean something on the phone. */
export const PHONE_SETTINGS: readonly string[] = ['account', 'notifications', 'backup', 'appearance']
