import path from 'node:path'
import { spawn } from 'node:child_process'
import { pipeline } from 'node:stream/promises'
import { containerCli } from '../discover.js'
import { existsSync } from 'node:fs'

export const pg = engine => engine === 'postgres'
export const lite = engine => engine === 'sqlite'
export const sqlText = v => `'${String(v).replaceAll("'", "''")}'`
export const tick = name => `\`${name.replaceAll('`', '``')}\``

/* ── The tool to run ── */

export function run(command, args, { env, input, output } = {}) {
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
export function plain(said) {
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
export async function tool(server, names) {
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
export const pgDatabase = name => ['-d', `dbname='${name.replace(/[\\']/g, '\\$&')}'`]
export const mysqlExtra = ['--default-character-set=utf8mb4', '--max-allowed-packet=1G']
