import { later } from '@devflow/core/each'
import { askPeer } from '@devflow/core/link/ask'
import { currentWorkspace, keyWorkspace, withWorkspace } from '@devflow/core/workspace/scope'
import type { BackendWorker } from '@devflow/core/backend'
import { appsBackup, backUp, backUpIfDue, backUpWaiting, backupState, canBackUp, changed, planBackup } from './backups'
import { appSide, connectLink, startLink } from './link/worker'
import { backupSource } from './notices'
import { isBackingUp, runBackup } from './sync/backup'
import { noteChange, SYNC_KEY } from './sync/schedule'

export const worker: BackendWorker = {
  canSync: canBackUp,
  sync: () => runBackup(),
  syncForBoth: async () => await askPeer('backup', {}, currentWorkspace()) ?? await runBackup(),
  state: backupState,
  elsewhere: appsBackup,
  async catchUp() {
    if (!(await canBackUp())) return
    if (isBackingUp()) await runBackup(true).catch(() => {}) // may have started before what brought us here
    await runBackup(true).catch(() => {})
  },
  async changed(soon = false) {
    if (!soon) return changed()
    void noteChange()
    later('plan', 0, planBackup)
  },
  syncIfDue: backUpIfDue,
  opened: () => backUp(),
  leaving: backUpWaiting,
  async storageChanged(key) {
    const ws = keyWorkspace(key, SYNC_KEY)
    if (ws) await withWorkspace(ws, planBackup)
  },
  notices: backupSource,
  link: { start: startLink, connect: connectLink, appSide },
}
