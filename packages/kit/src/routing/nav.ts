import { Webhook, Bell, BookMarked, Building2, CalendarDays, ChartColumn, CircleDot, Code2, Container, Database, FileCode2, FileSpreadsheet, FileText, FolderKanban, GitPullRequest,
  GraduationCap, HardDrive, Home, Image, KeyRound, ListChecks, ListTodo, Mail, Package, Repeat, Search, Settings, ShieldCheck, SquareKanban, Star, StickyNote, Goal, PiggyBank,
    ReceiptText, Wallet, type LucideIcon, UserCog, UserRound, Users, Zap, NotebookPen } from 'lucide-react'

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
/** What is earned and spent. */
export const MONEY: NavItem[] = [
  { path: 'expenses', label: 'Expenses', icon: Wallet },
  { path: 'expenses/transactions', label: 'Transactions', icon: ReceiptText },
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
  { path: 'passwords', label: 'Passwords', icon: KeyRound },
  ...ROUTINE,
  ...MONEY,
  ...SERVICES,
  ...UNSORTED,
  ...GITHUB,
  ...GOOGLE,
]
/** Sections whose pages each have a place of their own in the sidebar: the page open now, as a nav path. */
const placeOf = ([section = 'home', page]: string[]) => {
  // What else was under it is that one page now.
  if (section === 'expenses') return page === 'transactions' ? `${section}/${page}` : section
  return section === 'routine' && page === 'run' ? section : page && ['inbox', 'github', 'google', 'routine'].includes(section) ? `${section}/${page}` : section
}
export const navPath = placeOf
export const APPROVALS: NavItem = { path: 'approvals', label: 'Approvals', icon: ShieldCheck }
export const SETTINGS: NavItem = { path: 'settings', label: 'Settings', icon: Settings }
