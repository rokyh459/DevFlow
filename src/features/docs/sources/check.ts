import { folderTree } from '../../../core/actions/entities'
import { nameOf } from '../../../core/actions/sources'
import { execute } from '../../../core/actions/registry'
import { db } from '../../../database/db'
import { base64ToBytes } from '../../../core/github/client'
import { decide, sources, type Settle, type Side, type SourceFile, type SourceLink } from '../../../core/local/sources'
import { isLive } from '../../../core/model/plan'
import type { Doc, Folder } from '../../../core/model/schemas'
import { asText, bytesOfDoc, versionOfDoc } from './content'

/* Looks at a file or folder a doc listens to, and says what there is to decide. Changes nothing the person would notice. */

/** One file with something to decide. */
export interface SourceChange {
  /** In the folder that listens; '' for a doc's own file. */
  path: string
  name: string
  side: Side
  doc: Doc | null
  /** The version on each side that was looked at; null: it isn't there. */
  disk: string | null
  app: string | null
}
export interface Checked { link: SourceLink; record: Doc | Folder; changes: SourceChange[]; /** Over the limit, so they are left out. */ big: string[] }

export const isFolder = (r: Doc | Folder): r is Folder => 'parentId' in r

/** A name a file can have everywhere. */
const safe = (name: string) => name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/^\.+|[. ]+$/g, '').trim() || 'Untitled'
const END = { md: '.md', page: '.html', file: '' } as const

/** Which file each doc is: as noted on it, or for one made in DevFlow, by its folders and title. */
async function docsAt(record: Doc | Folder, links: ReadonlySet<string>): Promise<Map<string, Doc>> {
  if (!isFolder(record)) return new Map([['', record]])
  const ids = await folderTree(record.id), folders = new Map((await db.folders.bulkGet(ids)).flatMap(f => (f && isLive(f) ? [[f.id, f] as const] : [])))
  const pathOf = (id: string): string => { const f = folders.get(id); return !f || id === record.id ? '' : `${pathOf(f.parentId!)}${safe(f.name)}/` }
  // One that listens by itself is asked about by itself, and what a text shows inside it is part of the text.
  const docs = (await db.docs.where('folderId').anyOf([...folders.keys()]).toArray()).filter(d => isLive(d) && !links.has(d.id) && !d.file?.linked && (!d.file?.embed || d.file.listed))
  const out = new Map<string, Doc>(), made: Doc[] = []
  for (const d of docs) if (d.source?.folder === record.id && !out.has(d.source.path)) out.set(d.source.path, d); else made.push(d)
  for (const d of made.sort((a, b) => a.id.localeCompare(b.id))) {
    const name = safe(d.format === 'file' ? d.file?.name ?? d.title : d.title), end = END[d.format], before = pathOf(d.folderId!)
    const at = (n: number) => `${before}${n ? name.replace(/(\.[^.]+)?$/, e => ` ${n + 1}${e}`) : name}${end}`
    let n = 0
    while (out.has(at(n))) n++
    out.set(at(n), d)
  }
  return out
}

/** Two versions that only differ in how lines end are the same text. Looked at once for each two. */
const alike = new Map<string, boolean>()
async function sameText(link: string, file: SourceFile, doc: Doc, app: string) {
  const key = `${file.sha}:${app}`, had = alike.get(key)
  if (had !== undefined) return had
  const [{ data, sha }, bytes] = await Promise.all([sources.read(link, file.path, 'disk'), bytesOfDoc(doc)])
  if (sha !== file.sha || data === null || !bytes) return false
  const text = asText(base64ToBytes(data)), same = text !== null && text === asText(bytes)
  if (alike.size > 500) alike.clear()
  alike.set(key, same)
  return same
}

/** Null when what listens isn't in this workspace, or is in Trash. */
export async function recordOf(link: string): Promise<Doc | Folder | null> {
  const r = await db.folders.get(link) ?? await db.docs.get(link)
  return r && isLive(r) ? r : null
}

export async function check(link: SourceLink, links: SourceLink[]): Promise<Checked | null> {
  const record = await recordOf(link.link)
  if (!record) return null
  const state = await sources.state(link.link)
  const docs = await docsAt(record, new Set(links.filter(l => l.kind === 'file').map(l => l.link)))
  const files = new Map(state.files.map(f => [f.path, f])), off = new Set(state.off)
  for (const path of docs.keys()) if (!files.has(path) && !off.has(path)) files.set(path, { path, sha: null, base: null, declined: null })
  const changes: SourceChange[] = [], big: string[] = [], agreed: Settle[] = [], pairs: { docId: string; source: Doc['source'] }[] = []
  for (const file of files.values()) {
    const doc = docs.get(file.path) ?? null, app = doc ? await versionOfDoc(doc) : null
    if (file.big) { big.push(file.path); continue }
    if (app === undefined) continue // not here to compare with
    let side = decide(file, app)
    if (side === 'both' && await sameText(link.link, file, doc!, app!)) side = 'agreed'
    if (side === 'agreed') agreed.push({ path: file.path, base: file.sha || app ? { disk: file.sha, app } : null })
    else if (side) changes.push({ path: file.path, name: file.path || nameOf(state.path.replace(/\\/g, '/')), side, doc, disk: file.sha, app })
    // Which file it is stays noted, or another title would make another file of it.
    const noted = doc?.source?.folder === record.id && doc.source.path === file.path
    if (side === 'agreed' && doc && isFolder(record) && !noted) pairs.push({ docId: doc.id, source: { folder: record.id, path: file.path } })
  }
  if (agreed.length) await sources.settle(link.link, agreed)
  if (pairs.length) await execute('source.mark', { items: pairs })
  return { link: { link: link.link, path: state.path, kind: state.kind, off: state.off, every: state.every }, record, changes: changes.sort((a, b) => a.path.localeCompare(b.path)), big }
}

/** What the changes are called together, until one of them is another: so each is told once. */
export const signOf = (c: Checked) => c.changes.map(x => `${x.path}:${x.disk}:${x.app}`).join('|')
