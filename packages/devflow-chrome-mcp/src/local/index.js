import { allowed, browse, link, unlink } from './folders.js'
import { branch, branches, diff, githubOf, rootOf, status, switchTo, worktree, worktrees } from './git.js'
import { apps, open } from './apps.js'
import { env } from './env.js'
import { sendHttp } from './http.js'
import { forgetMaps, map, mapAt, mapScan } from './map.js'
import * as runs from './runs.js'
import { sourceAuto, sourceEvery, sourceGone, sourceLink, sourceLinks, sourceRead, sourceSettle, sourceSkip, sourceStamps, sourceState, sourceUnlink, sourceWrite } from './sources.js'

/**
 * What DevFlow asks about project folders on this computer: { op: 'local.…', folder, … }. Each one is a fixed piece of
 * work in a folder the person linked (folders.js). None takes a command to run. Agents have no way here but one: the
 * extension's `code_map` asks for `map` and `mapScan`, which tell paths and names, never source.
 */

/** A linked folder, or a worktree of its repo: those are made from here, beside it. */
async function place(folder, at) {
  allowed(folder)
  if (!at || at === folder) return folder
  const root = await rootOf(folder)
  if (root && (await worktrees(root)).some(w => w.path === at && !w.gone)) return at
  throw new Error('That isn’t a worktree of this project.')
}

const ops = {
  browse: m => browse(m.path, m.files),
  async link(m) {
    const folder = link(m.path), seen = await status(folder).catch(() => ({ git: null }))
    return { folder, git: !!seen.git, github: seen.git ? githubOf(seen.git.remote) : null }
  },
  async unlink(m) { await Promise.all([runs.forget(m.folder), forgetMaps(m.folder)]); unlink(m.folder); return {} },
  status: m => status(allowed(m.folder)),
  diff: async m => diff(await place(m.folder, m.at)),
  apps: () => apps(),
  open: async m => open(await place(m.folder, m.at), m),
  branches: m => branches(allowed(m.folder)),
  switch: m => switchTo(allowed(m.folder), m.name),
  branch: m => branch(allowed(m.folder), m.name),
  worktree: m => worktree(allowed(m.folder), m.name),
  scripts: async m => ({ scripts: await runs.scripts(allowed(m.folder)) }),
  containers: m => runs.containers(allowed(m.folder)),
  start: m => runs.start(allowed(m.folder), m.dir, m.name),
  stop: m => runs.stop(allowed(m.folder), m.dir, m.name),
  log: m => runs.log(allowed(m.folder), m.dir, m.name, m.from),
  container: m => runs.container(allowed(m.folder), m.service, m.action),
  compose: m => runs.compose(allowed(m.folder), m.action),
  map: m => map(allowed(m.folder), m),
  mapScan: m => mapScan(allowed(m.folder)),
  mapAt: m => mapAt(allowed(m.folder), m.ref),
  env: m => env(allowed(m.folder)),
  http: m => sendHttp(m),
  containerLog: m => runs.containerLog(allowed(m.folder), m.service),
  // `link` is the id of the doc or folder that listens.
  sourceLink: m => sourceLink(m.link, m.path),
  sourceUnlink: m => sourceUnlink(m.link),
  sourceLinks: () => sourceLinks(),
  sourceSkip: m => sourceSkip(m.link, m.file, m.off),
  sourceEvery: m => sourceEvery(m.link, m.every),
  sourceAuto: m => sourceAuto(m.link, m.auto),
  sourceGone: m => sourceGone(m.link, m.gone),
  sourceStamps: m => sourceStamps(m.links),
  sourceState: m => sourceState(m.link),
  sourceRead: m => sourceRead(m.link, m.file, m.which),
  sourceWrite: m => sourceWrite(m.link, m.file, m.data, m.expect),
  sourceSettle: m => sourceSettle(m.link, m.files),
}

export const isLocal = message => typeof message?.op === 'string' && message.op.startsWith('local.')
export async function handleLocal(message) {
  const op = message.op.slice('local.'.length)
  if (!Object.hasOwn(ops, op)) throw new Error('The helper on this computer is older than DevFlow. Restart the browser, or run its installer again.')
  return ops[op](message)
}
