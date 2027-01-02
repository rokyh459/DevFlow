import { askPeer } from '@devflow/core/link/ask'
import { getAuth } from '@devflow/core/session'
import { isBackingUp, runBackup } from './sync/backup'
import { getSyncMinutes, nextSyncAt, noteChange, syncState } from './sync/schedule'
import { getWorkspace } from '@devflow/core/workspace/registry'
import { currentWorkspace } from '@devflow/core/workspace/scope'
import { db } from '@devflow/core/database/db'
import { inEach, later } from '@devflow/core/each'

/* Backups, when schedule.ts says, in the workspace being worked in. The tick starts what a stopped worker's timer didn't. */

export const canBackUp = async () => !!(await getAuth()) && !!(await db.backup.get('backup'))
/** While the desktop app runs it backs up for both, what is made here too: null when it doesn't. */
export const appsBackup = () => askPeer('backupState', {}, currentWorkspace())
export const backupState = async () => ({ running: isBackingUp(), waiting: !!(await syncState()).waiting, nextAt: (await canBackUp()) ? await nextBackup() : null })
export async function backUp(quick = false) {
  if (isBackingUp() || !(await canBackUp()) || await appsBackup()) return
  await runBackup(quick).catch(e => console.warn('[DevFlow] backup:', (e as Error).message))
  // It may have been deleted on another computer, and then here.
  if (await getWorkspace(currentWorkspace())) await planBackup()
}
/** For when DevFlow or Chrome closes: what waits goes now, whatever the period says. */
export const backUpWaiting = () => inEach(async () => { if ((await syncState()).waiting) await backUp() })
async function nextBackup() {
  const [state, minutes, config] = await Promise.all([syncState(), getSyncMinutes(), db.backup.get('backup')])
  const time = (iso?: string | null) => (iso ? Date.parse(iso) : null)
  return nextSyncAt({ ...state, minutes, pushedAt: time(config?.lastPushedAt), syncedAt: time(config?.lastSyncAt) })
}
/** A timer for a backup due within the minute; a later one is the tick's. */
export async function planBackup() {
  const wait = (await nextBackup()) - Date.now()
  later('backup', wait < 60_000 ? Math.max(0, wait) : null, backUpIfDue)
}
/** Looked at again: the period or the last change may be another by now. */
export async function backUpIfDue() {
  if (isBackingUp() || !(await canBackUp())) return
  if ((await nextBackup()) <= Date.now()) await backUp(true)
  else await planBackup()
}
export const changed = () => noteChange().then(planBackup)
