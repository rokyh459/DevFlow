import { bytesToBase64 } from '@devflow/core/b64'
import { execute } from '@devflow/core/actions/registry'
import type { ResultOf } from '@devflow/core/actions/results'
import { db } from '@devflow/core/database/db'
import { base64ToBytes } from '@devflow/core/github/bytes'
import { sources, type Settle } from '@devflow/core/local/sources'
import type { Doc } from '@devflow/core/model/schemas'
import { isFolder, type Checked, type SourceChange } from './check'
import { asText, bytesOfDoc, likeFile, versionOfDoc } from './content'

/* What the person decided, done on both sides: first in DevFlow, then in the file, and only then is it agreed on. */

/** Use the file, use DevFlow's, keep the two beside each other, or a text put together from both. */
export type Decision = { change: SourceChange; take: 'disk' | 'app' | 'both' } | { change: SourceChange; take: 'text'; text: string }

/** Runs what goes in DevFlow. A page has its own, which says what it did (ui/sources/decide.ts). `quiet`: only a note on a doc. */
export type Run = <N extends 'source.apply' | 'source.mark' | 'source.move'>(name: N, input: unknown, quiet?: boolean) => Promise<ResultOf<N>>
const byItself: Run = async (name, input) => (await execute(name, input, { via: 'system', actor: null })).result

const AT_ONCE = 8
export async function inTurns<T, R>(items: T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = []
  for (let i = 0; i < items.length; i += AT_ONCE) out.push(...await Promise.all(items.slice(i, i + AT_ONCE).map(work)))
  return out
}

/** The contents both sides had when they were looked at. Fails when either is another by now. */
export async function contentsOf(link: string, c: SourceChange) {
  const [file, doc] = await Promise.all([
    c.disk ? sources.read(link, c.path, 'disk') : null,
    c.doc ? db.docs.get(c.doc.id) as Promise<Doc | undefined> : null,
  ])
  if ((file?.sha ?? null) !== c.disk) throw new Error(`${c.name} changed on this computer just now. Look at it again.`)
  if (c.doc && (!doc || doc.deletedAt || await versionOfDoc(doc) !== c.app)) throw new Error(`${c.name} changed in DevFlow just now. Look at it again.`)
  return { disk: file?.data != null ? base64ToBytes(file.data) : null, app: doc ? await bytesOfDoc(doc) ?? null : null, mime: file?.mime }
}

/** What goes in a file for a doc: a text keeps the line ends the file has. */
const forFile = (bytes: Uint8Array, disk: Uint8Array | null) => {
  const text = disk && asText(bytes), old = disk && asText(disk)
  return text !== null && old !== null ? likeFile(text, disk) : bytes
}
const beside = (path: string) => path.replace(/(\.[^./]+)?$/, end => ` (from DevFlow)${end}`)

/** `was`: DevFlow's version before. `loose`: a file by itself that listens to nothing. */
interface Step {
  path: string; item?: Record<string, unknown>; write?: { bytes: Uint8Array; expect: string | null }
  was: string | null; disk: string | null; app: string | null; gone?: boolean; loose?: boolean
}

async function stepsFor(link: string, folder: boolean, d: Decision): Promise<Step[]> {
  const { change: c, take } = d, { disk, app, mime } = await contentsOf(link, c)
  const path = c.path || c.name, step = { path: c.path, was: c.app, disk: c.disk, app: c.app }
  const item = (bytes: Uint8Array) => ({ path, docId: c.doc?.id ?? null, data: bytesToBase64(bytes), ...(mime ? { mime } : {}) })
  if (take === 'text') return [{ ...step, item: item(new TextEncoder().encode(d.text)), write: { bytes: likeFile(d.text, disk), expect: c.disk } }]
  if (take === 'app') return [{ ...step, write: { bytes: forFile(app!, disk), expect: c.disk } }]
  if (!disk) return [{ ...step, item: { path, docId: c.doc!.id, remove: true }, gone: true }]
  const mine: Step = { ...step, item: item(disk) }
  if (take === 'disk' || !app) return [mine]
  // DevFlow's goes on as a file of its own; in a folder that listens it is one on the computer too.
  const other = beside(path)
  return [mine, {
    path: other, was: null, disk: null, app: null, loose: !folder, item: { path: other, docId: null, data: bytesToBase64(app), mime: c.doc?.file?.mime },
    ...(folder ? { write: { bytes: app, expect: null } } : {}),
  }]
}

export async function apply({ link, record }: Checked, decisions: Decision[], run: Run = byItself): Promise<void> {
  const folder = isFolder(record), steps = (await inTurns(decisions, d => stepsFor(link.link, folder, d))).flat()
  const taken = steps.filter(s => s.item)
  if (taken.length) {
    const { docs } = await run('source.apply', {
      projectId: record.projectId, folder: folder ? record.id : null, folderId: folder ? null : record.folderId, items: taken.map(s => s.item),
    })
    const loose: string[] = []
    let n = 0
    for (const s of taken) {
      if (s.gone) continue
      const doc = docs[n++]
      s.app = await versionOfDoc(doc) ?? null
      if (s.loose) loose.push(doc.id)
    }
    if (loose.length) await run('source.mark', { items: loose.map(docId => ({ docId, source: null })) }, true)
  }
  // Each by itself from here on: one that can't be written is asked about again, and the others are done.
  const settled: Settle[] = [], failed: string[] = [], pairs: { docId: string; source: Doc['source'] }[] = []
  for (const s of steps) {
    if (s.loose) continue
    try {
      if (s.write) s.disk = (await sources.write(link.link, s.path, bytesToBase64(s.write.bytes), s.write.expect)).sha
      settled.push({ path: s.path, base: s.gone ? null : { disk: s.disk, app: s.app }, was: s.was })
    } catch (e) { failed.push((e as Error).message) }
  }
  for (const { change: c, take } of decisions) if (take === 'app' && folder && c.doc && c.doc.source?.path !== c.path) pairs.push({ docId: c.doc.id, source: { folder: record.id, path: c.path } })
  if (settled.length) await sources.settle(link.link, settled)
  if (pairs.length) await run('source.mark', { items: pairs }, true)
  if (failed.length) throw new Error(failed.length === 1 ? failed[0] : `${failed.length} files couldn’t be written. ${failed[0]}`)
}

/** A renamed file keeps its doc, with all that belongs to it. Nothing in either changes. */
export async function follow({ link, record, moves }: Checked, run: Run = byItself) {
  await run('source.move', { folder: record.id, items: moves.map(({ docId, from, to }) => ({ docId, from, to })) })
  await sources.settle(link.link, moves.flatMap(({ from, to, file }) => [{ path: to, base: file.base, was: file.was }, { path: from, base: null }]))
}

/** Leaves both sides as they are, and doesn't ask about these versions again. */
export const decline = ({ link }: Checked, changes: SourceChange[]) =>
  sources.settle(link.link, changes.map(c => ({ path: c.path, declined: { disk: c.disk, app: c.app } })))
