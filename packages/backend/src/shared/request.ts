import { currentWorkspace } from '@devflow/core/workspace/scope'
import type { SyncAnswer, SyncState } from '@devflow/core/backend'

/* A page asking the background about the backup. Small, as it is in the code every page starts with. */

const IDLE: SyncState = { running: false, waiting: false, nextAt: null }
const inExtension = () => typeof chrome !== 'undefined' && !!chrome.runtime?.id

export async function requestBackup(workspace = currentWorkspace()): Promise<SyncAnswer> {
  if (!inExtension()) return { ok: false, error: 'Backup only runs in the extension.' }
  return chrome.runtime.sendMessage({ type: 'devflow:backup-now', workspace })
}
export const backupState = (): Promise<SyncState> =>
  inExtension() ? chrome.runtime.sendMessage({ type: 'devflow:backup-state', workspace: currentWorkspace() }).then((r: SyncState) => r ?? IDLE, () => IDLE) : Promise.resolve(IDLE)
