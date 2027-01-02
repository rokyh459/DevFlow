import { spawn, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { shorten } from './lighthouseShort.js'

/**
 * Fetches Lighthouse, or looks at pages with it, as a process of its own: `node lighthouseRun.js <folder of the job>`. What to do is in
 * job.json; a file called `stop` ends it, with the Chrome it started and that one's profile.
 */
const dir = process.argv[2], at = name => path.join(dir, name)
const put = (file, value) => { writeFileSync(`${file}.new`, JSON.stringify(value), { mode: 0o600 }); renameSync(`${file}.new`, file) }
const job = JSON.parse(readFileSync(at('job.json'), 'utf8')), windows = process.platform === 'win32'
/** Ends what was started here. */
let cleanUp = async () => {}, over = false
async function end(result) {
  if (over) return
  over = true
  await cleanUp().catch(() => {})
  try { put(at('end.json'), { at: new Date().toISOString(), error: null, ...result }) } catch { /* its place is gone */ }
  process.exit(0)
}
writeFileSync(at('beat'), '')
setInterval(() => {
  if (over) return
  if (!existsSync(at('job.json')) || existsSync(at('stop'))) return void end({ stopped: true })
  writeFileSync(at('beat'), '')
}, 500)
for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, () => void end({ stopped: true }))
// Lighthouse can leave a promise of its own behind when its Chrome goes.
process.on('unhandledRejection', e => { if (!over) void end({ error: e?.message ?? String(e) }) })

async function install() {
  const next = `${job.app}.new`
  rmSync(next, { recursive: true, force: true })
  mkdirSync(next, { recursive: true, mode: 0o700 })
  copyFileSync(path.join(job.recipe, 'package.json'), path.join(next, 'package.json'))
  copyFileSync(path.join(job.recipe, 'lock.json'), path.join(next, 'package-lock.json'))
  // On Windows npm is a .cmd file, which only a shell runs. No scripts: nothing of these packages runs while they are fetched.
  const child = spawn('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund', '--loglevel=error'], {
    cwd: next, stdio: ['ignore', 'ignore', 'pipe'], detached: !windows, shell: windows, windowsHide: true,
  })
  let said = ''
  child.stderr.on('data', d => { said = (said + d).slice(-4000) })
  cleanUp = async () => {
    try { if (windows) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }); else process.kill(-child.pid, 'SIGTERM') } catch { /* gone already */ }
    rmSync(next, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
  const code = await new Promise((ok, no) => {
    child.once('error', e => no(new Error(e.code === 'ENOENT' ? 'npm isn’t installed where DevFlow can find it. It comes with Node.js.' : e.message)))
    child.once('close', ok)
  })
  if (code) throw new Error(/ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNREFUSED|ECONNRESET/.test(said) ? 'npm couldn’t reach the internet. Check the connection and try again.'
    : /ENOSPC/.test(said) ? 'The disk is full.' : `npm couldn’t fetch it: ${said.split('\n').find(l => /npm error (?!code|errno)/.test(l))?.replace(/^npm error /, '') ?? `code ${code}`}`)
  cleanUp = async () => {}
  writeFileSync(path.join(next, 'ready'), '')
  rmSync(job.app, { recursive: true, force: true })
  renameSync(next, job.app)
  // Those of earlier versions are no use any more.
  for (const name of readdirSync(job.root)) if (/^\d+\.\d+\.\d+/.test(name) && path.join(job.root, name) !== job.app) rmSync(path.join(job.root, name), { recursive: true, force: true })
}

const KEEP = 60, FULL = 20, ONE = 180_000
/** The newest stay: the whole reports of the last few, and what the page shows of more. */
function tidy(runs) {
  const all = readdirSync(runs).map(id => ({ id, at: statSync(path.join(runs, id)).mtimeMs })).sort((a, b) => b.at - a.at)
  for (const { id } of all.slice(KEEP)) rmSync(path.join(runs, id), { recursive: true, force: true })
  for (const { id } of all.slice(FULL, KEEP)) rmSync(path.join(runs, id, 'full.json'), { force: true })
}
const failed = e => (/interstitial/i.test(e.code) ? 'The page didn’t open. Is its server running, and is the address right?' : e.message)

async function look() {
  const own = file => import(pathToFileURL(path.join(job.app, 'node_modules', file)).href), runs = path.join(job.root, 'runs')
  const [{ default: lighthouse }, { launch }, { default: desktop }, { computeMedianRun }] = await Promise.all([
    own('lighthouse/core/index.js'), own('chrome-launcher/dist/index.js'), own('lighthouse/core/config/desktop-config.js'), own('lighthouse/core/lib/median-run.js')])
  const flags = { output: 'json', logLevel: 'silent', locale: 'en-US', onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'] }
  /** A fresh Chrome each time, so nothing one page left behind helps or slows the next. */
  async function once(url) {
    const profile = path.join(job.root, `profile-${randomUUID()}`)
    let chrome, timer
    mkdirSync(profile, { recursive: true, mode: 0o700 })
    const shut = async () => {
      clearTimeout(timer)
      await chrome?.kill()
      rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    }
    cleanUp = shut
    try {
      try { chrome = await launch({ chromeFlags: ['--headless=new'], userDataDir: profile, logLevel: 'silent' }) } catch (e) {
        throw new Error(/CHROME_PATH|No Chrome|not find|ERR_LAUNCHER_(PATH|INVALID|NOT)/i.test(`${e.code} ${e.message}`)
          ? 'Google Chrome isn’t installed where Lighthouse can find it.' : `Chrome didn’t start: ${e.message}`)
      }
      const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error('The page took longer than 3 minutes.')), ONE) })
      const { lhr } = await Promise.race([lighthouse(url, { ...flags, port: chrome.port }, job.device === 'computer' ? desktop : undefined), late])
      if (lhr.runtimeError) throw new Error(failed(lhr.runtimeError))
      return lhr
    } finally { await shut(); cleanUp = async () => {} }
  }
  const done = []
  for (const url of job.urls) {
    const id = randomUUID()
    try {
      const all = []
      for (let n = 0; n < job.times; n++) {
        put(at('progress.json'), { done, turn: n + 1 })
        all.push(await once(url))
      }
      const lhr = all.length > 1 ? computeMedianRun(all) : all[0], to = path.join(runs, id)
      mkdirSync(to, { recursive: true, mode: 0o700 })
      put(path.join(to, 'full.json'), lhr)
      put(path.join(to, 'short.json'), { id, url, device: job.device, times: job.times, ...shorten(lhr) })
      tidy(runs)
      done.push({ url, id, error: null })
    } catch (e) {
      if (over) return
      // Alone, it is what went wrong; among others, the rest goes on.
      if (job.urls.length === 1) throw e
      done.push({ url, id: null, error: e.message })
    }
    put(at('progress.json'), { done })
  }
}

try {
  await (job.kind === 'install' ? install() : look())
  await end({})
} catch (e) { await end({ error: e.message }) }
