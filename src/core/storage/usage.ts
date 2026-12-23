import { db } from '../../database/db'
import { ENTITY_TYPES, type Doc } from '../model/schemas'
import { github } from '../github/client'
import { driveQuota } from '../google/api'
import { getGoogle } from '../google/auth'

/* How much space DevFlow takes and what is left: on this computer, in the backup repo and in Google. Sizes in bytes. */

/** What GitHub advises a repo to stay under, its history included. It has no fixed quota. */
export const GITHUB_ADVISED = 10 * 1024 ** 3

export interface Part { label: string; size: number; /** "3 files" */ count?: { n: number; of: string }; /** The DevFlow page where it is managed. */ page?: string }
export type Place = 'github' | 'drive' | 'photos'

/* ── Attached files ── */

export interface FilesUsage { count: number; size: number; places: Record<Place, { count: number; size: number }>; largest: { doc: Doc; place: Place; size: number }[] }
/** Files DevFlow keeps. One only linked from the person's Drive isn't DevFlow's. */
export function filesUsage(docs: Doc[], most = 5): FilesUsage {
  const files = docs.filter(d => d.file && !d.file.linked).map(doc => ({ doc, place: (doc.file!.store ?? 'github') as Place, size: doc.file!.size }))
  const places: FilesUsage['places'] = { github: { count: 0, size: 0 }, drive: { count: 0, size: 0 }, photos: { count: 0, size: 0 } }
  for (const f of files) { places[f.place].count++; places[f.place].size += f.size }
  return {
    count: files.length, size: files.reduce((n, f) => n + f.size, 0), places,
    largest: files.filter(f => f.size > 0).sort((a, b) => b.size - a.size).slice(0, most),
  }
}

/* ── This computer ── */

export interface LocalUsage { used: number; left: number | null; parts: Part[] }
export async function localUsage(): Promise<LocalUsage> {
  // Row by row: every attached file at once may not fit in memory.
  const sum = async (table: { each: (fn: (row: any) => void) => PromiseLike<void> }, of: (row: any) => number = row => JSON.stringify(row).length) => {
    let n = 0
    await table.each(row => { n += of(row) })
    return n
  }
  const files = await sum(db.files, r => r.data.length)
  const sounds = await sum(db.kv.where('key').startsWith('notify:sounddata:'), r => String(r.value).length)
  let records = await sum(db.activity)
  for (const t of ENTITY_TYPES) records += await sum(db.entityTable(t))
  const undo = await sum(db.runs)
  const base = await sum(db.syncBase)
  const { usage = 0, quota } = await navigator.storage.estimate()
  return {
    used: usage, left: quota === undefined ? null : Math.max(0, quota - usage),
    parts: [{ label: 'Attached files', size: files }, { label: 'Notification sounds', size: sounds, page: 'settings/notifications' }, { label: 'Projects, tasks, notes and docs', size: records }, { label: 'Undo history', size: undo, page: 'activity' }, { label: 'What was last backed up', size: base }],
  }
}

/* ── The backup repo ── */

export interface RepoUsage { repo: string; used: number; files: number; parts: Part[] }
/** What takes the repo's space: the latest version by what its files are, and the rest of `total`, which is the history. */
export function repoParts(tree: { path: string; size: number }[], total = 0): Part[] {
  const kinds = [
    { label: 'Attached files', of: 'file', match: /^files\// },
    { label: 'Notification sounds', of: 'sound', match: /^sounds\//, page: 'settings/notifications' },
    { label: 'Notes, docs and snippets', of: 'file', match: /^(notes|docs|snippets|requests|collections|journals)\// },
    { label: 'Projects, tasks and the rest', of: 'file', match: /./ },
  ].map(k => ({ ...k, size: 0, n: 0 }))
  for (const { path, size } of tree) {
    const k = kinds.find(x => x.match.test(path))!
    k.size += size
    // A sound is two files: what describes it, and itself.
    if (k.of !== 'sound' || !path.endsWith('.json')) k.n++
  }
  const now = tree.reduce((n, f) => n + f.size, 0)
  return [...kinds.map(({ label, size, n, of, page }): Part => ({ label, size, count: { n, of }, page })), { label: 'Earlier versions, about', size: Math.max(0, total - now) }]
}
export async function repoUsage(): Promise<RepoUsage | null> {
  const config = await db.backup.get('backup')
  if (!config) return null
  const gh = await github()
  const [info, head] = await Promise.all([gh.getRepo(config), gh.getHead(config, config.branch)])
  if (!info) throw new Error(`The backup repo ${config.owner}/${config.repo} is gone, or your account can’t see it.`)
  const tree = head ? await gh.getTree(config, head.treeSha) : []
  return { repo: `${config.owner}/${config.repo}`, used: info.size, files: tree.length, parts: repoParts(tree, info.size) }
}

/* ── Google ── */

export interface GoogleUsage { used: number; limit: number | null; parts: Part[] }
/** null when neither Drive nor Docs is connected: only they may ask. */
export async function googleUsage(): Promise<GoogleUsage | null> {
  const on = (await getGoogle())?.services ?? []
  const service = on.includes('drive') ? 'drive' : on.includes('docs') ? 'docs' : null
  if (!service) return null
  const q = await driveQuota(service)
  return {
    used: q.used, limit: q.limit,
    parts: [{ label: 'Google Drive', size: Math.max(0, q.drive - q.trash) }, { label: 'Drive’s trash', size: q.trash }, { label: 'Gmail and Google Photos', size: Math.max(0, q.used - q.drive) }],
  }
}
