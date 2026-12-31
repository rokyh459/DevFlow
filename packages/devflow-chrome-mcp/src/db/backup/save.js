import path from 'node:path'
import * as mongo from '../mongoArchive.js'
import { homedir } from 'node:os'
import { mkdirSync, existsSync, writeFileSync, chmodSync, renameSync, statSync, rmSync, createWriteStream } from 'node:fs'
import { lite, pg, tool, pgDatabase, mysqlExtra, sqlText } from './tools.js'

/* ── Backing up ── */

const two = n => String(n).padStart(2, '0')
/** A name in Downloads nothing has yet, taken at once so that two backups made together don't share one. */
function place(name, ending) {
  const folder = path.join(homedir(), 'Downloads'), d = new Date()
  mkdirSync(folder, { recursive: true })
  const base = `${name.replace(/[^\p{L}\p{N}.-]+/gu, '_')}-${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`
  for (let i = 1; ; i++) {
    const file = path.join(folder, `${base}${i > 1 ? `-${i}` : ''}.${ending}`), part = `${file}.part`
    if (existsSync(file)) continue
    try { writeFileSync(part, '', { flag: 'wx', mode: 0o600 }); return { file, part } } catch (error) { if (error.code !== 'EEXIST') throw error }
  }
}

export async function backup({ server, database, data = true, table, schema }, { name } = {}) {
  const { engine } = server
  const { file, part } = place(name ?? (table ? `${database}-${table}` : lite(engine) ? path.basename(server.host).replace(/\.\w+$/, '') : database), lite(engine) ? 'sqlite' : engine === 'mongodb' ? 'archive.gz' : 'sql')
  try {
    const left = lite(engine) ? await copySqlite(server.host, part)
      : engine === 'mongodb' ? await mongo.save(server, database, part, { table, data })
        : pg(engine) ? await dumpPg({ server, database, data, table, schema }, part) : await dumpMysql({ server, database, data, table }, part)
    chmodSync(part, 0o600)
    renameSync(part, file)
    return { file, size: statSync(file).size, ...(left ? { left } : {}) }
  } catch (error) { rmSync(part, { force: true }); throw error }
}

async function dumpPg({ server, database, data, table, schema }, to) {
  const t = await tool(server, ['pg_dump']), q = v => `"${v.replaceAll('"', '""')}"`
  await t.go([...t.signIn, '--no-owner', '--no-privileges', ...(data ? [] : ['--schema-only']), ...(table ? ['-t', `${q(schema || 'public')}.${q(table)}`] : []), ...pgDatabase(database)], { output: createWriteStream(to) })
}

async function dumpMysql({ server, database, data, table }, to) {
  const t = await tool(server, ['mariadb-dump', 'mysqldump'])
  const go = more => t.go([...t.signIn, ...mysqlExtra, '--single-transaction', '--quick', '--hex-blob', '--triggers', '--no-tablespaces', ...(t.maria ? [] : ['--set-gtid-purged=OFF', '--loose-column-statistics=0']),
    ...more, ...(data ? [] : ['--no-data']), '--', database, ...(table ? [table] : [])], { output: createWriteStream(to) })
  if (table) return go([])
  try { await go(['--routines', '--events']) } catch (error) {
    // A user who may read the tables may still not read these: the tables are worth saving without them.
    if (!/event|routine|SHOW CREATE (FUNCTION|PROCEDURE|PACKAGE)|mysql\.proc|Access denied for user .* to database/i.test(error.message)) throw error
    await go([])
    return 'functions, procedures and events: this user may not read them'
  }
}

async function copySqlite(from, to) {
  const { DatabaseSync, backup: copy } = await import('node:sqlite')
  const db = new DatabaseSync(from, { readOnly: true })
  try {
    db.exec('PRAGMA busy_timeout=5000')
    db.prepare('SELECT count(*) FROM sqlite_schema').get() // The copy would wait forever for a file that stays locked.
    if (copy) await copy(db, to, { rate: 1000 })
    else { rmSync(to, { force: true }); db.exec(`VACUUM INTO ${sqlText(to)}`) }
  } finally { db.close() }
}
