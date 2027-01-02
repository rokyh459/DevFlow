import { folderTree } from '@devflow/core/actions/entities/checks'
import { MAX_FILE_BYTES } from '@devflow/core/actions/entities/files'
import { nameOf } from '@devflow/core/actions/entities/sources'
import { execute } from '@devflow/core/actions/registry'
import { db } from '@devflow/core/database/db'
import { base64ToBytes } from '@devflow/core/github/bytes'
import { decide, sources, type Settle, type Side, type SourceFile, type SourceLink } from '@devflow/core/local/sources'
import { isLive } from '@devflow/core/model/plan'
import type { Doc, Folder } from '@devflow/core/model/schemas'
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
  /** The file was made or edited, and nothing else happened: this can be applied without asking. Not one that was undone or is in Trash. */
  plain: boolean
}
/** A file that only got another name or folder: the same contents are gone in one place and new in another. */
export interface Move { docId: string; from: string; to: string; file: SourceFile }
export interface Checked { link: SourceLink; record: Doc | Folder; changes: SourceChange[]; moves: Move[]; /** Over the limit, so they are left out. */ big: string[] }

export const isFolder = (r: Doc | Folder): r is Folder => 'parentId' in r
/** One kept in Google, or shown inside a text, has no file of its own to go with. */
export const mayListen = (r: Doc | Folder) => isFolder(r) || (!r.file?.linked && (r.file?.store ?? 'github') === 'github' && (!r.file?.embed || !!r.file.listed))
/** What a change is called in a list: a doc's own file has no path. */
export const nameIn = (c: SourceChange) => c.path || c.name
/** Changed in DevFlow while the file is the one last agreed on, or isn't there: writing it loses nothing. Not one that is too big to be a file here. */
export const canWrite = (c: SourceChange) => c.side === 'out' && !!c.doc && !tooBig(c)
export const tooBig = (c: SourceChange) => c.side === 'out' && (c.doc?.file?.size ?? 0) > MAX_FILE_BYTES

/** A name a file can have everywhere. */
const safe = (name: string) => name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/^\.+|[. ]+$/g, '').trim() || 'Untitled'
const END = { md: '.md', page: '.html', file: '' } as const

/** A doc without its text, and which version it is. Undefined: not here to compare with. */
interface Known { doc: Doc; app: string | undefined }
const AT_ONCE = 50
/** The texts of a whole folder are never in memory together: a few are read, their versions noted, and let go. */
async function known(ids: string[], wanted: (d: Doc) => boolean): Promise<Known[]> {
  const out: Known[] = []
  for (let i = 0; i < ids.length; i += AT_ONCE) {
    for (const d of await db.docs.bulkGet(ids.slice(i, i + AT_ONCE))) if (d && wanted(d)) out.push({ doc: { ...d, body: '' }, app: await versionOfDoc(d) })
  }
  return out
}

/** Which file each doc is: as noted on it, or for one made in DevFlow, by its folders and title. */
async function docsAt(record: Doc | Folder, links: ReadonlySet<string>): Promise<Map<string, Known>> {
  if (!isFolder(record)) return new Map([['', { doc: record, app: await versionOfDoc(record) }]])
  const tree = await folderTree(record.id), folders = new Map((await db.folders.bulkGet(tree)).flatMap(f => (f && isLive(f) ? [[f.id, f] as const] : [])))
  const pathOf = (id: string): string => { const f = folders.get(id); return !f || id === record.id ? '' : `${pathOf(f.parentId!)}${safe(f.name)}/` }
  // One that listens by itself is asked about by itself, and what a text shows inside it is part of the text.
  const ids = await db.docs.where('folderId').anyOf([...folders.keys()]).primaryKeys()
  const docs = await known(ids, d => isLive(d) && !links.has(d.id) && !d.file?.linked && (!d.file?.embed || !!d.file.listed))
  const out = new Map<string, Known>(), made: Known[] = []
  for (const k of docs) { const at = k.doc.source; if (at?.folder === record.id && !out.has(at.path)) out.set(at.path, k); else made.push(k) }
  for (const k of made.sort((a, b) => a.doc.id.localeCompare(b.doc.id))) {
    const d = k.doc
    const name = safe(d.format === 'file' ? d.file?.name ?? d.title : d.title), end = END[d.format], before = pathOf(d.folderId!)
    const at = (n: number) => `${before}${n ? name.replace(/(\.[^.]+)?$/, e => ` ${n + 1}${e}`) : name}${end}`
    let n = 0
    while (out.has(at(n))) n++
    out.set(at(n), k)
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

const endOf = (path: string) => /\.[^./]+$/.exec(path)?.[0].toLowerCase()
function movesIn(files: Iterable<SourceFile>, docs: ReadonlyMap<string, Known>): Move[] {
  const gone = new Map<string, SourceFile[]>(), made = new Map<string, SourceFile[]>()
  const add = (to: Map<string, SourceFile[]>, sha: string, f: SourceFile) => to.set(sha, [...to.get(sha) ?? [], f])
  for (const f of files) {
    if (!f.sha && f.base?.disk && docs.has(f.path)) add(gone, f.base.disk, f)
    else if (f.sha && !f.base && !docs.has(f.path)) add(made, f.sha, f)
  }
  // Two with the same contents could be either: those are asked about.
  return [...gone].flatMap(([sha, from]) => {
    const to = made.get(sha) ?? []
    if (from.length !== 1 || to.length !== 1 || endOf(from[0].path) !== endOf(to[0].path)) return []
    return [{ docId: docs.get(from[0].path)!.doc.id, from: from[0].path, to: to[0].path, file: from[0] }]
  })
}

/** Null when what listens isn't in this workspace, or is in Trash. */
export async function recordOf(link: string): Promise<Doc | Folder | null> {
  const r = await db.folders.get(link) ?? await db.docs.get(link)
  return r && isLive(r) ? r : null
}

/** `follow`: renamed files are told apart (`moves`), not as one that is gone and one that is new. */
export async function check(link: SourceLink, links: SourceLink[], follow = true): Promise<Checked | null> {
  const record = await recordOf(link.link)
  if (!record) return null
  const state = await sources.state(link.link)
  const docs = await docsAt(record, new Set(links.filter(l => l.kind === 'file').map(l => l.link)))
  const files = new Map(state.files.map(f => [f.path, f])), off = new Set(state.off)
  for (const path of docs.keys()) if (!files.has(path) && !off.has(path)) files.set(path, { path, sha: null, base: null, declined: null })
  const changes: SourceChange[] = [], big: string[] = [], agreed: Settle[] = [], pairs: { docId: string; source: Doc['source'] }[] = []
  const moves = follow && isFolder(record) ? movesIn(files.values(), docs) : [], moved = new Set(moves.flatMap(m => [m.from, m.to]))
  for (const file of files.values()) {
    if (moved.has(file.path)) continue
    const at = docs.get(file.path), app = at ? at.app : null
    let doc = at?.doc ?? null
    if (file.big) { big.push(file.path); continue }
    if (app === undefined) continue // not here to compare with
    let side = decide(file, app)
    // One with something to decide is needed whole.
    if (doc && side && side !== 'agreed') doc = await db.docs.get(doc.id) ?? doc
    if (side === 'both' && await sameText(link.link, file, doc!, app!)) side = 'agreed'
    if (side === 'agreed') agreed.push({ path: file.path, base: file.sha || app ? { disk: file.sha, app } : null })
    else if (side) {
      const plain = side === 'in' && !!file.sha && file.sha !== file.base?.disk && (!!doc || !file.base)
      changes.push({ path: file.path, name: file.path || nameOf(state.path.replace(/\\/g, '/')), side, doc, disk: file.sha, app, plain })
    }
    // Which file it is stays noted, or another title would make another file of it.
    const noted = doc?.source?.folder === record.id && doc.source.path === file.path
    if (side === 'agreed' && doc && isFolder(record) && !noted) pairs.push({ docId: doc.id, source: { folder: record.id, path: file.path } })
  }
  if (agreed.length) await sources.settle(link.link, agreed)
  if (pairs.length) await execute('source.mark', { items: pairs })
  const { path, kind, off: left, every, auto, autoWrite, gone } = state
  return { link: { ...link, path, kind, off: left, every, auto, autoWrite, gone }, record, moves, changes: changes.sort((a, b) => a.path.localeCompare(b.path)), big }
}

/** What the changes are called together, until one of them is another: so each is told once. */
export const signOf = (c: Checked) => c.changes.map(x => `${x.path}:${x.disk}:${x.app}`).join('|')
