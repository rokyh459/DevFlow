import { db } from '@devflow/core/database/db'
import type { NotifyInput } from '@devflow/core/notify/notify'
import { conflictNotice } from '../shared/conflicts'

/** A backup that fails, or a repo that became public: once until a backup works again. New conflicts, once each. */
export async function backupSource(): Promise<NotifyInput[]> {
  const out: NotifyInput[] = []
  const config = await db.backup.get('backup')
  if (config?.lastError) {
    const streak = config.lastSyncAt ?? 'never'
    out.push(config.paused === 'public'
      ? { kind: 'app.backup_failed', dedupeKey: `backup:public:${streak}`, route: 'settings/backup', title: 'The backup repo is public', body: 'Backup is paused until it is private.' }
      : { kind: 'app.backup_failed', dedupeKey: `backup:failed:${streak}`, route: 'settings/backup', title: 'The backup failed', body: config.lastError })
  }
  return [...out, ...await conflictNotice()]
}
