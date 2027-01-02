import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { expand, mimeOf } from '../localFiles.js'
import { allLinks, baseOf, folderOf, forgetLink, hasName, keepBase, keepLink, keepState, linkOf, shaOf, stateOf, writeWhole, writtenAt } from './sourceStore.js'

/**
 * The files and folders on this computer that docs listen to. Only what the person linked is read or written, and only
 * when DevFlow asks. An agent can ask for a link, and the person allows it in DevFlow before it gets here. What changed, and what
 * comes of it, DevFlow works out (core/src/local/sources.ts); here it is looked at, read and written.
 */

export const MAX_FILE = 5 * 1024 * 1024, MAX_FILES = 500
const mb = n => `${Math.round(n / 1024 / 1024)} MB`
const statOf = file => { try { return statSync(file) } catch (e) { if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return null; throw new Error(`${file} can’t be read.`) } }
const inside = (folder, file) => { const r = path.relative(folder, file); return !!r && !r.startsWith('..') && !path.isAbsolute(r) }

/** Links a doc to a file, or a folder to a folder. */
export function sourceLink(id, from) {
  if (typeof from !== 'string' || !from.trim() || from.includes('\0')) throw new Error('Choose a file or a folder.')
  const written = path.resolve(expand(from.trim())), stat = statOf(written)
  if (!stat) throw new Error(`There is nothing at ${written}.`)
  const real = realpathSync(written), kind = stat.isDirectory() ? 'folder' : stat.isFile() ? 'file' : null
  if (!kind) throw new Error(`${written} isn’t a file or a folder.`)
  if (kind === 'folder' && (real === path.parse(real).root || real === realpathSync(homedir()))) throw new Error('Choose a folder in it, not your whole home folder or disk.')
  if (kind === 'file' && stat.size > MAX_FILE) throw new Error(`${path.basename(real)} is ${mb(stat.size)}. Files can be up to ${mb(MAX_FILE)}.`)
  if (kind === 'folder') walk(real) // too many files, or one that can't be read: said now
  let old = null
  try { old = linkOf(id) } catch { /* its first */ }
  // The same place again keeps what was agreed on. Another place starts over.
  if (old && old.path !== real) sourceUnlink(id)
  const own = Object.fromEntries(['every', 'auto', 'autoWrite', 'gone'].filter(k => old?.[k] !== undefined).map(k => [k, old[k]]))
  const link = { path: real, kind, off: old?.path === real ? old.off : [], ...own }
  keepLink(id, link)
  return link
}
export function sourceUnlink(id) { seen.delete(id); forgetLink(id); return {} }
export const sourceLinks = () => ({ links: allLinks() })
/** Leaves one file of a folder alone, or listens to it again. */
export function sourceSkip(id, file, off) {
  const link = linkOf(id)
  if (typeof file !== 'string') throw new Error('Which file?')
  keepLink(id, { ...link, off: off ? [...new Set([...link.off, file])] : link.off.filter(f => f !== file) })
  return {}
}
/** How many seconds between two looks. 0: only when the person asks. null: no time of its own, as DevFlow’s settings say. DevFlow keeps to it, here it is remembered. */
export function sourceEvery(id, every) {
  if (every !== null && (!Number.isInteger(every) || every < 0 || every > 86_400)) throw new Error('Choose how often to check.')
  const { every: _, ...link } = linkOf(id)
  keepLink(id, every === null ? link : { ...link, every })
  return {}
}
/** Whether DevFlow takes in changes without asking. null: as its settings say. */
export function sourceAuto(id, auto) {
  if (auto !== null && typeof auto !== 'boolean') throw new Error('Choose whether changes are applied by themselves.')
  const { auto: _, ...link } = linkOf(id)
  keepLink(id, auto === null ? link : { ...link, auto })
  return {}
}
/** Whether DevFlow writes its own changes to the files without asking. null: as its settings say. */
export function sourceAutoWrite(id, autoWrite) {
  if (autoWrite !== null && typeof autoWrite !== 'boolean') throw new Error('Choose whether files are updated by themselves.')
  const { autoWrite: _, ...link } = linkOf(id)
  keepLink(id, autoWrite === null ? link : { ...link, autoWrite })
  return {}
}

/** What DevFlow does with the doc of a deleted file. null: as its settings say. */
export function sourceGone(id, gone) {
  if (gone !== null && !['ask', 'trash', 'keep'].includes(gone)) throw new Error('Choose what happens when a file is deleted.')
  const { gone: _, ...link } = linkOf(id)
  keepLink(id, gone === null ? link : { ...link, gone })
  return {}
}

const { compare: byName } = new Intl.Collator()
/** Every file below a folder. Throws when any of it can't be read: a file that isn't seen would look deleted. */
function walk(root) {
  const out = []
  const into = (dir, before) => {
    let entries
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { throw new Error(`${dir} can’t be read.`) }
    for (const e of entries.sort((a, b) => byName(a.name, b.name))) {
      if (e.name.startsWith('.') || e.name === 'node_modules') continue
      const at = dir + path.sep + e.name, name = before + e.name
      if (e.isDirectory()) { into(at, `${name}/`); continue }
      if (e.isSymbolicLink()) {
        // A link to a folder could go round in circles, and one that leads out isn't this folder's.
        let real
        try { real = realpathSync(at) } catch { continue }
        if (!inside(root, real) || !statOf(real)?.isFile()) continue
      } else if (!e.isFile()) continue
      if (out.length === MAX_FILES) throw new Error(`${path.basename(root)} has more than ${MAX_FILES} files. Choose a smaller folder.`)
      out.push({ path: name, at })
    }
  }
  into(root, '')
  return out
}

/** Where a file of a link is, new or not. Never outside it. A file's own link has '' for its path. */
function placeOf(link, file) {
  if (link.kind === 'file') { if (file !== '') throw new Error('That isn’t the file that was linked.'); return link.path }
  const parts = typeof file === 'string' ? file.split('/') : []
  if (!parts.length || parts.some(p => !p || p.startsWith('.') || p === 'node_modules' || /[\\\0]/.test(p))) throw new Error('That isn’t a file in the linked folder.')
  const at = path.join(link.path, ...parts)
  // As far as it is there, it has to lead to a place in the folder.
  for (let up = at; up !== link.path; up = path.dirname(up)) {
    let real
    try { real = realpathSync(up) } catch { continue }
    if (!inside(link.path, real)) throw new Error('That leads out of the linked folder.')
    return path.join(real, path.relative(up, at))
  }
  return at
}

/** What tells one version of a file from the next without reading it. */
const stampOf = s => `${s.mtimeMs}:${s.ctimeMs}:${s.size}:${s.ino}`
/** For each link, the version of each of its files that was read last: only what changed is read again. */
const seen = new Map()
function lookAt(file, s, had) {
  const about = { size: s.size, at: new Date(s.mtimeMs).toISOString() }
  if (s.size > MAX_FILE) return { ...about, big: true }
  const stamp = stampOf(s)
  return { ...about, sha: had?.stamp === stamp ? had.sha : shaOf(contents(file)), stamp }
}
const contents = file => { try { return readFileSync(file) } catch { throw new Error(`${file} can’t be read.`) } }
const there = link => {
  const s = statOf(link.path)
  if (link.kind === 'folder' && !s?.isDirectory()) throw new Error(`${link.path} isn’t there any more. It was moved, renamed or deleted.`)
}

/** The files that are listened to, as they are now, and one short text that is another as soon as any of it is. */
function filesOf(id, link) {
  there(link)
  const off = new Set(link.off), all = [writtenAt(id)], files = []
  for (const f of link.kind === 'file' ? [{ path: '', at: link.path }] : walk(link.path)) {
    if (off.has(f.path)) continue
    const stat = statOf(f.at), is = stat?.isFile() ? stat : null
    files.push({ ...f, stat: is })
    all.push(f.path, is ? stampOf(is) : '')
  }
  return { files, off, stamp: createHash('sha1').update(all.join('\0')).digest('base64') }
}

/** The stamp of each: while it stays the same there is nothing to ask `sourceState` about. null: it can't be read, and that one says why. */
export async function sourceStamps(ids) {
  const stamps = {}
  for (const id of ids ?? []) {
    try { stamps[id] = filesOf(id, linkOf(id)).stamp } catch { stamps[id] = null }
    // Whatever else was asked meanwhile has its turn.
    await new Promise(setImmediate)
  }
  return { stamps }
}

/** Each file: how it is now (`sha`; null when it is gone), what was last agreed on (`base`) and what was declined. */
export function sourceState(id) {
  const link = linkOf(id), { files, off, stamp } = filesOf(id, link), state = stateOf(id), before = seen.get(id), read = new Map(), now = new Map()
  for (const f of files) {
    if (!f.stat) { now.set(f.path, null); continue }
    const { stamp: version, ...about } = lookAt(f.at, f.stat, before?.get(f.path))
    if (about.sha) read.set(f.path, { stamp: version, sha: about.sha })
    now.set(f.path, about)
  }
  seen.set(id, read)
  const paths = new Set([...now.keys(), ...Object.keys(state).filter(p => !off.has(p))])
  return { ...link, stamp, files: [...paths].map(p => ({ path: p, sha: null, ...now.get(p), base: state[p]?.base ?? null, declined: state[p]?.declined ?? null, was: state[p]?.was ?? null })) }
}

/** The contents now, or as last agreed on. */
export function sourceRead(id, file, which) {
  const link = linkOf(id), at = placeOf(link, file)
  if (which === 'base') { const sha = stateOf(id)[file]?.base?.disk, data = sha ? baseOf(id, sha) : null; return { data: data?.toString('base64') ?? null, sha: sha ?? null } }
  const s = statOf(at)
  if (!s?.isFile()) return { data: null, sha: null }
  if (s.size > MAX_FILE) throw new Error(`${path.basename(at)} is ${mb(s.size)}. Files can be up to ${mb(MAX_FILE)}.`)
  const data = contents(at)
  return { data: data.toString('base64'), sha: shaOf(data), mime: mimeOf(at) }
}

/** Writes a file, unless it is another than the one DevFlow saw (`expect`; null: there was none). */
export function sourceWrite(id, file, data, expect) {
  const link = linkOf(id)
  there(link)
  const at = placeOf(link, file), bytes = Buffer.from(String(data ?? ''), 'base64'), old = statOf(at)
  if (bytes.length > MAX_FILE) throw new Error(`Files can be up to ${mb(MAX_FILE)}.`)
  if (old && !old.isFile()) throw new Error(`${at} isn’t a file.`)
  // A link that leads nowhere looks like no file, and would be replaced.
  if (!old && hasName(at)) throw new Error(`${at} is a link that leads nowhere.`)
  if ((old ? shaOf(contents(at)) : null) !== (expect ?? null)) throw new Error(`${path.basename(at)} changed on this computer just now. Look at it again.`)
  folderOf(at)
  writeWhole(at, bytes, old ? old.mode & 0o777 : 0o644)
  return { sha: shaOf(bytes) }
}

/**
 * Remembers what was decided about files. `base`: both sides have this now ({ disk, app }: the version of each), and null
 * when neither does. `was`: DevFlow's version before that, which
 * an undo brings back. `declined`: the versions not to ask about again.
 */
export function sourceSettle(id, files) {
  const link = linkOf(id), state = stateOf(id)
  for (const { path: file, base, declined, was } of files ?? []) {
    const at = placeOf(link, file)
    if (base === null) { delete state[file]; continue }
    if (base) {
      if (base.disk && base.disk !== state[file]?.base?.disk) {
        const s = statOf(at), data = s?.isFile() ? contents(at) : null
        // Changed again meanwhile: what was agreed on can't be kept any more, so nothing was.
        if (!data || shaOf(data) !== base.disk) throw new Error(`${path.basename(at)} changed on this computer just now. Look at it again.`)
        keepBase(id, base.disk, data)
      }
      state[file] = { base: { disk: base.disk ?? null, app: base.app ?? null }, ...(was ? { was } : {}) }
    }
    if (declined) state[file] = { ...state[file], declined: { disk: declined.disk ?? null, app: declined.app ?? null } }
  }
  keepState(id, state)
  return {}
}
