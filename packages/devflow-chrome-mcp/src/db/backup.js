import { checkSqlite, intoSqlite } from './backup/intoSqlite.js'
import { restoreStart, uploaded, look, restoreStop } from './backup/upload.js'
import { backup } from './backup/save.js'
import { lite, pg } from './backup/tools.js'
import { intoPg } from './backup/intoPg.js'
import { intoMysql } from './backup/intoMysql.js'
import { appendFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import * as mongo from './mongoArchive.js'

/**
 * Backups and restores. SQL servers use their own tools (pg_dump, mysqldump, psql, mysql), MongoDB mongodump's archive
 * format, SQLite a copy of the file. Bytes stay bytes the whole way: a dump may hold any. A backup only gets its name once it is
 * whole. A restore that replaces what is there saves that first, and a failed one leaves the database as it was.
 */

export { backup } from './backup/save.js'
export { restorePart, restoreStart, restoreStop } from './backup/upload.js'

/** One restore at a time in a database. */
const busy = new Set()

export async function restore({ server, database, upload, sql, replace }, on) {
  if (sql !== undefined) { ({ upload } = restoreStart()); await appendFile(uploaded(upload), sql) }
  const key = JSON.stringify([server.host, server.port, database])
  try {
    if (busy.has(key)) throw new Error('A restore is already running in this database.')
    busy.add(key)
    try {
      on.step('Checking the file…')
      const { file, kind } = await look(uploaded(upload), server.engine)
      if (kind === 'sqlite') await checkSqlite(file)
      const whole = replace || kind === 'sqlite'
      let saved = null
      if (whole) {
        on.step('Saving what is there now…')
        saved = await backup({ server, database }, { name: `${lite(server.engine) ? path.basename(server.host).replace(/\.\w+$/, '') : database}-before-restore` })
        if (saved.left && !pg(server.engine)) throw new Error('Replacing would lose the functions, procedures and events here: this user may not read them, so they can’t be saved first. Sign in as one who may.')
      }
      on.step('Restoring…')
      try {
        if (lite(server.engine)) await intoSqlite(server.host, file, kind, whole)
        else if (server.engine === 'mongodb') await mongo.load(server, database, file, whole)
        else if (pg(server.engine)) await intoPg({ server, database }, file, kind, whole, on)
        else await intoMysql({ server, database }, file, whole && saved.file, on)
      } catch (error) { throw saved ? new Error(`${error.message}${/[.!?]$/.test(error.message) ? '' : '.'} ${error.lost ? 'What was there is saved in' : 'The database is as it was, and a copy is in'} ${saved.file}`) : pg(server.engine) || lite(server.engine) || server.engine === 'mongodb' ? new Error(`${error.message}${/[.!?]$/.test(error.message) ? '' : '.'}${/Nothing was changed/.test(error.message) ? '' : ' Nothing was changed.'}`) : error }
      return saved ? { saved: saved.file } : {}
    } finally { busy.delete(key) }
  } finally { restoreStop({ upload }) }
}

/* ── Jobs: these take as long as there is data, and a browser gives up on an answer after five minutes ── */

const jobs = new Map()

/** Starts `work(step)` and says under which id to ask about it. */
export function start(work) {
  const id = randomUUID(), job = { step: '', wake: [] }
  jobs.set(id, job)
  const tell = change => { Object.assign(job, change); job.wake.splice(0).forEach(f => f()) }
  work(step => tell({ step })).then(result => tell({ done: true, result }), error => tell({ done: true, error: error.message || String(error) })).finally(() => setTimeout(() => jobs.delete(id), 600_000).unref())
  return { job: id }
}
/** How a job is doing: answers at its next step, its end, or after a while. */
export async function progress({ job: id, step }) {
  const job = jobs.get(id)
  if (!job) throw new Error('The helper was started again, so this stopped. Check the database and try again.')
  if (!job.done && job.step === step) await new Promise(r => { const t = setTimeout(r, 15_000); job.wake.push(() => { clearTimeout(t); r() }) })
  return { step: job.step, done: !!job.done, result: job.result, error: job.error }
}
