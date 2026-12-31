import type { Screens } from '../types'

export const screens: Screens = {
  entry: { signin: () => import('./SignIn').then(m => m.SignIn), changed: () => import('./AccountChanged').then(m => m.AccountChanged) },
  about: 'Your projects are kept in a private GitHub repo.',
  async otherWorkspaces() {
    const { bringInOthers, fill } = await import('@devflow/backend/github/sync/bring')
    const added = await bringInOthers()
    return { added, fill: () => fill(added) }
  },
  addWorkspace: how => import('./AddWorkspace').then(m => m.addWorkspace(how)),
  settings: { account: () => import('./AccountPanel').then(m => m.AccountPanel), backup: () => import('./BackupPanel').then(m => m.BackupPanel) },
  settingNames: { account: 'GitHub', backup: 'Backup' },
  workspaceRows: () => import('./WorkspaceRows').then(m => m.WorkspaceRows),
}
