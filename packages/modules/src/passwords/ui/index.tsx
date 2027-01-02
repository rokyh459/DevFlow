import { useUi } from '@devflow/kit/data/state'
import type { UiPart } from '@devflow/kit/registry/parts'

export const passwordsUi: UiPart = {
  pages: { passwords: () => import('./Pages').then(m => m.PasswordsPage) },
  settings: { passwords: () => import('./Settings').then(m => m.PasswordsPanel) },
  settingsFind: [{ module: 'passwords', items: [
    { section: 'passwords', id: 'passwords-lock', label: 'Lock passwords after', find: 'master password recovery key timeout security' },
    { section: 'passwords', id: 'passwords-categories', label: 'Password categories', find: 'groups' },
    { section: 'passwords', id: 'passwords-files', label: 'Import and export passwords', find: 'csv chrome edge brave 1password bitwarden google authenticator' },
    { section: 'passwords', id: 'passwords-again', label: 'Delete all passwords', find: 'forgot master password reset' },
  ] }],
  commands: {
    'new.password': () => import('./open').then(m => m.newPassword()),
    'passwords.lock': () => import('../store/lock').then(async m => { await m.join(); await m.lock(); useUi.getState().toast({ text: 'Passwords is locked' }) }),
  },
  deployment: [{ module: 'passwords.projects', load: () => import('./project/Credentials').then(m => m.ProjectCredentials) }],
  environmentUse: [{ module: 'passwords', used: id => import('../store/environments').then(m => m.usedEnvironments(id)) }],
  search: [{ module: 'passwords', load: () => import('./search').then(m => m.passwordEntries) }],
}
