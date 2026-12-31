import { DevFlowDB, db, useDatabase } from '../database/db'

/*
 * Which workspace this code is working in. A page works in one, the active one, chosen before it renders. The
 * service worker works in all of them: `withWorkspace` runs one piece of work at a time in a workspace, with that
 * workspace's database and per-workspace keys, and puts the active one back after.
 *
 * The first workspace ("Personal" until renamed) is `default`: it keeps the database and the keys DevFlow had before
 * there were workspaces, so nothing had to move.
 */

export const DEFAULT_WORKSPACE = 'default'

let current = DEFAULT_WORKSPACE
export const currentWorkspace = () => current

/** A key in chrome.storage that each workspace has its own of. */
export const wsKey = (key: string, id = current) => (id === DEFAULT_WORKSPACE ? key : `${key}@${id}`)
/** The workspace a per-workspace key belongs to, or null for a key that isn't one. */
export const keyWorkspace = (key: string, base: string) =>
  key === base ? DEFAULT_WORKSPACE : key.startsWith(`${base}@`) ? key.slice(base.length + 1) : null

export const databaseName = (id: string) => (id === DEFAULT_WORKSPACE ? 'devflow-v3' : `devflow-ws-${id}`)

const databases = new Map<string, DevFlowDB>()
/** The database of a workspace, opened once and kept. */
export function databaseOf(id: string): DevFlowDB {
  if (id === current) return db
  let found = databases.get(id)
  if (!found) databases.set(id, (found = new DevFlowDB(databaseName(id))))
  return found
}

/** Pages: work in this workspace from now on. Called once, before anything reads the database. */
export function enterWorkspace(id: string) {
  if (id === current) return
  databases.set(current, db)
  const next = databaseOf(id)
  current = id
  useDatabase(next)
}

/** The service worker: a workspace deleted in a page. Its database must not be opened again, which would make it anew. */
export function forgetDatabase(id: string) {
  databases.get(id)?.close()
  databases.delete(id)
}

/** Forget a workspace's database here: it is being deleted. */
export async function dropDatabase(id: string) {
  const open = databases.get(id)
  databases.delete(id)
  open?.close()
  await new DevFlowDB(databaseName(id)).delete()
}

/* ── The service worker: one workspace at a time ── */

/*
 * The active ("home") workspace's work runs as it comes, many at once, as before there were workspaces. Work for
 * another workspace waits until no home work runs, puts that workspace in place, runs alone, and puts home back.
 * Home work that comes in meanwhile waits behind it. Call `withWorkspace` only where work starts (a message, an
 * alarm, a timer), never from inside such work: work for home that waits behind work that waits for it never ends.
 * Await all that such work starts, or it goes on in another workspace's database; what may follow later, start with `later()` (each.ts).
 */

const noop = () => {}
let queue: Promise<unknown> = Promise.resolve()
/** Another workspace is in place. */
let swapped: string | null = null
/** Pieces of work for other workspaces that wait or run. */
let others = 0
let homeRunning = 0
let idle: (() => void)[] = []
/** The active workspace: the one to come back to after each piece of work. */
let home = DEFAULT_WORKSPACE
export const homeWorkspace = () => home

async function runHome<T>(fn: () => Promise<T>): Promise<T> {
  homeRunning++
  try { return await fn() } finally {
    if (--homeRunning === 0) { const waiting = idle; idle = []; waiting.forEach(f => f()) }
  }
}
const homeIdle = () => (homeRunning === 0 ? Promise.resolve() : new Promise<void>(r => idle.push(r)))

/** Alone: after the home work running now, before the home work that comes after. */
function alone<T>(fn: () => Promise<T>): Promise<T> {
  others++
  const run = queue.then(async () => {
    await homeIdle()
    try { return await fn() } finally { others-- }
  })
  queue = run.catch(noop)
  return run
}

/** Run `fn` in a workspace: with its database in place and its keys read. */
export function withWorkspace<T>(id: string, fn: () => Promise<T>): Promise<T> {
  if (swapped === id) return fn()
  if (id === home) {
    if (swapped === null && others === 0) return runHome(fn)
    const run = queue.then(() => runHome(fn))
    queue = run.catch(noop)
    return run
  }
  return alone(async () => {
    swapped = id
    enterWorkspace(id)
    try { return await fn() } finally {
      swapped = null
      enterWorkspace(home)
    }
  })
}

/** Before any work: the workspace this page, or the worker, starts in. */
export function startIn(id: string) {
  home = id
  enterWorkspace(id)
}

/** The service worker: another workspace became the active one. */
export const setHomeWorkspace = (id: string) => (id === home ? Promise.resolve() : alone(async () => { home = id; enterWorkspace(id) }))
