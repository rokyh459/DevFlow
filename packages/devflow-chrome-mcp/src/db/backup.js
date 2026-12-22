import { spawn } from 'node:child_process'
import { createReadStream, createWriteStream, existsSync, mkdirSync, openSync, readSync, closeSync, readdirSync, readFileSync, renameSync, rmSync, statSync, chmodSync, writeFileSync } from 'node:fs'
import { appendFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createGunzip } from 'node:zlib'
import { home } from '../paths.js'
import { containerCli } from './discover.js'
import * as mongo from './mongoArchive.js'

/**
 * Backups and restores. SQL servers use their own tools (pg_dump, mysqldump, psql, mysql), MongoDB mongodump's archive
 * format, SQLite a copy of the file. Bytes stay bytes the whole way: a dump may hold any. A backup only gets its name once it is
 * whole. A restore that replaces what is there saves that first, and a failed one leaves the database as it was.
 */

const pg = engine => engine === 'postgres'
const lite = engine => engine === 'sqlite'
const sqlText = v => `'${String(v).replaceAll("'", "''")}'`
const tick = name => `\`${name.replaceAll('`', '``')}\``

/* ── The tool to run ── */

function run(command, args, { env, input, output } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env: { ...process.env, ...env }, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    let said = '', text = '', broke = null
    const stop = error => { broke ??= error; child.kill() }
    child.stderr.on('data', c => { said = (said + c).slice(-8000) })
    child.on('error', reject)
    const written = output ? pipeline(child.stdout, output).catch(stop) : null
    if (!output) child.stdout.on('data', c => { text += c })
    // A tool that stops early closes its input: its own words say why, not the broken pipe.
    if (input) pipeline(input, child.stdin).catch(error => { if (!['EPIPE', 'ERR_STREAM_PREMATURE_CLOSE', 'ECONNRESET', 'ERR_STREAM_DESTROYED'].includes(error.code)) stop(error) })
    else child.stdin.end()
    child.on('close', async code => {
      await written
      if (broke) reject(broke); else if (code === 0) resolve(text); else reject(new Error(plain(said) || `${command} stopped with code ${code}.`))
    })
  })
}

/** What went wrong, from what a tool printed: its errors, without where in our input they were. */
function plain(said) {
  const lines = said.trim().split('\n').filter(l => !/^(mysql(dump)?|mariadb(-dump)?): (\[Warning\]|Deprecated)|^-- Warning/.test(l))
  const at = lines.findIndex(l => /error|fatal|denied/i.test(l))
  const why = (at < 0 ? lines.slice(-3) : lines.slice(at, at + 3)).join(' ').replace(/^psql:<stdin>:\d+: /, '').replace(/\s+/g, ' ').slice(0, 600)
  const hint = /lock timeout|Lock wait timeout/i.test(why) ? 'Something else is using these tables. Stop the app that uses them and try again.'
    : /server version mismatch/i.test(why) ? 'The PostgreSQL tools on this computer are older than the server. Update them and try again.'
      : /role "[^"]*" does not exist/.test(why) ? 'The file gives things to a user this server doesn’t have. Add them under Users first, or export the file with --no-owner --no-privileges.'
        : ''
  return [why, hint].filter(Boolean).join(' ')
}

/** The first of `names` in the server's container, whose version always fits, or else on this computer. */
async function tool(server, names) {
  const env = pg(server.engine) ? { PGPASSWORD: server.password ?? '' } : { MYSQL_PWD: server.password ?? '' }
  let trouble = null
  if (server.container) {
    const find = names.map(n => `command -v ${n}`).join(' || ')
    try {
      const name = path.posix.basename((await run(containerCli(), ['exec', server.container, 'sh', '-c', find])).trim())
      const signIn = pg(server.engine) ? ['-h', '127.0.0.1', '-U', server.user || 'postgres', '-w'] : ['-h', '127.0.0.1', '-P', '3306', '--protocol=TCP', '-u', server.user || 'root']
      const go = (args, io) => run(containerCli(), ['exec', '-i', ...Object.keys(env).flatMap(k => ['-e', k]), server.container, name, ...args], { ...io, env })
      return { go, signIn, maria: name.startsWith('mariadb') || /mariadb/i.test(pg(server.engine) ? '' : await go(['--version'])) }
    } catch (error) { trouble = error }
  }
  const found = names.flatMap(n => (process.env.PATH ?? '').split(path.delimiter).map(dir => path.join(dir, process.platform === 'win32' ? `${n}.exe` : n))).find(f => existsSync(f))
  if (!found) throw new Error(trouble && /not running|No such container|daemon/i.test(trouble.message) ? trouble.message : `This needs ${names.join(' or ')}, which isn’t installed ${server.container ? 'in the container or ' : ''}on this computer.`)
  const maria = !pg(server.engine) && /mariadb/i.test(await run(found, ['--version']))
  const signIn = pg(server.engine) ? ['-h', server.host, '-p', String(server.port), '-U', server.user || 'postgres', '-w']
    : ['-h', server.host, '-P', String(server.port), '--protocol=TCP', '-u', server.user || 'root',
        ...(maria ? [...(server.tls ? ['--ssl'] : []), server.tls === 'verify' ? '--ssl-verify-server-cert' : '--loose-skip-ssl-verify-server-cert']
          : server.tls ? [`--ssl-mode=${server.tls === 'verify' ? 'VERIFY_IDENTITY' : 'REQUIRED'}`] : [])]
  if (pg(server.engine) && server.tls) Object.assign(env, server.tls === 'verify' ? { PGSSLMODE: 'verify-full', PGSSLROOTCERT: 'system' } : { PGSSLMODE: 'require' })
  return { go: (args, io) => run(found, args, { ...io, env }), signIn, maria }
}
/** A database by name: a bare one with = or :// in it would be read as a whole address. */
const pgDatabase = name => ['-d', `dbname='${name.replace(/[\\']/g, '\\$&')}'`]
const mysqlExtra = ['--default-character-set=utf8mb4', '--max-allowed-packet=1G']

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

/* ── The file to restore: brought here in pieces, since a page can't say where it is ── */

const folder = () => path.join(home(), 'restore')
const uploads = new Map()

export function restoreStart() {
  mkdirSync(folder(), { recursive: true, mode: 0o700 })
  for (const f of readdirSync(folder())) { const old = path.join(folder(), f); try { if (Date.now() - statSync(old).mtimeMs > 86_400_000) rmSync(old, { force: true }) } catch { /* gone already */ } }
  const upload = randomUUID()
  uploads.set(upload, path.join(folder(), upload))
  writeFileSync(uploads.get(upload), '', { mode: 0o600 })
  return { upload }
}
const uploaded = id => uploads.get(id) ?? (() => { throw new Error('The file didn’t get here whole. Choose it again.') })()
export async function restorePart({ upload, data }) { await appendFile(uploaded(upload), Buffer.from(data, 'base64')); return {} }
export function restoreStop({ upload }) { const file = uploads.get(upload); uploads.delete(upload); if (file) for (const f of readdirSync(folder())) if (f.startsWith(upload)) rmSync(path.join(folder(), f), { force: true }); return {} }

function bytes(file, length, fromEnd = false) {
  const size = statSync(file).size, b = Buffer.alloc(Math.min(length, size)), fd = openSync(file, 'r')
  try { readSync(fd, b, 0, b.length, fromEnd ? size - b.length : 0) } finally { closeSync(fd) }
  return b
}

/** What the file is, and why it can't be restored here, before anything is touched. */
async function look(file, engine) {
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

/** The file line by line where a line matters, as bytes (latin1). `keep(line)` false leaves a line out. Rows can be one enormous line: those go through in pieces. */
async function* lines(file, keep) {
  let rest = '', inside = false
  for await (const chunk of createReadStream(file, { encoding: 'latin1', highWaterMark: 1 << 20 })) {
    let text = rest + chunk, out = ''
    rest = ''
    if (inside) {
      const end = text.indexOf('\n')
      if (end < 0) { yield Buffer.from(text, 'latin1'); continue }
      out = text.slice(0, end + 1); text = text.slice(end + 1); inside = false
    }
    const last = text.lastIndexOf('\n') + 1
    out += text.slice(0, last).replace(/^.*\n/gm, line => (line.length > 2000 || keep(line) ? line : ''))
    rest = text.slice(last)
    if (rest.length > 4096) { out += rest; rest = ''; inside = true }
    if (out) yield Buffer.from(out, 'latin1')
  }
  if (rest && (inside || keep(rest))) yield Buffer.from(rest, 'latin1')
}

/** The marks newer dump tools put around a file, which older clients don't know. */
const MARKS = /^\\(un)?restrict |^\/\*M?!999999\\- /
const isUnknownMark = error => /invalid command \\(un)?restrict|unknown command '\\\\?-'/i.test(error.message)

/* PostgreSQL: all of it in one transaction, so a failure changes nothing. */

async function intoPg({ server, database }, file, kind, replace, on) {
  const t = await tool(server, ['psql'])
  if (kind === 'pgdump') {
    const reader = await tool(server, ['pg_restore'])
    await reader.go(['--no-owner', '--no-privileges', '-f', '-'], { input: createReadStream(file), output: createWriteStream(`${file}.sql`, { mode: 0o600 }) })
    renameSync(`${file}.sql`, file)
  }
  const old = parseInt(on.version) < 17
  let after = ''
  if (replace) {
    // Who owned what and who may use it isn't in the file; it is put back on whatever has the same name.
    const dump = await tool(server, ['pg_dump'])
    const now = await dump.go([...dump.signIn, '--schema-only', ...pgDatabase(database)])
    const rights = now.split('\n').filter(l => /^(GRANT|REVOKE|ALTER DEFAULT PRIVILEGES) .*;$|^ALTER [A-Z ]+ .* OWNER TO .*;$/.test(l))
    after = rights.map(l => `DO ${sqlText(`BEGIN EXECUTE ${sqlText(l.slice(0, -1))}; EXCEPTION WHEN OTHERS THEN NULL; END`)};\n`).join('')
  }
  const script = async function* (marks) {
    yield `BEGIN;\n${replace ? CLEAR : ''}`

    if (marks && !old) yield* createReadStream(file)
    else yield* lines(file, l => (marks || !MARKS.test(l)) && !(old && /^SET transaction_timeout = /.test(l)))
    yield `\nSET standard_conforming_strings = on;\n${after}COMMIT;\n`
  }
  const go = marks => t.go([...t.signIn, '-X', '-q', '-v', 'ON_ERROR_STOP=1', ...pgDatabase(database), '-f', '-'], { input: Readable.from(script(marks), { objectMode: false }) })
  try { await go(true) } catch (error) { if (!isUnknownMark(error)) throw error; await go(false) }
  await on.ask('ANALYZE', database).catch(() => {})
}

/** Empties a PostgreSQL database but keeps the database itself, with its settings and who may connect. */
const CLEAR = `SET LOCAL lock_timeout = '15s';
SET LOCAL client_min_messages = warning;
SET LOCAL standard_conforming_strings = on;
DO $devflow$
DECLARE s record; g record;
BEGIN
  FOR s IN SELECT p.pubname AS name FROM pg_publication p LOOP EXECUTE format('DROP PUBLICATION %I', s.name); END LOOP;
  FOR s IN SELECT e.evtname AS name FROM pg_event_trigger e WHERE NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_event_trigger'::regclass AND d.objid = e.oid AND d.deptype = 'e') LOOP EXECUTE format('DROP EVENT TRIGGER %I', s.name); END LOOP;
  PERFORM lo_unlink(l.oid) FROM pg_largeobject_metadata l;
  FOR s IN SELECT n.nspname AS name, n.nspowner AS owner, pg_get_userbyid(n.nspowner) AS owned, coalesce(n.nspacl, acldefault('n', n.nspowner)) AS acl FROM pg_namespace n
    WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema' AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_namespace'::regclass AND d.objid = n.oid AND d.deptype = 'e') LOOP
    EXECUTE format('DROP SCHEMA %I CASCADE', s.name);
    IF s.name = 'public' THEN
      CREATE SCHEMA public;
      COMMENT ON SCHEMA public IS 'standard public schema';
      FOR g IN SELECT a.privilege_type AS may, a.is_grantable AS pass, CASE a.grantee WHEN 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(a.grantee)) END AS who FROM aclexplode(s.acl) a WHERE a.grantee <> s.owner LOOP
        EXECUTE format('GRANT %s ON SCHEMA public TO %s%s', g.may, g.who, CASE WHEN g.pass THEN ' WITH GRANT OPTION' ELSE '' END);
      END LOOP;
      IF s.owned <> current_user THEN EXECUTE format('ALTER SCHEMA public OWNER TO %I', s.owned); END IF;
    END IF;
  END LOOP;
END $devflow$;
SET LOCAL lock_timeout = 0;
`

/* MySQL and MariaDB: their changes to tables can't be undone, so what was there is put back from its copy. */

async function intoMysql({ server, database }, file, copy, on) {
  const t = await tool(server, ['mariadb', 'mysql'])
  // A dump made with --databases names its own database, and would go there and not here.
  const named = new Set()
  const own = l => /^USE\s+(`[^`\n]+`|[^\s;`]+)\s*;/i.exec(l)?.[1]
  const makes = l => /^(\/\*!\d+\s+)?(CREATE|DROP)\s+(DATABASE|SCHEMA)\b/i.test(l)
  for await (const _ of lines(file, l => { const n = own(l); if (n) named.add(n.replaceAll('`', '')); return false })) void _
  if (named.size > 1) throw new Error(`This file holds several databases (${[...named].slice(0, 4).join(', ')}). Export the one you want by itself.`)
  const send = async from => {
    const go = marks => t.go([...t.signIn, ...mysqlExtra, '--binary-mode', '--init-command=SET SESSION lock_wait_timeout=30', '-D', database],
      { input: Readable.from(lines(from, l => (marks || !MARKS.test(l)) && !own(l) && !makes(l)), { objectMode: false }) })
    // MySQL's own client never knows MariaDB's mark.
    try { await go(t.maria) } catch (error) { if (!t.maria || !isUnknownMark(error)) throw error; await go(false) }
  }
  if (!copy) {
    try { await send(file) } catch (error) { throw new Error(`${error.message}${/[.!?]$/.test(error.message) ? '' : '.'} What the file did before this stays: ${on.label} can’t undo it.`) }
    return
  }
  const [[charset, collation]] = await on.ask(`SELECT DEFAULT_CHARACTER_SET_NAME, DEFAULT_COLLATION_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ${sqlText(database.replaceAll('\\', '\\\\'))}`)
  const clear = async () => {
    on.close()
    await on.ask(`DROP DATABASE IF EXISTS ${tick(database)}`)
    await on.ask(`CREATE DATABASE ${tick(database)} CHARACTER SET ${charset} COLLATE ${collation}`)
  }
  // Dropping goes table by table, so it is only begun when nothing holds one of them.
  const tables = (await on.ask(`SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_TYPE = 'BASE TABLE' AND TABLE_SCHEMA = ${sqlText(database.replaceAll('\\', '\\\\'))}`)).map(r => r[0])
  if (tables.length) {
    await on.ask('SET SESSION lock_wait_timeout=15')
    try { await on.ask(`LOCK TABLES ${tables.map(n => `${tick(database)}.${tick(n)} WRITE`).join(', ')}`) } catch (error) { throw new Error(plain(error.message)) } finally { await on.ask('UNLOCK TABLES') }
  }
  try { await clear(); await send(file) } catch (error) {
    on.step('Putting back what was there…')
    try { await clear(); await send(copy) } catch (again) { throw Object.assign(new Error(`${error.message} Putting back what was there failed too: ${again.message}`), { lost: true }) }
    throw error
  }
}

/* SQLite: made and checked beside the live file first, then copied over it page by page in one transaction. */

async function checkSqlite(file) {
  const { DatabaseSync } = await import('node:sqlite')
  let answer
  try { const db = new DatabaseSync(file); try { answer = db.prepare('PRAGMA quick_check(1)').get().quick_check } finally { db.close() } } catch (error) { answer = error.message }
  if (answer !== 'ok') throw new Error('This SQLite file is damaged or cut short. Nothing was changed.')
}

async function intoSqlite(live, file, kind, replace) {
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
