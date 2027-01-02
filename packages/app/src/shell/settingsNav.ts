import { Archive, Bell, Blocks, Bot, Boxes, CircleUser, FileText, Github, HardDrive, Keyboard, KeyRound, Palette, Plug, Repeat, Trash2, Wallet } from 'lucide-react'
import { screens } from '../backend'

/** Settings, a page for each part of it, under the heading it belongs to. `find`: what else it is looked for by. */
export const SETTINGS_SECTIONS = [
  { id: 'account', group: 'You', label: screens.settingNames.account, icon: screens.settingNames.account === 'GitHub' ? Github : CircleUser, find: 'account sign out login token permissions' },
  { id: 'appearance', group: 'You', label: 'Appearance', icon: Palette, find: 'theme dark light sidebar colors colour palette blue violet emerald amber crimson onyx' },
  { id: 'notifications', group: 'You', label: 'Notifications', icon: Bell, find: 'sound popup quiet hours alerts' },
  { id: 'shortcuts', group: 'You', label: 'Shortcuts', icon: Keyboard, find: 'keyboard keys hotkeys bindings change' },
  { id: 'workspace', group: 'Workspace', label: 'General', icon: Boxes, find: 'workspace name logo color delete switch status statuses todo done' },
  { id: 'modules', group: 'Workspace', label: 'Modules', icon: Blocks, find: 'features turn on off hide parts plugins' },
  { id: 'routine', group: 'Features', label: 'Routine', icon: Repeat, find: 'habits day week' },
  { id: 'expenses', group: 'Features', label: 'Expenses', icon: Wallet, find: 'money currency accounts categories rates' },
  { id: 'passwords', group: 'Features', label: 'Passwords', icon: KeyRound, find: 'master password recovery key lock categories security' },
  { id: 'docs', group: 'Features', label: 'Docs', icon: FileText, find: 'listen files folders this computer check how often default source sync' },
  { id: 'connections', group: 'Connections', label: 'Google', icon: Plug, find: 'connections gmail calendar drive docs sheets photos contacts connect' },
  { id: 'agents', group: 'Connections', label: 'AI agents', icon: Bot, find: 'mcp claude codex permissions approvals' },
  { id: 'backup', group: 'Data', label: screens.settingNames.backup, icon: Archive, find: 'sync repo restore conflicts' },
  { id: 'storage', group: 'Data', label: 'Storage', icon: HardDrive, find: 'files space drive size your data export import download activity' },
  { id: 'trash', group: 'Data', label: 'Trash', icon: Trash2, find: 'deleted restore bring back empty delete forever' },
] as const
export type SettingsSection = typeof SETTINGS_SECTIONS[number]
/** Pages that became a part of another. Their links, shortcuts and modules still name them. */
export const MOVED_SETTINGS: Record<string, string> = { statuses: 'workspace/statuses', data: 'storage/your-data', 'storage/trash': 'trash' }
/** `routine/planning`: the page, and the tab or the setting on it. */
export const settingsPlace = (place: string) => { const [section, at] = (MOVED_SETTINGS[place] ?? place).split('/'); return { section, at } }
/** Those of a list under their headings, in order; a heading with nothing in it isn't there. */
export const inGroups = (list: readonly SettingsSection[]) => [...new Set(list.map(s => s.group))].map(name => ({ name, sections: list.filter(s => s.group === name) }))
/** Those that mean something on the phone. */
export const PHONE_SETTINGS: readonly string[] = ['account', 'connections', 'notifications', 'backup', 'appearance']
