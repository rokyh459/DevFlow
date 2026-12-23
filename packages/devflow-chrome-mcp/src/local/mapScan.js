import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { setPriority } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { ANALYZER, STAMP } from './map.js'
import { git } from './git.js'

/**
 * Reads one folder's code, as a process of its own: `node mapScan.js <folder of the map>`. What to read is in job.json. The
 * map is written whole or not at all, so the one from before stays until there is a new one.
 */
const dir = process.argv[2], at = name => path.join(dir, name)
const put = (name, value) => { writeFileSync(at(`${name}.new`), JSON.stringify(value), { mode: 0o600 }); renameSync(at(`${name}.new`), at(name)) }
const end = result => { try { put('end.json', { at: new Date().toISOString(), ...result }) } catch { /* its place is gone */ } process.exit(0) }
const job = JSON.parse(readFileSync(at('job.json'), 'utf8')), copy = at('files')

// Behind whatever the person does meanwhile.
try { setPriority(10) } catch { /* not allowed here */ }
let said = 0
const alive = more => {
  // Unlinked: nobody waits for this any more.
  if (!existsSync(at('job.json'))) process.exit(0)
  writeFileSync(at('beat'), '')
  if (more) put('progress.json', more)
}
alive()
const beat = setInterval(alive, 2000)
beat.unref()

const MOST = 2_000_000
/** The commit's files that a map is made from, written to `files`. Read from git's own store: nothing is checked out. */
async function takeOut({ root, inside }) {
  const { reads } = await import(pathToFileURL(STAMP).href)
  const list = await git(root, ['ls-tree', '-r', '-z', '--long', job.commit, '--', ...(inside ? [`:(literal)${inside}/`] : [])], { timeout: 60_000 })
  const wanted = []
  for (const line of list.split('\0')) {
    const m = /^(\d+) blob ([0-9a-f]+) +(\d+)\t([\s\S]+)$/.exec(line)
    // Files only: a link may lead out of the folder.
    if (!m || !m[1].startsWith('100') || Number(m[3]) > MOST) continue
    const local = inside ? m[4].slice(inside.length + 1) : m[4]
    const to = path.resolve(copy, local)
    if (reads(local) && to.startsWith(copy + path.sep)) wanted.push({ id: m[2], to })
  }
  rmSync(copy, { recursive: true, force: true })
  mkdirSync(copy, { recursive: true, mode: 0o700 })
  if (!wanted.length) return
  const child = spawn('git', ['--no-optional-locks', 'cat-file', '--batch'], { cwd: root, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })
  const failed = new Promise((_, no) => { child.once('error', no); child.once('close', code => { if (code) no(new Error('Git couldn’t read that commit.')) }) })
  failed.catch(() => {})
  child.stdin.on('error', () => {})
  child.stdin.end(wanted.map(w => `${w.id}\n`).join(''))
  await Promise.race([failed, (async () => {
    // `<id> blob <size>\n<bytes>\n`, in the order they were asked for.
    let held = Buffer.alloc(0), n = 0
    for await (const part of child.stdout) {
      held = held.length ? Buffer.concat([held, part]) : part
      for (;;) {
        const line = held.indexOf(10)
        if (line < 0) break
        const size = Number(held.subarray(0, line).toString('utf8').split(' ')[2])
        if (!Number.isInteger(size)) throw new Error('Git couldn’t read that commit.')
        if (held.length < line + size + 2) break
        const { to } = wanted[n++]
        mkdirSync(path.dirname(to), { recursive: true })
        writeFileSync(to, held.subarray(line + 1, line + 1 + size))
        held = held.subarray(line + size + 2)
      }
    }
    if (n < wanted.length) throw new Error('Git couldn’t read that commit.')
  })()])
}

try {
  if (job.git) await takeOut(job.git)
  const root = job.git ? copy : job.root, { stampOf } = await import(pathToFileURL(STAMP).href), { scan } = await import(pathToFileURL(ANALYZER).href)
  // Before the scan: a file that is saved while it runs makes the map an old one.
  const stamp = await stampOf(root)
  const map = await scan(root, { name: job.name, commit: job.commit, branch: job.branch, progress: (read, total) => { if (Date.now() - said > 300 || read === total) { said = Date.now(); alive({ read, total }) } } })
  alive()
  put('map.json', map)
  put('about.json', { at: map.meta.generatedAt, stamp: job.git ? job.commit : stamp })
  if (job.git) rmSync(copy, { recursive: true, force: true })
  end({ error: null })
} catch (e) {
  rmSync(copy, { recursive: true, force: true })
  end({ error: e.message })
}
