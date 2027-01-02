import { AUTH_KEY, getAuth } from '@devflow/core/session'
import { keyWorkspace } from '@devflow/core/workspace/scope'
import { db } from '@devflow/core/database/db'
import type { Backend } from '@devflow/core/backend'
import { accountChanged } from './account'
import { backupState, requestBackup } from '../shared/request'

/** Kept on this device, and backed up to a private GitHub repo of the person's own. */
export const backend: Backend = {
  id: 'github',
  async account(workspace) {
    const auth = await getAuth(workspace)
    return auth && { login: auth.login, name: auth.name, avatarUrl: auth.avatarUrl }
  },
  isAccountKey: key => keyWorkspace(key, AUTH_KEY) !== null,
  async entry(account) {
    const config = await db.backup.get('backup')
    // Signed in but the first backup hasn't been set up yet: sign-in isn't finished.
    return !account || !config ? 'signin' : accountChanged(config, account.login) ? 'changed' : 'in'
  },
  async status() {
    const c = await db.backup.get('backup')
    return c ? { place: `${c.owner}/${c.repo}`, at: c.lastSyncAt, error: c.lastError, paused: !!c.paused } : null
  },
  unsent: async paths => (await db.syncBase.bulkGet(paths)).some(b => !b),
  syncNow: requestBackup,
  syncState: backupState,
  versions: (type, record) => import('./versions').then(m => m.versions(type, record)),
  versionText: (type, record, id) => import('./versions').then(m => m.versionText(type, record, id)),
  deleteEverywhere: next => import('./sync/everywhere').then(m => m.markDeleted(next)),
  workspaceRenamed: () => import('./sync/backup').then(m => m.renameBackupRepo()),
}
