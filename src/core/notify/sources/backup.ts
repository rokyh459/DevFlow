import { db } from '../../../database/db'
import type { NotifyInput } from '../notify'

/** A backup that fails, or a repo that became public: once until a backup works again. New conflicts, once each. */
export async function backupSource(): Promise<NotifyInput[]> {
  const out: NotifyInput[] = []
  const config = await db.backup.get('backup')
  if (config?.lastError) {
    const streak = config.lastSyncAt ?? 'never'
    out.push(config.paused === 'public'
      ? { kind: 'app.backup_failed', dedupeKey: `backup:public:${streak}`, route: 'settings/backup', title: 'The backup repo is public', body: 'Nothing more is sent to it until it is private again.' }
      : { kind: 'app.backup_failed', dedupeKey: `backup:failed:${streak}`, route: 'settings/backup', title: 'The backup failed', body: config.lastError })
  }
  const conflicts = await db.conflicts.toArray()
  if (conflicts.length) {
    const newest = conflicts.reduce((a, b) => (a.at >= b.at ? a : b))
    out.push({ kind: 'app.conflict', dedupeKey: `conflict:${newest.id}`, route: 'settings/backup', title: conflicts.length === 1 ? 'Something changed in two places' : `${conflicts.length} things changed in two places`, body: 'This computer’s version is in use. Pick the one to keep.' })
  }
  return out
}
