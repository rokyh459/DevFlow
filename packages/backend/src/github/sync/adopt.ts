import { type BackupConfig, db, type SyncBase } from '@devflow/core/database/db'
import { baseOf, extrasOf, localFiles, shaFrom, kindOf } from './localFiles'

/**
 * The desktop app backed up what this side has too. Remember it as if it had been done here, so the next backup from
 * here starts from that one and nothing looks changed on both sides. Only what is the same here counts; true when
 * that is everything.
 */
export async function adoptBackup(config: Pick<BackupConfig, 'owner' | 'repo' | 'branch' | 'lastCommit' | 'lastSyncAt' | 'lastPushedAt'>, shas: Record<string, string>): Promise<boolean> {
  const mine = await db.backup.get('backup')
  if (!mine || mine.owner !== config.owner || mine.repo !== config.repo || mine.branch !== config.branch) return false
  const local = await localFiles()
  const bases = new Map((await db.syncBase.toArray()).map(b => [b.path, b])), extras = extrasOf(bases), shaHere = shaFrom(bases, extras)
  let all = true
  const rows: SyncBase[] = []
  for (const [path, sha] of Object.entries(shas)) {
    const file = local.get(path)
    if (kindOf(path) === 'generated') rows.push({ path, sha, content: '' })
    else if (file && (await shaHere(path, file)) === sha) rows.push(baseOf(path, sha, file, extras))
    else all = false
  }
  for (const [path, file] of local) if (file.kind !== 'generated' && !(path in shas)) all = false
  await db.transaction('rw', db.syncBase, db.backup, async () => {
    const gone = (await db.syncBase.toCollection().primaryKeys()).filter(p => !(p in shas) && !local.has(p))
    await db.syncBase.bulkDelete(gone)
    await db.syncBase.bulkPut(rows)
    // Without all of it the repo is looked through again, whatever its last commit is.
    await db.backup.update('backup', { lastCommit: all ? config.lastCommit : null, lastSyncAt: config.lastSyncAt, lastPushedAt: config.lastPushedAt ?? null, lastError: null, paused: null })
  })
  return all
}
