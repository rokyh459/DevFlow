import { spawn, spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync, renameSync, utimesSync, writeFileSync } from 'node:fs'
import path from 'node:path'

/**
 * Runs one script of a project, as a process of its own: `node runner.js <folder of the run>`. The helper ends whenever the
 * browser lets go of it, and a dev server must not end with it. What to run is in job.json. This writes what the script says
 * to `log`, that it is still here to `beat`, and how it ended to end.json; it stops the script when a file called `stop`
 * appears. The environment is this process's own: it can hold secrets, so it is never written down. So the helper never ends a process by its number, which could by then be somebody else's.
 */
const dir = process.argv[2], at = name => path.join(dir, name)
const job = JSON.parse(readFileSync(at('job.json'), 'utf8')), windows = process.platform === 'win32'
const MAX_LOG = 4_000_000, KEEP = 1_000_000

let size = 0, cut = 0
function write(data) {
  appendFileSync(at('log'), data)
  size += data.length
  if (size <= MAX_LOG) return
  // The end is what matters. `cut` says how much went, so whoever reads along knows where they are.
  const all = readFileSync(at('log')), rest = all.subarray(all.length - KEEP)
  cut += all.length - rest.length; size = rest.length
  writeFileSync(at('log.new'), rest); renameSync(at('log.new'), at('log')); writeFileSync(at('cut'), String(cut))
}
const end = result => { writeFileSync(at('end.new'), JSON.stringify({ at: new Date().toISOString(), ...result })); renameSync(at('end.new'), at('end.json')); process.exit(0) }

writeFileSync(at('log'), ''); writeFileSync(at('beat'), '')
// A group of its own: a script starts others, and all of them have to stop. On Windows npm and its like are .cmd files, which only a shell runs; job.args are checked for that in runs.js.
const child = windows ? spawn(job.command, job.args, { cwd: job.cwd, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, shell: true })
  : spawn(job.command, job.args, { cwd: job.cwd, stdio: ['ignore', 'pipe', 'pipe'], detached: true })
child.stdout.on('data', write); child.stderr.on('data', write)
child.on('error', e => end({ code: null, error: e.message }))

const all = signal => {
  try { if (windows) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }); else process.kill(-child.pid, signal) } catch { /* gone already */ }
}
let stopping = 0
function stop() {
  if (!stopping) { stopping = Date.now(); all('SIGTERM') } else if (Date.now() - stopping > 5000) all('SIGKILL')
}
for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, stop)
setInterval(() => {
  const now = new Date()
  try { utimesSync(at('beat'), now, now) } catch { return stop() } // its folder was removed: nobody could stop it any more
  if (stopping || existsSync(at('stop'))) stop()
}, 500)
child.on('close', (code, signal) => { all('SIGTERM'); end({ code, signal, stopped: !!stopping }) })
