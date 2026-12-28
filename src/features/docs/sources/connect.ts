import { nameOf } from '../../../core/actions/sources'
import { sources, type SourceLink } from '../../../core/local/sources'
import { newId } from '../../../core/model/ids'
import type { Doc, Folder } from '../../../core/model/schemas'
import { act } from '../../../app/hooks'
import { inTurns } from './apply'
import { isFolder } from './check'
import { versionOfDoc } from './content'

/** Brings a file or a whole folder of this computer into the docs, and listens to it from then on. Undone as one. */
export async function addFrom(path: string, place: { projectId: string | null; folderId: string | null }): Promise<{ id: string; kind: SourceLink['kind']; big: number }> {
  // Looked at under an id of its own first: nothing is made in DevFlow of what can't be read.
  const look = newId(), { kind, path: real } = await sources.link(look, path)
  try {
    if (kind === 'folder' && !place.projectId) throw new Error('A folder needs a project to go in. Open a project’s Docs first.')
    const { files } = await sources.state(look), name = nameOf(real.replace(/\\/g, '/'))
    const small = files.filter(f => f.sha)
    const items = await inTurns(small, async f => {
      const { data, sha, mime } = await sources.read(look, f.path, 'disk')
      if (data === null || !sha) throw new Error(`${f.path || name} changed just now. Try again.`)
      return { file: f.path, sha, item: { path: f.path || name, data, mime } }
    })
    const { docs, folder } = (await act('source.apply', { ...place, ...(kind === 'folder' ? { newFolder: name } : {}), items: items.map(i => i.item) }, { throws: true }))!
    const id = folder ?? docs[0].id
    await sources.link(id, real)
    const versions = await Promise.all(docs.map(versionOfDoc))
    await sources.settle(id, items.map((i, n) => ({ path: i.file, base: { disk: i.sha, app: versions[n] ?? null } })))
    return { id, kind, big: files.length - small.length }
  } finally { await sources.unlink(look) }
}

/** A doc or folder that is here already listens to a file or folder. What differs is asked about, nothing is taken over by itself. */
export async function listenTo(record: Doc | Folder, path: string): Promise<void> {
  const want = isFolder(record) ? 'folder' : 'file', look = newId()
  try { if ((await sources.link(look, path)).kind !== want) throw new Error(want === 'folder' ? 'Choose a folder.' : 'Choose a file.') } finally { await sources.unlink(look) }
  const { path: real } = await sources.link(record.id, path)
  // So that the other computers know it listens, and can say where theirs is.
  if (isFolder(record) || record.source) return
  const source = { folder: null, path: nameOf(real.replace(/\\/g, '/')) }
  await act('source.mark', { items: [{ docId: record.id, source }] }, { quiet: true, undo: false, throws: true })
}
