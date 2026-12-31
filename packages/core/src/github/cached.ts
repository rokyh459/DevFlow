import { db } from '../database/db'
import type { RepoSnapshot } from './repo'

/** What was last read of a repo, however its name is written. Found by the names alone: a snapshot is big, and there is one for every repo. */
export async function cachedSnapshot(repo: string | null | undefined): Promise<RepoSnapshot | null> {
  if (!repo) return null
  const name = (await db.repoCache.toCollection().primaryKeys()).find(k => k.toLowerCase() === repo.toLowerCase())
  return name === undefined ? null : (await db.repoCache.get(name)) ?? null
}
