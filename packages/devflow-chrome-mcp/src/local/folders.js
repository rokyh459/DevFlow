import { mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { home } from '../paths.js'
import { expand } from '../localFiles.js'

/**
 * The folders the person linked to a project. Kept here, in ~/.devflow/folders.json, and not only in DevFlow: every other
 * request names a folder, and one that wasn't linked is refused, whoever asks.
 */

const file = () => path.join(home(), 'folders.json')
const isFile = at => { try { return statSync(at).isFile() } catch { return false } }
const isFolder = at => { try { return statSync(at).isDirectory() } catch { return false } }

export function linked() {
  try {
    const list = JSON.parse(readFileSync(file(), 'utf8'))
    return Array.isArray(list) ? list.filter(p => typeof p === 'string') : []
  } catch { return [] }
}
function keep(list) {
  mkdirSync(home(), { recursive: true, mode: 0o700 })
  const mine = `${file()}.${process.pid}`
  writeFileSync(mine, `${JSON.stringify(list, null, 2)}\n`, { mode: 0o600 })
  renameSync(mine, file()) // whole, or not at all
}

/** The folder as it really is: links followed, so that one folder has one name. */
export function realFolder(from) {
  if (typeof from !== 'string' || !from.trim() || from.includes('\0')) throw new Error('Choose a folder.')
  const at = path.resolve(expand(from.trim()))
  if (!isFolder(at)) throw new Error(`There is no folder ${at}.`)
  return realpathSync(at)
}

export function link(from) {
  const at = realFolder(from)
  // Everything below it would be linked too.
  if (at === path.parse(at).root || at === realpathSync(homedir())) throw new Error('Choose the project’s own folder, not your whole home folder or disk.')
  const list = linked()
  if (!list.includes(at)) keep([...list, at])
  return at
}
export const unlink = at => keep(linked().filter(p => p !== at))

/** The folder of a request, when it is linked. */
export function allowed(from) {
  if (typeof from !== 'string' || !linked().includes(from)) throw new Error('This folder isn’t linked to a project on this computer. Link it again.')
  if (!isFolder(from)) throw new Error(`${from} isn’t there any more. It was moved, renamed or deleted.`)
  return from
}

/** The folders in a folder, to choose one, and its files when `withFiles`: names only, hidden ones left out. Starts at home. */
export function browse(from, withFiles) {
  const at = realFolder(from || homedir())
  let entries
  try { entries = readdirSync(at, { withFileTypes: true }) } catch { throw new Error(`${at} can’t be read.`) }
  const folders = entries.filter(e => !e.name.startsWith('.') && e.name !== 'node_modules' && (e.isDirectory() || (e.isSymbolicLink() && isFolder(path.join(at, e.name)))))
    .map(e => ({ name: e.name, path: path.join(at, e.name), git: exists(path.join(at, e.name, '.git')) }))
    .sort(byName)
  const files = withFiles ? entries.filter(e => !e.name.startsWith('.') && isFile(path.join(at, e.name))).map(e => ({ name: e.name, path: path.join(at, e.name) })).sort(byName) : undefined
  const parent = path.dirname(at)
  return { path: at, parent: parent === at ? null : parent, git: exists(path.join(at, '.git')), folders, ...(files ? { files } : {}) }
}
const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
const exists = at => { try { statSync(at); return true } catch { return false } }
