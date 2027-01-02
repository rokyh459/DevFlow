import { appendFileSync, cpSync, existsSync, readFileSync, renameSync, rmSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { findInstalledDevFlow, home } from './paths.js'

/**
 * DevFlow's build carries a copy of this helper in its `helper` folder. Each time Chrome starts the installed helper, it
 * takes that copy's place when it is another build of the same or a newer version, so the installer is run only once.
 * Only the folder of the very extension that started it counts, as the browser's own profile has it: nothing comes over
 * the wire. Run as a process of its own, before the helper loads any of the files this replaces.
 */
const read = file => { try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return null } }
const newer = (a, b) => { // -1, 0 or 1
  const [x, y] = [a, b].map(v => String(v).split('.').map(Number))
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0) ? 1 : -1
  return 0
}

/** Copy this package, with what it needs, over `to`. The old one stays until the new one is complete. */
export function replaceApp(from, to) {
  const next = `${to}.new-${process.pid}`, old = `${to}.old-${process.pid}`
  try {
    rmSync(next, { recursive: true, force: true })
    cpSync(from, next, { recursive: true })
    // Kept as `vendor` in the build: a folder called node_modules would be left out of git.
    if (existsSync(path.join(next, 'vendor'))) renameSync(path.join(next, 'vendor'), path.join(next, 'node_modules'))
    if (existsSync(to)) renameSync(to, old)
    try { renameSync(next, to) } catch (error) { if (existsSync(old) && !existsSync(to)) renameSync(old, to); throw error }
  } finally {
    for (const dir of [next, old]) if (existsSync(to)) rmSync(dir, { recursive: true, force: true })
  }
}

/** Whether the helper in `from` should take the place of the one in `app`: nothing there, or another build of the same or an older version. */
export function supersedes(from, app) {
  const a = read(path.join(from, 'package.json')), b = read(path.join(app, 'package.json'))
  if (!a || !b) return !!a
  const order = newer(a.version, b.version)
  return order > 0 || (order === 0 && read(path.join(from, 'build.json'))?.hash !== read(path.join(app, 'build.json'))?.hash)
}

/** The helper to change to, or null. */
export function findUpdate(origin, app, found = findInstalledDevFlow()) {
  const id = /^chrome-extension:\/\/([a-p]{32})\//.exec(origin ?? '')?.[1]
  const have = read(path.join(app, 'package.json'))
  if (!id || !have) return null
  let best = null
  for (const f of found) {
    if (f.id !== id || !f.folder) continue
    const dir = path.join(f.folder, 'helper'), pkg = read(path.join(dir, 'package.json'))
    if (pkg?.name !== have.name || !existsSync(path.join(dir, 'build.json')) || !supersedes(dir, app)) continue
    if (!best || newer(pkg.version, best.version) > 0) best = { dir, version: pkg.version }
  }
  return best
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const app = path.join(home(), 'app')
  const log = msg => { try { appendFileSync(path.join(home(), 'host.log'), `${new Date().toISOString()} ${msg}\n`) } catch { /* ignore */ } }
  try {
    const update = findUpdate(process.argv[2], app)
    if (update) { replaceApp(update.dir, app); log(`updated itself to ${update.version} from ${update.dir}`) }
  } catch (error) { log(`could not update itself: ${error.message}`) }
  try {
    // Loaded only now, so it is the new helper's, with the new helper's text.
    const { refreshSkills } = await import('./skill.js')
    for (const dir of refreshSkills()) log(`updated the skill in ${dir}`)
  } catch (error) { log(`could not update the skill: ${error.message}`) }
}
