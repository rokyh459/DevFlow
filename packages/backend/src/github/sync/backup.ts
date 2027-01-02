import { db } from '@devflow/core/database/db'
import { GitHub } from '@devflow/core/github/client'
import { splitRepo } from '@devflow/core/github/types'
import { github } from '@devflow/core/github/token'
import { logBackup, logBackupFailed } from '@devflow/core/log/log'
import { getAuth } from '@devflow/core/session'
import type { SyncResult } from '@devflow/core/backend'
import { syncBackup } from './engine'
import { DeletedElsewhere, leave } from './everywhere'
import { tracked } from './schedule'
import { currentWorkspace, DEFAULT_WORKSPACE } from '@devflow/core/workspace/scope'
import { getWorkspace, slugOf } from '@devflow/core/workspace/registry'
import { takenHere, ownBackup, ownId, backupNames, placeKey, usable, pickedRepo, backupsIn, ownIn, WORKSPACE_BRANCH, BACKUP_NAME } from './findBackups'
import { saveBackup } from './keepBackup'

/**
 * Find this workspace's backup repo, or create it. A repo that has the name but isn't this workspace's backup is
 * never touched: the next name is tried instead. One picked by the person is brought in by `bringIn` (bring.ts).
 */
export async function setUpBackup(client?: GitHub): Promise<{ fullName: string; branch: string; found: 'new' | 'existing' }> {
  const auth = await getAuth()
  if (!auth) throw new Error('Sign in with GitHub first.')
  const gh = client ?? await github()
  const workspace = currentWorkspace()
  const ws = (await getWorkspace(workspace)) ?? { id: workspace, name: 'Workspace' }
  const taken = await takenHere(workspace)
  const save = async (fullName: string, branch: string, found: 'new' | 'existing') => { await saveBackup(fullName, branch, found); return { fullName, branch, found } }
  // Its own backup first, whatever it is called now: a renamed workspace's repo was renamed with it.
  const mine = await ownBackup(gh, await ownId(), taken, auth.login)
  if (mine) return save(mine.fullName, mine.branch, 'existing')
  for (const name of backupNames(ws)) {
    const info = await gh.getRepo({ owner: auth.login, repo: name })
    if (!info) return save(...await newRepo(gh, name, ws), 'new')
    if (taken.has(placeKey(info.fullName, info.defaultBranch))) continue
    const state = info.canPush ? await usable(gh, info.fullName, info.defaultBranch, await ownId()) : null
    // An empty repo someone made public isn't a place for private notes.
    if (state === 'backup' || (state === 'empty' && info.private)) return save(info.fullName, info.defaultBranch, state === 'backup' ? 'existing' : 'new')
  }
  const names = backupNames(ws)
  throw new Error(`Every name from ${names[0]} to ${names.at(-1)} is taken by another repo.`)
}

const newRepo = async (gh: GitHub, name: string, ws: { id: string; name: string }): Promise<[string, string]> => {
  const made = await gh.createRepo(name, { private: true, description: `Backup of my DevFlow projects, tasks, notes and docs${ws.id === DEFAULT_WORKSPACE ? '' : ` (${ws.name})`}` })
  return [made.fullName, made.defaultBranch]
}

/**
 * Back this workspace up to a repo another workspace may already use, on a branch of its own, so nothing of theirs
 * changes. Its own backup there, or an empty repo, is used as it is.
 */
export async function joinBackup(fullName: string, client?: GitHub): Promise<{ fullName: string; branch: string; found: 'new' | 'existing' }> {
  const gh = client ?? await github()
  const workspace = currentWorkspace()
  const ws = (await getWorkspace(workspace)) ?? { id: workspace, name: 'Workspace' }
  const info = await pickedRepo(gh, fullName)
  const taken = await takenHere(workspace)
  const held = await backupsIn(gh, info)
  const own = await ownIn(gh, info.fullName, held, await ownId(), taken)
  if (own) { await saveBackup(info.fullName, own.branch, 'existing'); return { fullName: info.fullName, branch: own.branch, found: 'existing' } }
  const branches = await gh.listBranches(splitRepo(info.fullName))
  if (!branches.length && !taken.has(placeKey(info.fullName, info.defaultBranch))) {
    await saveBackup(info.fullName, info.defaultBranch, 'new')
    return { fullName: info.fullName, branch: info.defaultBranch, found: 'new' }
  }
  // A branch name no one has: the first backup makes it.
  const base = `${WORKSPACE_BRANCH}${slugOf(ws.name) || workspace}`
  for (let n = 1; n < 100; n++) {
    const branch = n === 1 ? base : `${base}-${n}`
    if (branches.includes(branch) || taken.has(placeKey(info.fullName, branch))) continue
    await saveBackup(info.fullName, branch, 'new')
    return { fullName: info.fullName, branch, found: 'new' }
  }
  throw new Error(`${info.fullName} has no free branch for ${ws.name}.`)
}

/** Back this workspace up to a new private repo of its own, under the first free name. */
export async function newBackupRepo(client?: GitHub): Promise<{ fullName: string; branch: string; found: 'new' }> {
  const auth = await getAuth()
  if (!auth) throw new Error('Sign in with GitHub first.')
  const gh = client ?? await github()
  const workspace = currentWorkspace()
  const ws = (await getWorkspace(workspace)) ?? { id: workspace, name: 'Workspace' }
  for (const name of backupNames(ws)) {
    if (await gh.getRepo({ owner: auth.login, repo: name })) continue
    const [fullName, branch] = await newRepo(gh, name, ws)
    await saveBackup(fullName, branch, 'new')
    return { fullName, branch, found: 'new' }
  }
  const names = backupNames(ws)
  throw new Error(`Every name from ${names[0]} to ${names.at(-1)} is taken by another repo.`)
}

/**
 * The workspace was renamed: its backup repo follows, as devflow-backup-<name>. Nothing happens to a repo of another
 * account, one already named so, or one it shares with other workspaces; a name that is taken leaves the repo as it
 * is and says so.
 */
export async function renameBackupRepo(client?: GitHub): Promise<{ renamed: string | null; error?: string }> {
  const config = await db.backup.get('backup')
  const auth = await getAuth()
  const ws = await getWorkspace(currentWorkspace())
  if (!config || !auth || !ws || config.owner.toLowerCase() !== auth.login.toLowerCase()) return { renamed: null }
  const wanted = `${BACKUP_NAME}-${slugOf(ws.name)}`
  if (config.repo === wanted) return { renamed: null }
  const gh = client ?? await github()
  // Shared: the repo isn't this workspace's alone to rename.
  if (config.branch.startsWith(WORKSPACE_BRANCH) || (await gh.listBranches(config).catch((): string[] => [])).some(b => b.startsWith(WORKSPACE_BRANCH))) return { renamed: null }
  if (await gh.getRepo({ owner: config.owner, repo: wanted })) return { renamed: null, error: `${config.owner}/${wanted} already exists, so the backup repo keeps its name.` }
  try {
    const info = await gh.renameRepo(config, wanted)
    await db.backup.update('backup', splitRepo(info.fullName))
    return { renamed: info.fullName }
  } catch (e) {
    return { renamed: null, error: `GitHub didn’t rename the backup repo: ${(e as Error).message}` }
  }
}

/** Per workspace: the backup running now, and since when. */
const runs = new Map<string, { run: Promise<SyncResult>; since: number }>()
/** Longer than any backup takes: one that runs this long is stuck, and mustn't hold up those after it. */
const STUCK_MS = 30 * 60_000
export const isBackingUp = (ws = currentWorkspace()) => { const r = runs.get(ws); return !!r && Date.now() - r.since < STUCK_MS }

/** Back up the workspace being worked in, now. One at a time; a second call joins the first. Runs in the service worker. `quick`: see syncBackup. */
export function runBackup(quick = false): Promise<SyncResult> {
  const ws = currentWorkspace()
  if (isBackingUp(ws)) return runs.get(ws)!.run
  const told = (r: SyncResult) => { void logBackup(r); return r }
  const failed = async (e: unknown): Promise<SyncResult> => {
    if (!(e instanceof DeletedElsewhere)) { void logBackupFailed(e); throw e }
    await leave(ws, e.next)
    return { pulled: 0, pushed: 0, conflicts: 0, rejected: 0 }
  }
  const mine: Promise<SyncResult> = tracked(() => github().then(client => syncBackup(client, { quick }))).then(told, failed).finally(() => { if (runs.get(ws)?.run === mine) runs.delete(ws) })
  runs.set(ws, { run: mine, since: Date.now() })
  return mine
}
