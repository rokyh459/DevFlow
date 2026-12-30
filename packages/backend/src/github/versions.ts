import { github } from '@devflow/core/github/token'
import type { Doc, Note } from '@devflow/core/model/schemas'
import { deserializeRecord, pathFor } from '@devflow/core/sync/files'
import { db } from '@devflow/core/database/db'

/* Earlier versions of a doc or a note: one for every commit of the backup repo in which its file changed. */

async function source() {
  const c = await db.backup.get('backup')
  if (!c) throw new Error('There is no backup yet.')
  // On the workspace's own branch: a repo can hold several workspaces' backups.
  return { gh: await github(), ref: { owner: c.owner, repo: c.repo }, branch: c.branch }
}

export async function versions(type: 'doc' | 'note', record: Doc | Note) {
  const { gh, ref, branch } = await source()
  return (await gh.history(ref, pathFor(type, record), branch)).map(v => ({ id: v.sha, date: v.date }))
}

export async function versionText(type: 'doc' | 'note', record: Doc | Note, id: string) {
  const { gh, ref } = await source()
  const text = await gh.getFile(ref, pathFor(type, record), id)
  if (text === null) throw new Error('That version can’t be read.')
  return String(deserializeRecord(text, 'format' in record ? record.format : 'md').body ?? '')
}
