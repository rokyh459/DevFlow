import { nameOf } from '@devflow/core/actions/entities/sources'
import { sources } from '@devflow/core/local/sources'
import { newId } from '@devflow/core/model/ids'
import type { Doc, Folder } from '@devflow/core/model/schemas'
import { byItself, type Run } from './apply'
import { isFolder } from './check'

/* Linking what is in DevFlow already, for the pages and for agents: nothing of a page is in here. */

/** Where a path really leads. Fails when a doc can't listen to what is there, or a folder can't. */
export async function placeFor(record: Doc | Folder, path: string): Promise<string> {
  const want = isFolder(record) ? 'folder' : 'file', look = newId()
  try {
    const { kind, path: real } = await sources.link(look, path)
    if (kind !== want) throw new Error(want === 'folder' ? 'Choose a folder.' : 'Choose a file.')
    return real
  } finally { await sources.unlink(look) }
}

/** What differs is asked about, nothing is taken over by itself. */
export async function listen(record: Doc | Folder, path: string, run: Run = byItself): Promise<string> {
  await placeFor(record, path)
  const { path: real } = await sources.link(record.id, path)
  // So that the other computers know it listens, and can say where theirs is.
  if (isFolder(record) || record.source) return real
  await run('source.mark', { items: [{ docId: record.id, source: { folder: null, path: nameOf(real.replace(/\\/g, '/')) } }] }, true)
  return real
}
