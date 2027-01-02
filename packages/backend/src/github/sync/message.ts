import { ENTITY_META, ENTITY_TYPES, type EntityType } from '@devflow/core/model/schemas'
import type { FileWrite } from '@devflow/core/github/types'
import { SOUND_META } from '@devflow/core/notify/sounds'
import { deserializeRecord, parsePath } from '@devflow/core/sync/files'

/**
 * What a backup's commit says: a first line that names what changed (“Changed “Launch plan” and 2 more”), a line with
 * the kinds and projects (“2 docs, 1 task · Relay”), then every change. Settings → Backup shows the first two.
 */
type What = 'Added' | 'Changed' | 'Restored' | 'Trashed' | 'Deleted'
interface Change { kind: string; title: string; what: What; project: string | null }

const LISTED = 100
const ORDER: What[] = ['Added', 'Changed', 'Restored', 'Trashed', 'Deleted']
/** What a person would look for first. */
const WEIGHT: EntityType[] = ['doc', 'note', 'task', 'project', 'milestone', 'phase', 'snippet', 'request', 'collection',
  'routine', 'habit', 'template', 'folder', 'place', 'deploy', 'status', 'journal', 'day', 'moneyEntry', 'moneyDebt', 'moneyGoal', 'moneyPlan', 'moneyTemplate', 'moneyAccount', 'moneyCategory']

const short = (s: string, most = 48) => { const chars = [...s]; return chars.length > most ? `${chars.slice(0, most - 1).join('').trimEnd()}…` : s }
/** GitHub acts on what commits say: “Fixes me/app#3” closes that issue, “@name” mentions someone. An invisible space stops that. */
const inert = (s: string) => s.replace(/\s+/g, ' ').trim().replace(/[#@](?=\w)|github\.com(?=\/)|\bGH-(?=\d)/gi, x => `${x}\u200b`)
const read = (text: string, ext: string) => { try { return deserializeRecord(text, ext) } catch { return null } }
const many = (n: number, kind: string) => `${n} ${n === 1 ? kind : kind === 'status' ? 'statuses' : `${kind}s`}`
const count = (kinds: string[]) => [...new Set(kinds)].map(k => many(kinds.filter(x => x === k).length, k)).join(', ')

/** `before`: the files as they were in the last backup. `projects`: names by id. */
export function commitMessage(writes: FileWrite[], before: Map<string, { content: string }>, projects: Map<string, string>, first: boolean): string {
  const was = new Map<string, { content: string; ext: string }>()
  for (const [path, { content }] of before) {
    const p = parsePath(path)
    if (p?.canonical && content) was.set(`${p.type}:${p.stem}`, { content, ext: p.ext })
  }
  const written = new Set(writes.filter(w => w.content !== null).map(w => { const p = parsePath(w.path); return p ? `${p.type}:${p.stem}` : w.path }))

  const changes: (Change & { weight: number })[] = []
  for (const w of writes) {
    const p = parsePath(w.path)
    if (!p) {
      if (!SOUND_META.test(w.path)) continue
      const name = (text?: string | null) => (text ? read(text, 'json')?.name : null)
      changes.push({ kind: 'sound', title: inert(String(name(w.content) || 'A sound')), what: w.content === null ? 'Deleted' : 'Changed', project: null, weight: WEIGHT.length })
      continue
    }
    const key = `${p.type}:${p.stem}`
    // A file that was renamed, or moved to another extension, is the same record: its new file says it all.
    if (!p.canonical || (w.content === null && written.has(key))) continue
    const old = was.get(key), prev = old ? read(old.content, old.ext) : null
    const now = w.content === null ? null : read(w.content, p.ext)
    const { titleField, label } = ENTITY_META[p.type], r = now ?? prev ?? {}
    changes.push({
      kind: label.toLowerCase(),
      title: inert(String(r[titleField] || `${titleField ? 'Untitled' : 'A'} ${label.toLowerCase()}`)),
      what: !now ? 'Deleted' : now.deletedAt ? (prev?.deletedAt ? 'Changed' : 'Trashed') : prev?.deletedAt ? 'Restored' : old ? 'Changed' : 'Added',
      project: p.type === 'project' ? null : inert(projects.get(String(r.projectId)) ?? '') || null,
      weight: WEIGHT.indexOf(p.type),
    })
  }
  if (!changes.length) {
    // A file's contents on their own, or what DevFlow keeps about itself.
    return writes.some(w => w.path.startsWith('files/')) ? 'Changed an attached file' : writes.some(w => !w.path.startsWith('activity/')) ? 'Changed settings' : 'Added to the activity log'
  }
  changes.sort((a, b) => a.weight - b.weight || ORDER.indexOf(a.what) - ORDER.indexOf(b.what))

  // Two names at most, then how many more.
  const named = changes.slice(0, 2), rest = changes.length - named.length
  const names = named.map((c, i) => `${i && c.what === named[0].what ? '' : `${i ? c.what.toLowerCase() : c.what} `}“${short(c.title)}”`)
  const subject = first ? 'First backup' : rest ? `${names.join(', ')} and ${rest} more` : names.join(' and ')

  const kinds = count(changes.map(c => c.kind))
  const where = [...new Set(changes.flatMap(c => c.project ?? []))]
  const about = [changes.length === 1 ? changes[0].kind.replace(/^./, x => x.toUpperCase()) : kinds, where.length > 2 ? `${where.length} projects` : where.map(p => short(p)).join(', ')].filter(Boolean).join(' · ')
  const lines = changes.slice(0, LISTED).map(c => `- ${c.what} ${c.kind}: ${c.title}${c.project ? ` (${c.project})` : ''}`)
  if (changes.length > LISTED) lines.push(`- and ${changes.length - LISTED} more`)
  return [subject, about, lines.join('\n')].join('\n\n')
}
