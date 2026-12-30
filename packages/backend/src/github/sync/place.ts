import { type BackupConfig, db } from '@devflow/core/database/db'

/** The backup was pointed at another repo while one ran: what that one learnt says nothing about the new place. */
export class MovedError extends Error {}
export const samePlace = (a: BackupConfig, b: BackupConfig | undefined) => !!b && a.owner === b.owner && a.repo === b.repo && a.branch === b.branch
/** Note how a backup to this place went; not when the backup is somewhere else by now. */
export const note = (config: BackupConfig, patch: Partial<BackupConfig>) => db.transaction('rw', db.backup, async () => {
  if (!samePlace(config, await db.backup.get('backup'))) return false
  await db.backup.update('backup', patch)
  return true
})
