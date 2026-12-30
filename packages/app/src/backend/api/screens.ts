import type { Screens } from '../types'

const signIn = () => import('./SignIn').then(m => m.SignIn)
export const screens: Screens = {
  entry: { signin: signIn, changed: signIn },
  about: 'Your projects, on every device.',
  async otherWorkspaces() {
    const { bringInOthers, fill } = await import('@devflow/backend/api/connect')
    const added = await bringInOthers()
    return { added, fill: () => fill(added) }
  },
  addWorkspace: how => import('./AddWorkspace').then(m => m.addWorkspace(how)),
  settings: { account: () => import('./Panels').then(m => m.AccountPanel), backup: () => import('./Panels').then(m => m.SyncPanel) },
  settingNames: { account: 'Account', backup: 'Sync' },
  workspaceRows: () => import('./Panels').then(m => m.WorkspaceRows),
}
