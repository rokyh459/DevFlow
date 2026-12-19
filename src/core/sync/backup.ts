import { db } from '../../database/db'
import { GitHub, github, splitRepo } from '../github/client'
import { getAuth } from '../session'
import { FORMAT_VERSION } from './files'
import { syncBackup, type SyncResult } from './engine'
import { tracked } from './schedule'
import { currentWorkspace, databaseOf, DEFAULT_WORKSPACE } from '../workspace/scope'
import { getWorkspace, listWorkspaces, slugOf } from '../workspace/registry'

const BACKUP_NAME = 'devflow-backup'

/** What devflow.json in a backup repo says. `workspace` is missing in backups made before there were workspaces. */
export interface BackupMeta { app: 'devflow'; format: number; workspace?: { id: string; name: string; emoji?: string | null; image?: string | null; color?: string } }
const readMeta = async (client: GitHub, fullName: string, branch?: string): Promise<BackupMeta | null> => {
  const text = await client.getFile(splitRepo(fullName), 'devflow.json', branch).catch(() => null)
  try { const meta = text ? JSON.parse(text) : null; return meta?.app === 'devflow' ? meta : null } catch { return null }
}

/**
 * Can this workspace use this repo: empty, or its own backup? A backup of another workspace never is, and one from
 * before workspaces belongs to the first workspace.
 */
async function usable(client: GitHub, fullName: string, branch: string, workspace: string) {
  if (!(await client.getHead(splitRepo(fullName), branch))) return 'empty'
  const meta = await readMeta(client, fullName, branch)
  if (!meta || meta.format !== FORMAT_VERSION) return null
  const owner = meta.workspace?.id ?? DEFAULT_WORKSPACE
  return owner === workspace ? 'backup' : null
}

/** The repos the other workspaces on this computer back up to, so not even an empty one is shared. */
async function takenHere(workspace: string) {
  const taken = new Set<string>()
  for (const w of await listWorkspaces()) {
    if (w.id === workspace) continue
    const config = await databaseOf(w.id).backup.get('backup').catch(() => undefined)
    if (config) taken.add(`${config.owner}/${config.repo}`.toLowerCase())
  }
  return taken
}

/** The names this workspace's backup repo is looked for under, in turn. */
export function backupNames(workspace: { id: string; name: string }) {
  const base = workspace.id === DEFAULT_WORKSPACE ? BACKUP_NAME : `${BACKUP_NAME}-${slugOf(workspace.name)}`
  return Array.from({ length: 9 }, (_, i) => (i === 0 ? base : `${base}-${i + 1}`))
}

/**
 * Find this workspace's backup repo, or create it. A repo that has the name but isn't this workspace's backup is
 * never touched: the next name is tried instead. `repo` restores one picked by the person (`findBackups`).
 */
export async function setUpBackup(client?: GitHub, repo?: string): Promise<{ fullName: string; found: 'new' | 'existing' }> {
  const auth = await getAuth()
  if (!auth) throw new Error('Sign in with GitHub first.')
  const gh = client ?? await github()
  const workspace = currentWorkspace()
  const ws = (await getWorkspace(workspace)) ?? { id: workspace, name: 'Workspace' }
  const taken = await takenHere(workspace)
  const save = async (fullName: string, branch: string, found: 'new' | 'existing') => {
    const current = await db.backup.get('backup')
    if (!current || `${current.owner}/${current.repo}` !== fullName) {
      await db.syncBase.clear()
      await db.backup.put({ id: 'backup', ...splitRepo(fullName), branch, lastCommit: null, lastSyncAt: null, lastError: null, paused: null })
    }
    return { fullName, found }
  }
  if (repo) {
    const info = await gh.getRepo(splitRepo(repo))
    if (!info) throw new Error(`${repo} is gone, or your account can’t see it.`)
    if (taken.has(info.fullName.toLowerCase())) throw new Error(`${info.fullName} is already the backup of another workspace here.`)
    if (!info.canPush) throw new Error(`Your account can’t write to ${info.fullName}.`)
    if (!info.private) throw new Error(`${info.fullName} is public. Make it private first: it holds your notes.`)
    const meta = await readMeta(gh, info.fullName, info.defaultBranch)
    if (!meta || meta.format !== FORMAT_VERSION) throw new Error(`${info.fullName} isn’t a DevFlow backup this version can read.`)
    return save(info.fullName, info.defaultBranch, 'existing')
  }
  // Its own backup first, whatever it is called now: a renamed workspace's repo was renamed with it.
  const mine = await ownBackup(gh, workspace, taken)
  if (mine) return save(mine.fullName, mine.defaultBranch, 'existing')
  for (const name of backupNames(ws)) {
    if (taken.has(`${auth.login}/${name}`.toLowerCase())) continue
    const info = await gh.getRepo({ owner: auth.login, repo: name })
    if (!info) {
      const made = await gh.createRepo(name, { private: true, description: `Backup of my DevFlow projects, tasks, notes and docs${workspace === DEFAULT_WORKSPACE ? '' : ` (${ws.name})`}` })
      return save(made.fullName, made.defaultBranch, 'new')
    }
    const state = info.canPush ? await usable(gh, info.fullName, info.defaultBranch, workspace) : null
    // An empty repo someone made public isn't a place for private notes.
    if (state === 'backup' || (state === 'empty' && info.private)) return save(info.fullName, info.defaultBranch, state === 'backup' ? 'existing' : 'new')
  }
  const names = backupNames(ws)
  throw new Error(`Every name from ${names[0]} to ${names.at(-1)} is taken by another repo.`)
}

/** The account's backup of this workspace, among its repos named devflow-backup…, by the id in devflow.json. */
async function ownBackup(gh: GitHub, workspace: string, taken: Set<string>) {
  const repos = (await gh.listRepos().catch(() => [])).filter(r => r.fullName.split('/')[1].toLowerCase().startsWith(BACKUP_NAME) && !taken.has(r.fullName.toLowerCase()))
  for (const r of repos) {
    const info = await gh.getRepo(splitRepo(r.fullName))
    if (!info?.canPush || !info.private) continue
    const meta = await readMeta(gh, info.fullName, info.defaultBranch)
    // A backup from before workspaces is found by its name, as before.
    if (meta?.format === FORMAT_VERSION && meta.workspace?.id === workspace) return info
  }
  return null
}

/** DevFlow backups on the signed-in account that no workspace here uses: to restore one as a workspace. */
export async function findBackups(client?: GitHub): Promise<{ fullName: string; meta: BackupMeta; pushedAt: string | null }[]> {
  const gh = client ?? await github()
  const taken = await takenHere('')
  const here = new Set((await listWorkspaces()).map(w => w.id))
  const repos = (await gh.listRepos()).filter(r => r.private && r.fullName.split('/')[1].startsWith(BACKUP_NAME) && !taken.has(r.fullName.toLowerCase()))
  const found = await Promise.all(repos.map(async r => ({ fullName: r.fullName, pushedAt: r.pushedAt, meta: await readMeta(gh, r.fullName) })))
  return found.filter((f): f is typeof f & { meta: BackupMeta } => !!f.meta && f.meta.format === FORMAT_VERSION && !here.has(f.meta.workspace?.id ?? DEFAULT_WORKSPACE))
}

/**
 * The workspace was renamed: its backup repo follows, as devflow-backup-<name>. Nothing happens to a repo of another
 * account or one already named so; a name that is taken leaves the repo as it is and says so.
 */
export async function renameBackupRepo(client?: GitHub): Promise<{ renamed: string | null; error?: string }> {
  const config = await db.backup.get('backup')
  const auth = await getAuth()
  const ws = await getWorkspace(currentWorkspace())
  if (!config || !auth || !ws || config.owner.toLowerCase() !== auth.login.toLowerCase()) return { renamed: null }
  const wanted = `${BACKUP_NAME}-${slugOf(ws.name)}`
  if (config.repo === wanted) return { renamed: null }
  const gh = client ?? await github()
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

/** Back up the workspace being worked in, now. One at a time; a second call joins the first. Runs in the service worker. */
export function runBackup(): Promise<SyncResult> {
  const ws = currentWorkspace()
  if (isBackingUp(ws)) return runs.get(ws)!.run
  const mine: Promise<SyncResult> = tracked(() => github().then(syncBackup)).finally(() => { if (runs.get(ws)?.run === mine) runs.delete(ws) })
  runs.set(ws, { run: mine, since: Date.now() })
  return mine
}

/** Page side: ask the service worker to back up now. */
export async function requestBackup(): Promise<{ ok: true; result: SyncResult } | { ok: false; error: string }> {
  if (typeof chrome === 'undefined' || !chrome.runtime?.id) return { ok: false, error: 'Backup only runs in the extension.' }
  return chrome.runtime.sendMessage({ type: 'devflow:backup-now', workspace: currentWorkspace() })
}
export interface BackupState {
  running: boolean
  /** Changes made here aren't in the backup yet. */
  waiting: boolean
  /** When the next backup is due; null while that isn't known. */
  nextAt: number | null
}
const IDLE: BackupState = { running: false, waiting: false, nextAt: null }
export const backupState = (): Promise<BackupState> =>
  typeof chrome === 'undefined' || !chrome.runtime?.id ? Promise.resolve(IDLE)
    : chrome.runtime.sendMessage({ type: 'devflow:backup-state', workspace: currentWorkspace() }).then((r: BackupState) => r ?? IDLE, () => IDLE)
