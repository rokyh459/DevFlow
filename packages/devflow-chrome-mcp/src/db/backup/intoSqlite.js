import { statSync, readFileSync } from 'node:fs'

/* SQLite: made and checked beside the live file first, then copied over it page by page in one transaction. */

export async function checkSqlite(file) {
  const { DatabaseSync } = await import('node:sqlite')
  let answer
  try { const db = new DatabaseSync(file); try { answer = db.prepare('PRAGMA quick_check(1)').get().quick_check } finally { db.close() } } catch (error) { answer = error.message }
  if (answer !== 'ok') throw new Error('This SQLite file is damaged or cut short. Nothing was changed.')
}

export async function intoSqlite(live, file, kind, replace) {
  const { DatabaseSync, backup: copy } = await import('node:sqlite')
  const script = db => {
    if (statSync(file).size > 400 * 1024 * 1024) throw new Error('This .sql file is too big for SQLite here. Restore a .sqlite backup, or run it with sqlite3 in a terminal.')
    const text = readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
    const own = /^\s*BEGIN\b[^;]*;/im.test(text)
    db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=OFF')
    try { if (!own) db.exec('BEGIN IMMEDIATE'); db.exec(text); if (db.isTransaction ?? !own) db.exec('COMMIT') } catch (error) { try { db.exec('ROLLBACK') } catch { /* it already did */ } throw error }
  }
  if (!replace) { const db = new DatabaseSync(live); try { script(db) } finally { db.close() } return }
  if (!copy) throw new Error('Replacing a SQLite database needs Node.js 22.16 or newer. Update Node and try again.')
  let from = file
  if (kind === 'sql') { from = `${file}.sql`; const db = new DatabaseSync(from); try { script(db) } finally { db.close() } }
  // The copy would wait forever for a file that stays locked.
  const free = new DatabaseSync(live)
  try { free.exec('PRAGMA busy_timeout=5000; BEGIN IMMEDIATE; ROLLBACK') } catch (error) { throw /locked|busy/i.test(error.message) ? new Error('Something else is writing to this file. Stop the app that uses it and try again.') : error } finally { free.close() }
  const source = new DatabaseSync(from)
  try { await copy(source, live, { rate: 1000 }) } finally { source.close() }
}
