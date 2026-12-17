import { CalendarDays, Code2, FileSpreadsheet, FileText, FolderKanban, Github, HardDrive, Home, Image, ListTodo, Mail, Settings, ShieldCheck, StickyNote, type LucideIcon } from 'lucide-react'

export interface NavItem { path: string; label: string; icon: LucideIcon }
/** All tasks, docs and notes, in a project or not: a group of its own in the sidebar, one page each. */
export const UNSORTED: NavItem[] = [
  { path: 'inbox', label: 'Tasks', icon: ListTodo },
  { path: 'inbox/docs', label: 'Docs', icon: FileText },
  { path: 'inbox/notes', label: 'Notes', icon: StickyNote },
]
/** The connected Google services, each a page of its own. One that isn't connected isn't in the sidebar. */
export const GOOGLE: NavItem[] = [
  { path: 'google/gmail', label: 'Gmail', icon: Mail },
  { path: 'google/calendar', label: 'Calendar', icon: CalendarDays },
  { path: 'google/drive', label: 'Drive', icon: HardDrive },
  { path: 'google/docs', label: 'Docs and Sheets', icon: FileSpreadsheet },
  { path: 'google/photos', label: 'Photos', icon: Image },
]
export const NAV: NavItem[] = [
  { path: 'home', label: 'Home', icon: Home },
  { path: 'projects', label: 'Projects', icon: FolderKanban },
  { path: 'snippets', label: 'Snippets', icon: Code2 },
  { path: 'github', label: 'GitHub', icon: Github },
  ...UNSORTED,
  ...GOOGLE,
]
export const APPROVALS: NavItem = { path: 'approvals', label: 'Approvals', icon: ShieldCheck }
export const SETTINGS: NavItem = { path: 'settings', label: 'Settings', icon: Settings }
