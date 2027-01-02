import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { home } from '../paths.js'
import { environment } from './environment.js'

/**
 * How good a page is, by Google's Lighthouse. It is 90 MB, so it is fetched once, when the person asks for it, in exactly the
 * versions of lighthouse/lock.json. It looks at a page in a hidden Chrome with an empty profile: nobody is signed in there.
 * Fetching and looking are done by a process of their own (lighthouseRun.js), one at a time, which goes on when the panel
 * closes. All of it is in ~/.devflow/lighthouse: <version>/, job/ and runs/<id>/.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url)), RUNNER = path.join(HERE, 'lighthouseRun.js')
/** What to install: lies beside `src`, in the installed helper as in the repo. */
export const RECIPE = path.join(HERE, '../../lighthouse')
export const read = file => { try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return null } }
const wait = ms => new Promise(r => setTimeout(r, ms))
function version() {
  const v = read(path.join(RECIPE, 'package.json'))?.dependencies?.lighthouse
  // It names the folder that is replaced, so without it nothing is touched.
  if (!/^\d+\.\d+\.\d+$/.test(v ?? '')) throw new Error('This helper is incomplete. Run its installer again.')
  return v
}
const root = () => path.join(home(), 'lighthouse'), app = () => path.join(root(), version()), jobDir = () => path.join(root(), 'job'), runsDir = () => path.join(root(), 'runs')
/** Written once all of it is there. */
const installed = () => existsSync(path.join(app(), 'ready'))

const NODE = [22, 19]
const oldNode = () => { const [a, b] = process.versions.node.split('.').map(Number); return a < NODE[0] || (a === NODE[0] && b < NODE[1]) }
/** Without a sign of life for this long it is gone, with the computer or by force. */
const GONE = 20_000

function jobNow() {
  const at = jobDir(), job = read(path.join(at, 'job.json'))
  if (!job) return null
  const end = read(path.join(at, 'end.json')), now = read(path.join(at, 'progress.json')) ?? {}
  const beat = (() => { try { return statSync(path.join(at, 'beat')).mtimeMs } catch { return Date.parse(job.at) } })()
  const running = !end && Date.now() - beat < GONE
  return {
    id: job.id, kind: job.kind, startedAt: job.at, running, stopped: !!end?.stopped, error: end ? end.error ?? null : running ? null : 'It ended before it was done.',
    ...(job.kind === 'run' ? { device: job.device, urls: job.urls, times: job.times, done: now.done ?? [], turn: now.turn ?? 1 } : {}),
  }
}
export const lhState = () => ({ installed: installed(), version: version(), node: oldNode() ? process.versions.node : null, job: jobNow() })

async function begin(job) {
  if (oldNode()) throw new Error(`Lighthouse needs Node.js ${NODE.join('.')} or newer. This computer has ${process.versions.node}.`)
  if (jobNow()?.running) throw new Error('Lighthouse is busy with something else. Wait for it, or stop it.')
  const at = jobDir()
  rmSync(at, { recursive: true, force: true })
  mkdirSync(at, { recursive: true, mode: 0o700 })
  // An address can hold a secret, so it is in a file only this person can read, not on a command line.
  writeFileSync(path.join(at, 'job.json'), JSON.stringify({ id: randomUUID(), at: new Date().toISOString(), root: root(), app: app(), recipe: RECIPE, ...job }), { mode: 0o600 })
  const child = spawn(process.execPath, [RUNNER, at], { cwd: at, env: environment(), detached: true, stdio: 'ignore', windowsHide: true })
  await new Promise((ok, no) => { child.once('error', no); child.once('spawn', ok) })
  child.unref()
  return lhState()
}
export const lhInstall = async () => (installed() ? lhState() : begin({ kind: 'install' }))

const MOST = 50
const isPage = url => { try { return typeof url === 'string' && url.length <= 4000 && /^https?:$/.test(new URL(url).protocol) } catch { return false } }
export async function lhRun({ urls, device, times }) {
  if (!installed()) throw new Error('Lighthouse isn’t on this computer yet.')
  if (!Array.isArray(urls) || !urls.length || urls.length > MOST || !urls.every(isPage)) throw new Error(`Give 1 to ${MOST} addresses that start with http:// or https://.`)
  return begin({ kind: 'run', urls, device: device === 'computer' ? 'computer' : 'phone', times: times === 3 ? 3 : 1 })
}
export async function lhStop() {
  if (!jobNow()?.running) return lhState()
  writeFileSync(path.join(jobDir(), 'stop'), '')
  for (let i = 0; i < 100; i++) { await wait(100); if (!jobNow()?.running) return lhState() }
  throw new Error('Lighthouse didn’t stop. Try again in a moment.')
}

const runDir = id => { if (typeof id !== 'string' || !/^[\w-]{8,64}$/.test(id)) throw new Error('There is no such result.'); return path.join(runsDir(), id) }
/** What the page shows. null: only the last ones are kept. */
export const lhRead = id => ({ result: read(path.join(runDir(id), 'short.json')) })
/** Lighthouse's own report, as one HTML file. */
export async function lhReport(id) {
  const lhr = read(path.join(runDir(id), 'full.json'))
  if (!lhr) throw new Error('This report isn’t kept any more. Run it again.')
  if (!installed()) throw new Error('Lighthouse isn’t on this computer yet.')
  const { ReportGenerator } = await import(pathToFileURL(path.join(app(), 'node_modules/lighthouse/report/generator/report-generator.js')).href)
  return { html: ReportGenerator.generateReport(lhr, 'html') }
}
export function lhForget(host) {
  let all = []
  try { all = readdirSync(runsDir()) } catch { return {} }
  for (const id of all) {
    const url = read(path.join(runsDir(), id, 'short.json'))?.url
    if (url && new URL(url).host === host) rmSync(path.join(runsDir(), id), { recursive: true, force: true })
  }
  return {}
}
