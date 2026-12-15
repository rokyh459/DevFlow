import { Code2, FolderKanban, Home, Inbox, Settings, ShieldCheck, type LucideIcon } from 'lucide-react'

export interface NavItem { path: string; label: string; icon: LucideIcon }
export const NAV: NavItem[] = [
  { path: 'home', label: 'Home', icon: Home },
  { path: 'inbox', label: 'Unsorted', icon: Inbox },
  { path: 'projects', label: 'Projects', icon: FolderKanban },
  { path: 'snippets', label: 'Snippets', icon: Code2 },
]
export const APPROVALS: NavItem = { path: 'approvals', label: 'Approvals', icon: ShieldCheck }
export const SETTINGS: NavItem = { path: 'settings', label: 'Settings', icon: Settings }
