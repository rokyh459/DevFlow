import { db } from '../../database/db'
import { ENTITY_TYPES } from '../model/schemas'
import { GitHub, GitHubError, github, splitRepo, type RepoInfo } from '../github/client'
import { logBackup, logBackupFailed } from '../log/log'
import { getAuth } from '../session'
import { FORMAT_VERSION, parsePath } from './files'
import { syncBackup, type SyncResult } from './engine'
import { tracked } from './schedule'
import { currentWorkspace, databaseOf, DEFAULT_WORKSPACE } from '../workspace/scope'
import { backupIdOf, getWorkspace, identityOf, listWorkspaces, slugOf } from '../workspace/registry'

const BACKUP_NAME = 'devflow-backup'

/** What devflow.json in a backup repo says. `workspace` is missing in backups made before there were workspaces. */
export interface BackupMeta { app: 'devflow'; format: number; workspace?: { id: string; name: string; emoji?: string | null; image?: string | null; color?: string } }
/**
 * `fallback` for a repo that can't be read, but not when GitHub can't be reached or won't answer now: "no backup there"
 * would then be a guess, and a second backup repo made for it.
 */
const unlessDown = <T, F>(answer: Promise<T>, fallback: F) => answer.catch((e: unknown): F => {
  if (e instanceof GitHubError && ![0, 401, 429].includes(e.status) && e.status < 500 && !/hourly limit/.test(e.message)) return fallback
  throw e
})
const readMeta = async (client: GitHub, fullName: string, branch?: string): Promise<BackupMeta | null> => {
  const text = await unlessDown(client.getFile(splitRepo(fullName), 'devflow.json', branch), null)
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
  return await isOwn(client, fullName, branch, meta, workspace) ? 'backup' : null
}

/** The id the workspace being worked in has in its backup. */
const ownId = async () => { const ws = await getWorkspace(currentWorkspace()); return ws ? backupIdOf(ws) : currentWorkspace() }

/** Whose backup it is. One from before workspaces belongs to the first workspace. */
const ownerOf = (meta: BackupMeta) => meta.workspace?.id ?? DEFAULT_WORKSPACE

/**
 * Is it this workspace's backup? The first workspace has the same id on every account and computer, so for that one
 * the id isn't enough: with something here already, the two must have a record in common. Otherwise two people's, or
 * two accounts', work would be put together.
 */
async function isOwn(gh: GitHub, fullName: string, branch: string, meta: BackupMeta, workspace: string) {
  if (ownerOf(meta) !== workspace) return false
  if (workspace !== DEFAULT_WORKSPACE) return true
  const here = new Set<string>()
  for (const type of ENTITY_TYPES) for (const id of await db.entityTable(type).toCollection().primaryKeys()) here.add(`${type}:${id}`)
  if (!here.size) return true
  const head = await gh.getHead(splitRepo(fullName), branch)
  if (!head) return true
  const there = (await gh.getTree(splitRepo(fullName), head.treeSha)).map(e => parsePath(e.path)).filter(p => !!p?.canonical)
  return !there.length || there.some(p => here.has(`${p!.type}:${p!.stem}`))
}

/*
 * One repo can hold the backups of several workspaces, one to a branch: the first on the repo's default branch, as
 * always, and each that joins it later on a branch of its own, workspace/<name>. They never touch each other's files.
 */
export const WORKSPACE_BRANCH = 'workspace/'
/** A repo and branch as one string, for the sets below. */
const placeKey = (fullName: string, branch: string) => `${fullName}#${branch}`.toLowerCase()

/** The repos and branches the other workspaces on this computer back up to, so none is shared, not even an empty one. */
async function takenHere(workspace: string) {
  const taken = new Set<string>()
  for (const w of await listWorkspaces()) {
    if (w.id === workspace) continue
    const config = await databaseOf(w.id).backup.get('backup').catch(() => undefined)
    if (config) taken.add(placeKey(`${config.owner}/${config.repo}`, config.branch))
  }
  return taken
}

/** The DevFlow backups in a repo: its default branch's, then each workspace branch's. */
async function backupsIn(gh: GitHub, info: RepoInfo): Promise<{ branch: string; meta: BackupMeta }[]> {
  const branches: string[] = await unlessDown(gh.listBranches(splitRepo(info.fullName)), [])
  const look = [...new Set([info.defaultBranch, ...branches.filter(b => b.startsWith(WORKSPACE_BRANCH))])].filter(b => branches.includes(b))
  const found = await Promise.all(look.map(async branch => ({ branch, meta: await readMeta(gh, info.fullName, branch) })))
  return found.filter((f): f is { branch: string; meta: BackupMeta } => f.meta?.format === FORMAT_VERSION)
}

/** This workspace's own backup among those a repo holds. */
async function ownIn(gh: GitHub, fullName: string, held: { branch: string; meta: BackupMeta }[], workspace: string, taken: Set<string>) {
  for (const b of held) if (!taken.has(placeKey(fullName, b.branch)) && await isOwn(gh, fullName, b.branch, b.meta, workspace)) return b
  return null
}

/** The account's private repos named devflow-backup… that it can write to. */
async function backupCandidates(gh: GitHub) {
  const repos = (await gh.listRepos()).filter(r => r.private && r.fullName.split('/')[1].toLowerCase().startsWith(BACKUP_NAME))
  const infos = await Promise.all(repos.map(r => unlessDown(gh.getRepo(splitRepo(r.fullName)).then(info => info && { ...info, pushedAt: r.pushedAt }), null)))
  return infos.filter((i): i is RepoInfo & { pushedAt: string | null } => !!i && i.canPush && i.private)
}

/** The names this workspace's backup repo is looked for under, in turn. */
export function backupNames(workspace: { id: string; name: string }) {
  const base = workspace.id === DEFAULT_WORKSPACE ? BACKUP_NAME : `${BACKUP_NAME}-${slugOf(workspace.name)}`
  return Array.from({ length: 9 }, (_, i) => (i === 0 ? base : `${base}-${i + 1}`))
}

/** Point this workspace's backup at a repo and branch. Anything else than before starts from that branch's files. */
async function saveBackup(fullName: string, branch: string, found: 'new' | 'existing') {
  const account = (await getAuth())?.login ?? null
  await db.transaction('rw', db.backup, db.syncBase, async () => {
    const current = await db.backup.get('backup')
    // A new repo can have the name of one that was deleted: what was agreed with that one is gone with it.
    if (found === 'existing' && current && `${current.owner}/${current.repo}`.toLowerCase() === fullName.toLowerCase() && current.branch === branch) {
      await db.backup.update('backup', { account, lastError: null, paused: null })
      return
    }
    await db.syncBase.clear()
    await db.backup.put({ id: 'backup', ...splitRepo(fullName), branch, account, lastCommit: null, lastSyncAt: null, lastError: null, paused: null })
  })
}

/** Another account is signed in, and the backup stays where it is: that account can write to it too. */
export async function keepBackup(client?: GitHub) {
  const config = await db.backup.get('backup')
  if (!config) throw new Error('The backup isn’t set up yet.')
  const info = await pickedRepo(client ?? await github(), `${config.owner}/${config.repo}`)
  await saveBackup(`${config.owner}/${config.repo}`, config.branch, 'existing')
  return info.fullName
}
/** Can the signed-in account go on with the backup where it is? */
export const canKeepBackup = async (client?: GitHub) => {
  const config = await db.backup.get('backup')
  const info = config && await (client ?? await github()).getRepo(config)
  return !!info && info.canPush && info.private
}

/** A repo the person picked: there, writable by them, and private. */
async function pickedRepo(gh: GitHub, fullName: string) {
  const info = await gh.getRepo(splitRepo(fullName))
  if (!info) throw new Error(`${fullName} is gone, or your account can’t see it.`)
  if (!info.canPush) throw new Error(`Your account can’t write to ${info.fullName}.`)
  if (!info.private) throw new Error(`${info.fullName} is public. Make it private first: it holds your notes.`)
  return info
}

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

/** The account's backup of this workspace, on any branch of its repos named devflow-backup…, by the id in devflow.json. */
async function ownBackup(gh: GitHub, workspace: string, taken: Set<string>, login: string) {
  for (const info of await backupCandidates(gh)) {
    // Someone else's repo this account may write to holds their first workspace, not this one.
    if (workspace === DEFAULT_WORKSPACE && splitRepo(info.fullName).owner.toLowerCase() !== login.toLowerCase()) continue
    // A backup from before workspaces is found by its name, as before.
    for (const b of await backupsIn(gh, info)) {
      if (b.meta.workspace?.id !== workspace || taken.has(placeKey(info.fullName, b.branch))) continue
      if (await isOwn(gh, info.fullName, b.branch, b.meta, workspace)) return { fullName: info.fullName, branch: b.branch }
    }
  }
  return null
}

/** The account's DevFlow backup repos, and the workspaces each holds: to back up to one of them. `own`: this workspace's backup is there already. */
export async function backupRepos(client?: GitHub): Promise<{ fullName: string; defaultBranch: string; workspaces: string[]; own?: true }[]> {
  const gh = client ?? await github()
  const taken = await takenHere(currentWorkspace())
  const out = []
  for (const info of await backupCandidates(gh)) {
    const held = await backupsIn(gh, info)
    if (held.length) out.push({ fullName: info.fullName, defaultBranch: info.defaultBranch, workspaces: held.map(b => b.meta.workspace?.name ?? 'Personal'), ...(await ownIn(gh, info.fullName, held, await ownId(), taken) ? { own: true as const } : {}) })
  }
  return out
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

/** DevFlow backups on the signed-in account that no workspace here uses: to restore one as a workspace. */
export interface FoundBackup { fullName: string; branch: string; meta: BackupMeta; pushedAt: string | null }
/** What it is told apart by from every other workspace. */
export const identityOfBackup = (b: Pick<FoundBackup, 'fullName' | 'meta'>) => identityOf(ownerOf(b.meta), splitRepo(b.fullName).owner)
export async function findBackups(client?: GitHub): Promise<FoundBackup[]> {
  const gh = client ?? await github()
  const taken = await takenHere('')
  const here = new Set<string>()
  // The first workspace here, not backed up yet: a first workspace's backup may turn out to be its own.
  let unsettled = false
  for (const w of await listWorkspaces()) {
    const config = await databaseOf(w.id).backup.get('backup').catch(() => undefined)
    if (config || backupIdOf(w) !== DEFAULT_WORKSPACE) here.add(identityOf(backupIdOf(w), config?.account ?? config?.owner ?? ''))
    else unsettled = true
  }
  const out: FoundBackup[] = []
  for (const info of await backupCandidates(gh)) {
    for (const b of await backupsIn(gh, info)) {
      const found = { fullName: info.fullName, branch: b.branch, meta: b.meta, pushedAt: info.pushedAt }
      if (taken.has(placeKey(info.fullName, b.branch)) || here.has(identityOfBackup(found)) || (unsettled && ownerOf(b.meta) === DEFAULT_WORKSPACE)) continue
      out.push(found)
    }
  }
  return out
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

/** Back up the workspace being worked in, now. One at a time; a second call joins the first. Runs in the service worker. */
export function runBackup(): Promise<SyncResult> {
  const ws = currentWorkspace()
  if (isBackingUp(ws)) return runs.get(ws)!.run
  const told = (r: SyncResult) => { void logBackup(r); return r }, failed = (e: unknown) => { void logBackupFailed(e); throw e }
  const mine: Promise<SyncResult> = tracked(() => github().then(syncBackup)).then(told, failed).finally(() => { if (runs.get(ws)?.run === mine) runs.delete(ws) })
  runs.set(ws, { run: mine, since: Date.now() })
  return mine
}

/** Page side: ask the service worker to back up now. */
export async function requestBackup(workspace = currentWorkspace()): Promise<{ ok: true; result: SyncResult } | { ok: false; error: string }> {
  if (typeof chrome === 'undefined' || !chrome.runtime?.id) return { ok: false, error: 'Backup only runs in the extension.' }
  return chrome.runtime.sendMessage({ type: 'devflow:backup-now', workspace })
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
