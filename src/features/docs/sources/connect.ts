import { nameOf } from '../../../core/actions/sources'
import { sources, type SourceLink } from '../../../core/local/sources'
import { newId } from '../../../core/model/ids'
import type { Doc, Folder } from '../../../core/model/schemas'
import { act } from '../../../app/hooks'
import { inTurns } from './apply'
import { isFolder } from './check'
import { versionOfDoc } from './content'

/** More files by themselves are better chosen as their folder: each is looked at by itself from then on. */
const MOST = 100

/** One that was chosen, read under an id of its own. */
interface Seen { path: string; name: string; kind: SourceLink['kind']; big: number; files: { file: string; sha: string; item: { path: string; data: string; mime?: string } }[] }
async function readOne(path: string): Promise<Seen> {
  const look = newId(), { kind, path: real } = await sources.link(look, path)
  try {
    const { files } = await sources.state(look), name = nameOf(real.replace(/\\/g, '/')), small = files.filter(f => f.sha)
    return { path: real, name, kind, big: files.length - small.length, files: await inTurns(small, async f => {
      const { data, sha, mime } = await sources.read(look, f.path, 'disk')
      if (data === null || !sha) throw new Error(`${f.path || name} changed just now. Try again.`)
      return { file: f.path, sha, item: { path: f.path || name, data, mime } }
    }) }
  } finally { await sources.unlink(look) }
}

/** `big`: files left out for their size. `deaf`: what was brought in but doesn't listen, and why. */
export interface Added { ids: string[]; folders: string[]; big: number; deaf: string[] }

/** Brings files and whole folders of this computer into the docs, and listens to them from then on. Undone as one. */
export async function addFrom(paths: string[], place: { projectId: string | null; folderId: string | null }): Promise<Added> {
  if (paths.length > MOST) throw new Error(`Choose up to ${MOST} at once. For more, choose their folder.`)
  // All of it is read first: nothing is made in DevFlow when any of it can't be.
  const seen: Seen[] = []
  for (const path of paths) { const one = await readOne(path); if (!seen.some(s => s.path === one.path)) seen.push(one) }
  const files = seen.filter(s => s.kind === 'file'), folders = seen.filter(s => s.kind === 'folder')
  if (folders.length && !place.projectId) throw new Error('A folder needs a project to go in. Open a project’s Docs first.')
  const made = (await act('source.add', {
    ...place, files: files.flatMap(f => f.files.map(x => x.item)), folders: folders.map(f => ({ name: f.name, items: f.files.map(x => x.item) })),
  }, { throws: true }))!
  const all = [...files.map((from, n) => ({ from, id: made.docs[n].id, docs: [made.docs[n]] })), ...folders.map((from, n) => ({ from, id: made.folders[n].folder, docs: made.folders[n].docs }))]
  const deaf: string[] = []
  for (const { from, id, docs } of all) {
    // It is in the docs by now, so one that can't listen doesn't keep the others from it.
    try {
      await sources.link(id, from.path)
      const versions = await Promise.all(docs.map(versionOfDoc))
      await sources.settle(id, from.files.map((f, n) => ({ path: f.file, base: { disk: f.sha, app: versions[n] ?? null } })))
    } catch (e) { deaf.push(`${from.name}: ${(e as Error).message}`) }
  }
  return { ids: all.map(a => a.id), folders: made.folders.map((f: { folder: string }) => f.folder), big: seen.reduce((n, s) => n + s.big, 0), deaf }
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
