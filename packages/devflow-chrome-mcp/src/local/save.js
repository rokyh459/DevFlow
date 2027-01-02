import { readFileSync, realpathSync, statSync } from 'node:fs'
import path from 'node:path'
import { expand, MAX_LOCAL_FILE } from '../localFiles.js'
import { folderOf, hasName, shaOf, writeWhole } from './sourceStore.js'

/*
 * One file of DevFlow saved at a place on this computer. `fileAt` says where a path really leads, so that DevFlow shows the
 * person that place, and `fileSave` writes there and nowhere else.
 */

/** Where it is once every link is followed, and the version that is there now (`sha`; null: none). */
export function fileAt(to) {
  const said = typeof to === 'string' ? expand(to.trim()) : ''
  if (!path.isAbsolute(said) || said.includes('\0')) throw new Error('Give the whole path of the file, from the top of the disk.')
  const written = path.resolve(said)
  let up = written
  while (!hasName(up) && path.dirname(up) !== up) up = path.dirname(up)
  let real
  try { real = realpathSync(up) } catch { throw new Error(`${up} can’t be read, or is a link that leads nowhere.`) }
  const file = path.join(real, path.relative(up, written)), now = statSync(real)
  if (up !== written) {
    if (!now.isDirectory()) throw new Error(`${real} isn’t a folder.`)
    return { path: file, sha: null }
  }
  if (now.isDirectory()) throw new Error(`${file} is a folder. Add the file’s name.`)
  if (!now.isFile()) throw new Error(`${file} isn’t a file.`)
  if (now.size > MAX_LOCAL_FILE) throw new Error(`${file} is too big to replace.`)
  return { path: file, sha: shaOf(readFileSync(file)) }
}

/** `to`: as `fileAt` gave it. `expect`: the version that was there then; another one by now is left as it is. */
export function fileSave(to, data, expect) {
  const at = fileAt(to), bytes = Buffer.from(String(data ?? ''), 'base64')
  if (at.path !== to) throw new Error(`${to} leads somewhere else now.`)
  if (bytes.length > MAX_LOCAL_FILE) throw new Error(`Files can be up to ${MAX_LOCAL_FILE / 1024 / 1024} MB.`)
  if (at.sha !== (expect ?? null)) throw new Error(`${path.basename(to)} changed on this computer just now. Look at it again.`)
  folderOf(to)
  writeWhole(to, bytes, at.sha ? statSync(to).mode & 0o777 : 0o644)
  return { sha: shaOf(bytes) }
}
