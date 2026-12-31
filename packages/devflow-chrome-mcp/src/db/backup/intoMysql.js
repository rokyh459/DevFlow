import { tool, mysqlExtra, sqlText, tick, plain } from './tools.js'
import { lines, MARKS, isUnknownMark } from './lines.js'
import { Readable } from 'node:stream'

/* MySQL and MariaDB: their changes to tables can't be undone, so what was there is put back from its copy. */

export async function intoMysql({ server, database }, file, copy, on) {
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
