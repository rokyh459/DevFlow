import { chmodSync, linkSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import path from 'node:path'
import { home } from '../paths.js'

/** The key DevFlow encrypts saved database passwords with. Made once, kept outside every browser, readable by this user only. */
export function secretKey() {
  const file = path.join(home(), 'databases.key')
  const read = () => {
    const key = readFileSync(file, 'utf8').trim()
    // Never replaced by a new one: that would lose every password saved with it.
    if (Buffer.from(key, 'base64').length !== 32) throw new Error(`${file} is damaged. Put it back from a backup, or remove it and enter your database passwords again.`)
    return { key }
  }
  try { return read() } catch (error) { if (error.code !== 'ENOENT') throw error }
  mkdirSync(home(), { recursive: true, mode: 0o700 })
  const mine = `${file}.${process.pid}`
  writeFileSync(mine, randomBytes(32).toString('base64'), { mode: 0o600 })
  try { chmodSync(mine, 0o600); linkSync(mine, file) } catch (error) { if (error.code !== 'EEXIST') throw error } finally { rmSync(mine, { force: true }) } // two helpers at once: the first one's stays, whole
  return read()
}
