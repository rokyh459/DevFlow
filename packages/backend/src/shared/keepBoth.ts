import { db } from '@devflow/core/database/db'
import { base64Size } from '@devflow/core/actions/localFile'
import { newId, nowIso } from '@devflow/core/model/ids'

/** “plan.pdf” → “plan (other version).pdf” */
const renamed = (name: string) => name.replace(/(\.[^.]+)?$/, end => ` (other version)${end}`)

/**
 * An attached file changed here and on another device. There is no merging a picture or a PDF, so what was here goes on
 * as a file of its own beside it, and nothing is lost. Returns its id; null when no doc shows the file. Runs inside the
 * caller's transaction.
 */
export async function keepBoth(id: string, mine: string): Promise<string | null> {
  const doc = await db.docs.get(id)
  if (!doc?.file || doc.deletedAt) return null
  const copy = newId(), now = nowIso()
  const { embed: _, ...file } = doc.file
  await db.docs.put({ ...doc, id: copy, title: renamed(doc.title), file: { ...file, name: renamed(file.name), size: base64Size(mine) }, createdAt: now, updatedAt: now })
  await db.files.put({ id: copy, data: mine })
  return copy
}
