import { type Extras, type Kind, idsForNewFiles, tryParse } from './localFiles'
import { asWritten, unknownFields, whole } from './versions'
import { type SyncBase, db } from '@devflow/core/database/db'
import { type EntityType, activitySchema, ENTITY_META, ENTITY_SCHEMAS, type EntityRecord, type Doc } from '@devflow/core/model/schemas'
import { takeIds } from '@devflow/core/google/ids'
import { SETTINGS } from '../../shared/settings'
import { SOUND_META, takeSoundMeta, dropSound, takeSoundData, SOUND_FILE } from '@devflow/core/notify/sounds'
import { parsePath, pathFor, serializeRecord, deserializeRecord } from '@devflow/core/sync/files'
import { newId, nowIso } from '@devflow/core/model/ids'
import { docProblems } from '@devflow/core/docs/validate'
import { mergeRecord } from '@devflow/core/sync/merge'
import { noteConflicts } from '../../shared/conflicts'
import { keepBoth } from '../../shared/keepBoth'
import { settleKeys } from '../../shared/keys'
import { settlePlaces } from '../../shared/places'

/** A file that changed in the repo, already downloaded. Without `sha` it is gone there. */
export interface Incoming { path: string; kind: Kind; sha?: string; text: string }
/** What a backup knows so far. Taking files in adds to the last four. */
interface Known {
  bases: Map<string, SyncBase>
  localSha: Map<string, string>
  /** What was here when the backup began. */
  local: ReadonlyMap<string, { content: string }>
  importIds: Awaited<ReturnType<typeof idsForNewFiles>>
  /** Files left as they are in the repo, and no longer read. */
  ignored: Map<string, SyncBase>
  extras: Extras
  /** Taken in as they are, though this version writes them another way: with a field it doesn't know, say. */
  asThere: Map<string, { sha: string; content: string }>
  /** Files made by hand, that get the name DevFlow gives them. */
  renamed: Set<string>
  /** Tables that changed here. */
  touched: Set<string>
  result: { pulled: number; conflicts: number; rejected: number }
}

/** Puts what changed in the repo in the database, merged with what changed here. Runs inside the caller's transaction. */
export async function takeIn(incoming: Incoming[], { bases, localSha, local, importIds, ignored, extras, asThere, renamed, touched, result }: Known) {
  const pulled: { type: EntityType; id: string }[] = []
  for (const { path, kind, sha, text } of incoming) {
    let base = bases.get(path)
    if (kind === 'file') {
      if (!sha) continue // a deleted file goes with its doc
      const id = path.slice(6, 32), here = (await db.files.get(id))?.data
      // Compared with what was here too, not only by its id: it may have changed while files were downloading.
      const changedHere = here !== undefined && here !== text && (localSha.get(path) !== base?.sha || here !== local.get(path)?.content)
      if (changedHere && await keepBoth(id, here)) touched.add('docs')
      await db.files.put({ id, data: text })
      result.pulled++
      touched.add('files')
      continue
    }
    if (kind === 'activity') {
      // Entries never change, so both sides are simply combined.
      await db.activity.bulkPut(text.split('\n').flatMap(line => {
        try { const p = activitySchema.safeParse(JSON.parse(line)); return p.success ? [p.data] : [] } catch { return [] }
      }))
      touched.add('activity')
      continue
    }

    if (kind === 'ids') {
      if (sha) { await takeIds(text, base?.content); result.pulled++ }
      continue // deleted there: written again from what is known here
    }
    if (kind === 'prefs') {
      if (sha) { await SETTINGS[path].take(text, base?.content); result.pulled++ }
      continue
    }
    // A sound of one's own: its description and its file. Gone from the backup, it goes here too unless it changed here.
    if (kind === 'sound') {
      const id = SOUND_META.exec(path)![1]
      if (sha) { if (await takeSoundMeta(text)) { result.pulled++; touched.add('sounds') } }
      else if (base && localSha.get(path) === base.sha) { await dropSound(id); result.pulled++; touched.add('sounds') }
      continue
    }
    if (kind === 'soundfile') {
      if (sha) { await takeSoundData(SOUND_FILE.exec(path)![1], text); result.pulled++; touched.add('sounds') }
      continue
    }

    const parsed = parsePath(path)!
    const { type } = parsed
    const table = db.entityTable(type)
    const here = parsed.canonical ? await table.get(parsed.stem) : undefined
    // A doc moved to or from Google Drive on another computer comes under another extension: compare with the one it had.
    let baseExt = parsed.ext
    if (sha && !base && here && pathFor(type, here) !== path) {
      base = bases.get(pathFor(type, here))
      baseExt = parsePath(pathFor(type, here))!.ext
    }
    // Compared now, not when the backup began: an edit made while files were downloading counts.
    const unchangedHere = !!here && !!base && serializeRecord(type, here) === base.content
    if (!sha) {
      ignored.delete(path)
      if (unchangedHere) {
        await table.delete(parsed.stem)
        if (type === 'doc') await db.files.delete(parsed.stem)
        result.pulled++
        touched.add(ENTITY_META[type].table)
      }
      continue // otherwise the edit here wins and the file is written again
    }

    const reject = async (reason: string) => {
      result.rejected++
      await db.rejected.put({ id: newId(), path, reason, content: text, at: nowIso() })
      // Without a valid version here there is nothing to put back: leave the file and stop reading it.
      if (!localSha.has(path)) ignored.set(path, { path, sha, content: '', ignored: true })
    }
    let raw: Record<string, unknown>
    try { raw = deserializeRecord(text, parsed.ext) } catch (e) { await reject(`It can’t be read: ${(e as Error).message}`); continue }
    // Docs in the retired "Designed" format are left out, and go from the backup with the next push.
    if (type === 'doc' && raw.format === 'html') { if (!localSha.has(path)) ignored.set(path, { path, sha, content: '', ignored: true }); continue }

    const id = parsed.canonical ? parsed.stem : importIds.get(path)!
    const current = await table.get(id)
    const baseRecord = base?.content ? tryParse(base.content, baseExt) : null
    const now = nowIso()
    // Edited by hand: the bookkeeping fields are missing or were left as they were.
    const byHand = !raw.updatedAt || (!!baseRecord && raw.updatedAt === baseRecord.updatedAt)
    const candidate = ENTITY_SCHEMAS[type].safeParse({
      createdAt: current?.createdAt ?? now, createdBy: current?.createdBy ?? null, deletedAt: null,
      ...(type === 'doc' ? { format: parsed.ext === 'json' ? 'file' : parsed.ext === 'html' ? 'page' : parsed.ext } : {}),
      ...whole(type, raw, byHand ? null : baseRecord), id, ...(byHand ? { updatedAt: now, updatedBy: null, via: 'repo' } : {}),
    })
    if (!candidate.success) { await reject(candidate.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('\n')); continue }
    const next = candidate.data as EntityRecord
    if (type === 'doc' && byHand) {
      const problems = docProblems(next as Doc)
      if (problems.length) { await reject(problems.join('\n')); continue }
    }
    ignored.delete(path)
    if (!parsed.canonical) renamed.add(path)

    const extra = byHand ? null : unknownFields(type, raw)
    if (extra) extras.set(path, extra); else extras.delete(path)
    if (!current || unchangedHere) {
      await table.put(next)
      if (!byHand && parsed.canonical && !asWritten(raw, next)) asThere.set(path, { sha, content: serializeRecord(type, next) })
    } else {
      const { merged, conflicts } = mergeRecord(baseRecord, { ...current }, { ...next })
      await table.put(merged as EntityRecord)
      await noteConflicts(type, id, path, conflicts)
      result.conflicts += conflicts.length
    }
    result.pulled++
    touched.add(ENTITY_META[type].table)
    pulled.push({ type, id })
  }
  if (touched.size) {
    // What both had and is gone now. Something new may have been put in it meanwhile.
    const gone = new Map<string, EntityRecord>()
    for (const b of bases.values()) {
      const p = b.ignored || !b.content ? null : parsePath(b.path)
      if (!p?.canonical || await db.entityTable(p.type).get(p.stem)) continue
      const was = ENTITY_SCHEMAS[p.type].safeParse(tryParse(b.content, p.ext))
      if (was.success) gone.set(`${p.type}/${p.stem}`, was.data as EntityRecord)
    }
    await settlePlaces(gone)
    await settleKeys()
  }
  const byHandCount = [...renamed].length
  if (byHandCount) {
    await db.activity.put({
      id: newId(), at: nowIso(), actor: null, via: 'repo', action: 'backup.import', projectId: null, targets: pulled.slice(0, 50),
      summary: `Took in ${byHandCount} file${byHandCount === 1 ? '' : 's'} added to the backup repo`,
    })
  }
}
