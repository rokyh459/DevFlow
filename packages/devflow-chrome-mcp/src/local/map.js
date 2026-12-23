import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { home } from '../paths.js'
import { git, rootOf } from './git.js'

/**
 * The map of a linked folder: which files import which, and its routes (packages/code-map). It is read by a process of its
 * own (mapScan.js), so a long scan never holds the helper up, and kept in ~/.devflow/maps/<folder>/<now or commit>. Only
 * paths, names and line numbers are kept, never source, and nothing of the project is run.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url)), SCAN = path.join(HERE, 'mapScan.js')
/** The analyzer, in one file, and the small one that only says whether files changed. Built beside `src`, in the installed helper as in the repo. */
export const ANALYZER = path.join(HERE, '../../map/scan.mjs'), STAMP = path.join(HERE, '../../map/stamp.mjs')
const read = file => { try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return null } }
const wait = ms => new Promise(r => setTimeout(r, ms))

const mapsOf = folder => path.join(home(), 'maps', createHash('sha256').update(folder).digest('hex').slice(0, 20))
/** Without a sign of life for this long the scan is gone, with the computer or by force. */
const GONE = 20_000

function stateOf(at) {
  const job = read(path.join(at, 'job.json'))
  if (!job) return { scanning: false, error: null }
  const end = read(path.join(at, 'end.json')), beat = (() => { try { return statSync(path.join(at, 'beat')).mtimeMs } catch { return Date.parse(job.at) } })()
  if (!end && Date.now() - beat < GONE) return { scanning: true, error: null, startedAt: job.at, ...(read(path.join(at, 'progress.json')) ?? {}) }
  return { scanning: false, error: end ? end.error ?? null : 'The scan ended before it was done.' }
}

async function begin(at, job) {
  if (!existsSync(ANALYZER)) throw new Error('This helper came without the code map. Run its installer again.')
  // Whoever asks while one runs waits for that one.
  if (stateOf(at).scanning) return
  mkdirSync(at, { recursive: true, mode: 0o700 })
  for (const name of ['end.json', 'progress.json', 'beat']) rmSync(path.join(at, name), { force: true })
  writeFileSync(path.join(at, 'job.json'), JSON.stringify({ at: new Date().toISOString(), ...job }), { mode: 0o600 })
  const child = spawn(process.execPath, [SCAN, at], { cwd: at, detached: true, stdio: 'ignore', windowsHide: true })
  await new Promise((ok, no) => { child.once('error', no); child.once('spawn', ok) })
  child.unref()
}

const about = (at, state) => { const kept = read(path.join(at, 'about.json')); return { ...state, scannedAt: kept?.at ?? null, stamp: kept?.stamp ?? null } }
const body = at => read(path.join(at, 'map.json'))

/**
 * The map as it was last read, and whether files changed since. `have`: the stamp of the one the page holds already, which
 * then isn't sent again. `quick`: only how the scan is.
 */
export async function map(folder, { have, quick } = {}) {
  const at = path.join(mapsOf(folder), 'now'), state = about(at, stateOf(at))
  if (quick && state.scanning) return { ...state, map: null, stale: false }
  let stale = !state.stamp
  if (state.stamp && !state.scanning) stale = (await (await import(pathToFileURL(STAMP).href)).stampOf(folder)) !== state.stamp
  return { ...state, stale, map: state.stamp && state.stamp !== have ? body(at) : null }
}
export async function mapScan(folder) {
  const root = await rootOf(folder).catch(() => null), say = args => (root ? git(root, args).then(s => s.trim() || null, () => null) : null)
  const [commit, branch] = await Promise.all([say(['rev-parse', '--verify', 'HEAD']), say(['symbolic-ref', '--short', '-q', 'HEAD'])])
  await begin(path.join(mapsOf(folder), 'now'), { root: folder, folder, name: path.basename(folder), commit, branch })
  return map(folder, { quick: true })
}

const KEEP = 4
/**
 * The map of the folder as it is in another branch or commit. Git's copy of it is written to a place of ours, read and
 * removed: the person's files, branch and worktrees stay as they are. It is kept by its commit, which never changes.
 */
export async function mapAt(folder, ref) {
  const root = await rootOf(folder)
  if (!root) throw new Error('This folder isn’t a git repo.')
  if (typeof ref !== 'string' || !ref || ref.length > 250) throw new Error('Choose a branch or a commit.')
  const commit = (await git(root, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`]).catch(() => '')).trim()
  if (!commit) throw new Error(`There is no branch or commit ${ref} on this computer.`)
  const maps = mapsOf(folder), at = path.join(maps, commit)
  let state = about(at, stateOf(at))
  if (!state.scannedAt && !state.scanning && !state.error) {
    // The last few are enough: each is a megabyte or so.
    const old = (existsSync(maps) ? readdirSync(maps, { withFileTypes: true }) : []).filter(e => e.isDirectory() && e.name !== 'now' && !stateOf(path.join(maps, e.name)).scanning).map(e => path.join(maps, e.name)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
    for (const dir of old.slice(KEEP - 1)) rmSync(dir, { recursive: true, force: true })
    await begin(at, { folder, name: path.basename(folder), commit, branch: ref, git: { root, inside: path.relative(root, folder).split(path.sep).join('/') } })
    state = about(at, stateOf(at))
  }
  // It is said once; asking again tries again.
  if (state.error) rmSync(at, { recursive: true, force: true })
  return { ...state, commit, map: state.scannedAt && !state.scanning ? body(at) : null }
}

/** The maps of a folder that is no longer linked. A scan of it that still runs sees its place go, and ends. */
export async function forgetMaps(folder) {
  const at = mapsOf(folder)
  for (let i = 0; i < 5; i++) { try { rmSync(at, { recursive: true, force: true }); if (!existsSync(at)) return } catch { /* it writes there now */ } await wait(200) }
}
