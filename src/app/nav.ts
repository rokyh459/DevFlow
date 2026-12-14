import {
  Sun, Inbox, UserCheck, Bell, GitBranch, CircleDot, FolderKanban, Flag, Bug, FileText, Code2, Timer, BarChart3, History, FlaskConical, Settings, type LucideIcon,
} from 'lucide-react'

export interface NavItem { path: string; label: string; icon: LucideIcon }

/**
 * Every page, in its default group. The sidebar's layout (groups, order, names, hidden pages) is the user's: see
 * useNavLayout in sidebar.ts. This is only the starting point and the source of icons and default names.
 */
export const NAV: { group: string | null; items: NavItem[] }[] = [
  { group: 'Home', items: [
    { path: 'today', label: 'Today', icon: Sun },
    { path: 'inbox', label: 'Inbox', icon: Inbox },
    { path: 'mine', label: 'My work', icon: UserCheck },
  ] },
  { group: 'Plan', items: [
    { path: 'projects', label: 'Projects', icon: FolderKanban },
    { path: 'roadmap', label: 'Roadmap', icon: Flag },
    { path: 'bugs', label: 'Bugs', icon: Bug },
  ] },
  { group: 'Code', items: [
    { path: 'repos', label: 'Repositories', icon: GitBranch },
    { path: 'issues', label: 'Issues & PRs', icon: CircleDot },
  ] },
  { group: 'Knowledge', items: [
    { path: 'notes', label: 'Notes & docs', icon: FileText },
    { path: 'snippets', label: 'Snippets', icon: Code2 },
  ] },
  { group: 'Track', items: [
    { path: 'time', label: 'Time', icon: Timer },
    { path: 'reports', label: 'Reports', icon: BarChart3 },
  ] },
]

/** Pinned to the bottom of the rail. */
export const SYSTEM_NAV: { group: string | null; items: NavItem[] }[] = [
  { group: null, items: [
    { path: 'notifications', label: 'Notifications', icon: Bell },
    { path: 'activity', label: 'Activity', icon: History },
    { path: 'sandbox', label: 'Sandbox', icon: FlaskConical },
    { path: 'settings', label: 'Settings', icon: Settings },
  ] },
]
