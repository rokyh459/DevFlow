import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { home } from '../paths.js'

/*
 * What is remembered of each file or folder a doc listens to, in ~/.devflow/sources/<id of the doc or folder>/:
 *   link.json      where it is on this computer, and which files in it are left alone
 *   state.json     per file: the version this computer and DevFlow last agreed on, and those that were declined
 *   bases/<sha>    the contents of the agreed versions, to merge against
 * On this computer only. Paths never go to DevFlow's backup.
 */

const root = () => path.join(home(), 'sources')
const ID = /^[0-9A-Z]{26}$/
const at = (id, ...more) => {
  if (typeof id !== 'string' || !ID.test(id)) throw new Error('That isn’t a doc or folder of DevFlow.')
  return path.join(root(), id, ...more)
}
/** Whole, or not at all. */
export function writeWhole(file, data, mode = 0o600) {
  const mine = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.devflow`)
  try { writeFileSync(mine, data, { mode }); renameSync(mine, file) } catch (e) { rmSync(mine, { force: true }); throw e }
}
/** Whether anything has this name, a link that leads nowhere too. */
export const hasName = file => { try { return !!lstatSync(file) } catch (e) { if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return false; throw e } }
/** The folder a file goes in, made when it isn't there. */
export function folderOf(file) {
  const dir = path.dirname(file)
  try { mkdirSync(dir, { recursive: true }) } catch (e) { throw new Error(['ENOTDIR', 'EEXIST'].includes(e.code) ? `${dir} can’t be a folder: a file has that name.` : `${dir} can’t be made: ${e.message}`) }
}
const read = file => { try { return JSON.parse(readFileSync(file, 'utf8')) } catch (e) { if (e.code === 'ENOENT') return null; throw new Error(`${file} can’t be read: ${e.message}`) } }

/** The id git gives these contents, as DevFlow counts them too. */
export const shaOf = data => createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex')

export function linkOf(id) {
  const link = read(at(id, 'link.json'))
  if (!link) throw new Error('This isn’t listened to on this computer.')
  return link
}
export function keepLink(id, link) {
  mkdirSync(at(id, 'bases'), { recursive: true, mode: 0o700 })
  writeWhole(at(id, 'link.json'), `${JSON.stringify(link, null, 2)}\n`)
}
export const forgetLink = id => rmSync(at(id), { recursive: true, force: true })
export function allLinks() {
  let ids
  try { ids = readdirSync(root()).filter(id => ID.test(id)) } catch { return [] }
  // One that can't be read doesn't hide the others.
  return ids.flatMap(id => { try { return [{ link: id, ...linkOf(id) }] } catch { return [] } })
}

/** When what is remembered of it was last written: `off` and the like, and what was agreed on. */
export const writtenAt = id => ['link.json', 'state.json'].map(f => { const s = statSync(at(id, f), { throwIfNoEntry: false }); return s ? `${s.mtimeMs}:${s.ino}` : '' }).join()
export const stateOf = id => read(at(id, 'state.json')) ?? {}
export function keepState(id, state) {
  writeWhole(at(id, 'state.json'), `${JSON.stringify(state)}\n`)
  const used = new Set(Object.values(state).map(s => s.base?.disk))
  for (const sha of readdirSync(at(id, 'bases'))) if (!used.has(sha)) rmSync(at(id, 'bases', sha), { force: true })
}
export function keepBase(id, sha, data) { if (!existsSync(at(id, 'bases', sha))) writeWhole(at(id, 'bases', sha), data) }
export const baseOf = (id, sha) => { try { return readFileSync(at(id, 'bases', sha)) } catch { return null } }
