import { db, type SyncBase } from '@devflow/core/database/db'
import { newId } from '@devflow/core/model/ids'
import { ENTITY_TYPES, type Activity } from '@devflow/core/model/schemas'
import { base64Sha, deserializeRecord, filePath, gitBlobSha, parsePath, pathFor, serializeRecord, withExtra } from '@devflow/core/sync/files'
import { generatedFiles } from './generated'
import { IDS_PATH, idsFile } from '@devflow/core/google/ids'
import { SETTINGS } from '../../shared/settings'
import { SOUND_FILE, SOUND_META, soundFiles } from '@devflow/core/notify/sounds'

export type Kind = 'record' | 'file' | 'activity' | 'ids' | 'prefs' | 'sound' | 'soundfile' | 'generated'
interface LocalFile { kind: Kind; content: string; binary?: boolean }

const ACTIVITY = /^activity\/(\d{4}-\d{2})\.jsonl$/
export const kindOf = (path: string): Kind | null => {
  if (ACTIVITY.test(path)) return 'activity'
  if (path === IDS_PATH) return 'ids'
  if (path in SETTINGS) return 'prefs'
  if (SOUND_META.test(path)) return 'sound'
  if (SOUND_FILE.test(path)) return 'soundfile'
  if (['devflow.json', 'AGENTS.md', 'README.md'].includes(path) || path.startsWith('schema/')) return 'generated'
  if (/^files\/[0-9A-Z]{26}\.\w+$/.test(path)) return 'file'
  return parsePath(path) ? 'record' : null // anything else isn't ours and is never touched
}
const shaOf = (f: { content: string; binary?: boolean }) => (f.binary ? base64Sha(f.content) : gitBlobSha(f.content))
/** Fields of a file that this version of DevFlow doesn't know, by its path. */
export type Extras = Map<string, Record<string, unknown>>
export const extrasOf = (bases: Map<string, SyncBase>): Extras => new Map([...bases].flatMap(([path, b]) => (b.extra ? [[path, b.extra] as const] : [])))
/** A file as it goes to the repo. */
export const toSend = (path: string, content: string, extras: Extras) =>
  (extras.has(path) ? withExtra(content, parsePath(path)!.ext, extras.get(path)!) : content)
/** What is kept of a file both sides have. */
export const baseOf = (path: string, sha: string, file: LocalFile, extras: Extras): SyncBase => {
  const extra = extras.get(path), merged = file.kind === 'record' || file.kind === 'ids' || file.kind === 'prefs'
  return { path, sha, content: merged ? file.content : '', ...(extra ? { extra } : {}) }
}
/** The git id of a file here. What is still as it was last agreed on has the id it had then. */
export const shaFrom = (bases: Map<string, SyncBase>, extras = extrasOf(bases)) => async (path: string, f: LocalFile) => {
  const base = bases.get(path)
  return base && !base.ignored && base.content && base.content === f.content ? base.sha : shaOf({ ...f, content: toSend(path, f.content, extras) })
}

export async function localFiles(): Promise<Map<string, LocalFile>> {
  const files = new Map<string, LocalFile>()
  for (const type of ENTITY_TYPES) {
    for (const row of await db.entityTable(type).toArray()) files.set(pathFor(type, row), { kind: 'record', content: serializeRecord(type, row) })
  }
  const contents = new Map((await db.files.toArray()).map(f => [f.id, f.data]))
  for (const doc of await db.docs.toArray()) {
    // A file kept in Google Drive or Photos is only described in the backup; its contents stay there.
    if (doc.format === 'file' && (doc.file?.store ?? 'github') === 'github' && contents.has(doc.id)) files.set(filePath(doc), { kind: 'file', content: contents.get(doc.id)!, binary: true })
  }
  const months = new Map<string, Activity[]>()
  for (const entry of await db.activity.toArray()) {
    const month = entry.at.slice(0, 7)
    const entries = months.get(month)
    if (entries) entries.push(entry); else months.set(month, [entry]) // not a copy each time: a month can have thousands
  }
  for (const [month, entries] of months) {
    entries.sort((a, b) => (a.at + a.id).localeCompare(b.at + b.id))
    files.set(`activity/${month}.jsonl`, { kind: 'activity', content: `${entries.map(e => JSON.stringify(e)).join('\n')}\n` })
  }
  const ids = await idsFile()
  if (ids) files.set(IDS_PATH, { kind: 'ids', content: ids })
  for (const [path, settings] of Object.entries(SETTINGS)) {
    const content = await settings.file()
    if (content) files.set(path, { kind: 'prefs', content })
  }
  for (const f of await soundFiles()) files.set(f.path, { kind: f.binary ? 'soundfile' : 'sound', content: f.content, binary: f.binary })
  for (const [path, content] of Object.entries(await generatedFiles())) files.set(path, { kind: 'generated', content })
  return files
}

/** Ids for files added under a name of their own, remembered so a retry doesn't make a second record. */
export async function idsForNewFiles(incoming: { path: string; kind: Kind; sha?: string }[]) {
  const ids = new Map<string, string>()
  for (const p of incoming) {
    if (p.kind !== 'record' || !p.sha || parsePath(p.path)!.canonical) continue
    const key = `import:${p.path}:${p.sha}`
    let id = (await db.kv.get(key))?.value as string | undefined
    if (!id) await db.kv.put({ key, value: (id = newId()) })
    ids.set(p.path, id)
  }
  return ids
}

export async function inBatches<T>(items: T[], size: number, fn: (item: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(fn))
}
export const tryParse = (text: string, ext: string) => { try { return deserializeRecord(text, ext) } catch { return null } }
