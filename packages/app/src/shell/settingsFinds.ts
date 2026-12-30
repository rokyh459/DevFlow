import type { SettingFind } from '@devflow/kit/settings/find'

const of = (section: string, list: Omit<SettingFind, 'section'>[]): SettingFind[] => list.map(s => ({ ...s, section }))

/** The app's own settings, for the search. The modules bring theirs (settingsFind). */
export const APP_FINDS: SettingFind[] = [
  ...of('appearance', [
    { id: 'theme', label: 'Light or dark', find: 'theme mode night system' },
    { id: 'palette', label: 'Colour theme', find: 'color palette accent blue violet emerald amber crimson onyx' },
    { id: 'sidebar', label: 'Sidebar', find: 'edit navigation menu order hide' },
  ]),
  ...of('notifications', [
    { id: 'notifications', label: 'Notifications', find: 'turn all off mute' },
    { id: 'popups', label: 'Popups', find: 'notifications system alerts' },
    { id: 'sound', label: 'Sound', find: 'notifications ring tone' },
    { id: 'quiet-hours', label: 'Quiet hours', find: 'notifications do not disturb night' },
    { id: 'toolbar-number', label: 'Number on the toolbar icon', find: 'badge count unread', more: true },
    { id: 'notify-app', label: 'Notifications from DevFlow', find: 'due dates tasks reminder kinds', more: true },
    { id: 'notify-github', label: 'Notifications from GitHub', find: 'pull requests issues reviews kinds', more: true },
    { id: 'notify-google', label: 'Notifications from Google', find: 'gmail mail calendar events kinds', more: true },
    { id: 'notify-projects', label: 'Notifications of each project', find: 'mute', more: true },
  ]),
  ...of('workspace', [
    { id: 'workspace-name', label: 'Workspace name', find: 'rename' },
    { id: 'workspace-logo', label: 'Workspace logo', find: 'picture emoji icon' },
    { id: 'workspace-colour', label: 'Workspace colour', find: 'color' },
    { id: 'statuses', label: 'Statuses', find: 'tasks projects status add own todo done' },
    { id: 'delete-workspace', label: 'Delete the workspace', find: 'remove' },
  ]),
  ...of('backup', [{ id: 'sync-every', label: 'Sync every', find: 'backup how often minutes' }]),
  ...of('storage', [
    { id: 'space', label: 'Space', find: 'storage used left size' },
    { id: 'attached-files', label: 'Attached files', find: 'largest size' },
    { id: 'activity', label: 'Activity', find: 'your data history log' },
    { id: 'download', label: 'Download files', find: 'your data save zip' },
    { id: 'export', label: 'Export', find: 'your data json' },
    { id: 'import', label: 'Import', find: 'your data json' },
    { id: 'delete-data', label: 'Delete all data', find: 'your data erase clear remove reset start again' },
  ]),
  ...of('trash', [{ id: 'keep-deleted', label: 'Keep deleted things', find: 'trash days empty by itself clear after' }]),
]
