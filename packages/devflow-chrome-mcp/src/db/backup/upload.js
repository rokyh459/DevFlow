import path from 'node:path'
import * as mongo from '../mongoArchive.js'
import { home } from '../../paths.js'
import { mkdirSync, readdirSync, statSync, rmSync, writeFileSync, openSync, readSync, closeSync, createReadStream, createWriteStream } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { appendFile } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { createGunzip } from 'node:zlib'
import { lite, pg } from './tools.js'

/* ── The file to restore: brought here in pieces, since a page can't say where it is ── */

const folder = () => path.join(home(), 'restore')
export const uploads = new Map()

export function restoreStart() {
  mkdirSync(folder(), { recursive: true, mode: 0o700 })
  for (const f of readdirSync(folder())) { const old = path.join(folder(), f); try { if (Date.now() - statSync(old).mtimeMs > 86_400_000) rmSync(old, { force: true }) } catch { /* gone already */ } }
  const upload = randomUUID()
  uploads.set(upload, path.join(folder(), upload))
  writeFileSync(uploads.get(upload), '', { mode: 0o600 })
  return { upload }
}
export const uploaded = id => uploads.get(id) ?? (() => { throw new Error('The file didn’t get here whole. Choose it again.') })()
export async function restorePart({ upload, data }) { await appendFile(uploaded(upload), Buffer.from(data, 'base64')); return {} }
export function restoreStop({ upload }) { const file = uploads.get(upload); uploads.delete(upload); if (file) for (const f of readdirSync(folder())) if (f.startsWith(upload)) rmSync(path.join(folder(), f), { force: true }); return {} }

export function bytes(file, length, fromEnd = false) {
  const size = statSync(file).size, b = Buffer.alloc(Math.min(length, size)), fd = openSync(file, 'r')
  try { readSync(fd, b, 0, b.length, fromEnd ? size - b.length : 0) } finally { closeSync(fd) }
  return b
}

/** What the file is, and why it can't be restored here, before anything is touched. */
export async function look(file, engine) {
  if (!statSync(file).size) throw new Error('This file is empty.')
  if (bytes(file, 2).equals(Buffer.from([0x1f, 0x8b]))) {
    try { await pipeline(createReadStream(file), createGunzip(), createWriteStream(`${file}.open`, { mode: 0o600 })) } catch { throw new Error('This compressed file is damaged or cut short. Nothing was changed.') }
    file += '.open'
    if (!statSync(file).size) throw new Error('This file is empty.')
  }
  const head = bytes(file, 65_536), start = head.toString('latin1')
  const kind = start.startsWith('SQLite format 3\0') ? 'sqlite' : start.startsWith('PGDMP') ? 'pgdump' : mongo.isArchive(head) ? 'mongodb' : 'sql'
  const wrong = what => new Error(`This is a backup of ${what}, which doesn’t fit here. Nothing was changed.`)
  if (kind === 'sqlite' && !lite(engine)) throw wrong('a SQLite database')
  if (kind === 'pgdump' && !pg(engine)) throw wrong('a PostgreSQL database')
  if (kind === 'mongodb' && engine !== 'mongodb') throw wrong('a MongoDB database')
  if (kind === 'sql') {
    if (engine === 'mongodb') throw new Error('Choose an archive made here or by mongodump --archive.')
    if (/^(\xff\xfe|\xfe\xff)/.test(start)) throw new Error('This file is saved as UTF-16, which happens with > in PowerShell. Export it again straight to a file (-f or --result-file).')
    if (start.startsWith('PK\x03\x04')) throw new Error('This is a zip. Unpack it and choose the .sql file in it.')
    if (start.includes('\0')) throw new Error('This isn’t a .sql file or a backup DevFlow knows.')
    const from = /^-- PostgreSQL database (cluster )?dump/m.test(start) ? 'PostgreSQL' : /^(\/\*.*\*\/\s*;?\s*)?-- (MySQL|MariaDB) dump/m.test(start) ? 'MySQL' : null
    if (from === 'PostgreSQL' && !pg(engine)) throw wrong('a PostgreSQL database')
    if (from === 'MySQL' && (pg(engine) || lite(engine))) throw wrong('a MySQL or MariaDB database')
    if (pg(engine) && /^-- PostgreSQL database cluster dump|^\\connect /m.test(start)) throw new Error('This file makes databases of its own (pg_dumpall or pg_dump --create). Export one database without --create, or run it in a terminal.')
    const end = bytes(file, 4096, true).toString('latin1')
    if ((from === 'PostgreSQL' && !/^-- PostgreSQL database dump complete/m.test(end)) || (from === 'MySQL' && !/^-- Dump completed/m.test(end))) throw new Error('This file is cut short: its end is missing. Nothing was changed.')
  }
  return { file, kind }
}

/* ── Restoring ── */
