import { db } from '@devflow/core/database/db'
import { ENTITY_TYPES } from '@devflow/core/model/schemas'
import { GitHub } from '@devflow/core/github/client'
import { GitHubError, splitRepo, type RepoInfo } from '@devflow/core/github/types'
import { github } from '@devflow/core/github/token'
import { FORMAT_VERSION, parsePath } from '@devflow/core/sync/files'
import { currentWorkspace, databaseOf, DEFAULT_WORKSPACE } from '@devflow/core/workspace/scope'
import { backupIdOf, getWorkspace, identityOf, listWorkspaces, slugOf } from '@devflow/core/workspace/registry'

export const BACKUP_NAME = 'devflow-backup'

/** What devflow.json in a backup repo says. `workspace` is missing in backups made before there were workspaces. */
export interface BackupMeta {
  app: 'devflow'; format: number
  workspace?: { id: string; name: string; emoji?: string | null; image?: string | null; color?: string }
  /** It was deleted on every computer (everywhere.ts): no one restores it or backs up to it. */
  deleted?: { at: string; next?: string }
}
/**
 * `fallback` for a repo that can't be read, but not when GitHub can't be reached or won't answer now: "no backup there"
 * would then be a guess, and a second backup repo made for it.
 */
const unlessDown = <T, F>(answer: Promise<T>, fallback: F) => answer.catch((e: unknown): F => {
  if (e instanceof GitHubError && ![0, 401, 429].includes(e.status) && e.status < 500 && !/hourly limit/.test(e.message)) return fallback
  throw e
})
export const readMeta = async (client: GitHub, fullName: string, branch?: string): Promise<BackupMeta | null> => {
  const text = await unlessDown(client.getFile(splitRepo(fullName), 'devflow.json', branch), null)
  try { const meta = text ? JSON.parse(text) : null; return meta?.app === 'devflow' ? meta : null } catch { return null }
}

/**
 * Can this workspace use this repo: empty, or its own backup? A backup of another workspace never is, and one from
 * before workspaces belongs to the first workspace.
 */
export async function usable(client: GitHub, fullName: string, branch: string, workspace: string) {
  if (!(await client.getHead(splitRepo(fullName), branch))) return 'empty'
  const meta = await readMeta(client, fullName, branch)
  if (!meta || meta.format !== FORMAT_VERSION || meta.deleted) return null
  return await isOwn(client, fullName, branch, meta, workspace) ? 'backup' : null
}

/** The id the workspace being worked in has in its backup. */
export const ownId = async () => { const ws = await getWorkspace(currentWorkspace()); return ws ? backupIdOf(ws) : currentWorkspace() }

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
export const placeKey = (fullName: string, branch: string) => `${fullName}#${branch}`.toLowerCase()

/** The repos and branches the other workspaces on this computer back up to, so none is shared, not even an empty one. */
export async function takenHere(workspace: string) {
  const taken = new Set<string>()
  for (const w of await listWorkspaces()) {
    if (w.id === workspace) continue
    const config = await databaseOf(w.id).backup.get('backup').catch(() => undefined)
    if (config) taken.add(placeKey(`${config.owner}/${config.repo}`, config.branch))
  }
  return taken
}

/** The DevFlow backups in a repo: its default branch's, then each workspace branch's. */
export async function backupsIn(gh: GitHub, info: RepoInfo): Promise<{ branch: string; meta: BackupMeta }[]> {
  const branches: string[] = await unlessDown(gh.listBranches(splitRepo(info.fullName)), [])
  const look = [...new Set([info.defaultBranch, ...branches.filter(b => b.startsWith(WORKSPACE_BRANCH))])].filter(b => branches.includes(b))
  const found = await Promise.all(look.map(async branch => ({ branch, meta: await readMeta(gh, info.fullName, branch) })))
  return found.filter((f): f is { branch: string; meta: BackupMeta } => f.meta?.format === FORMAT_VERSION && !f.meta.deleted)
}

/** This workspace's own backup among those a repo holds. */
export async function ownIn(gh: GitHub, fullName: string, held: { branch: string; meta: BackupMeta }[], workspace: string, taken: Set<string>) {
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

/** A repo the person picked: there, writable by them, and private. */
export async function pickedRepo(gh: GitHub, fullName: string) {
  const info = await gh.getRepo(splitRepo(fullName))
  if (!info) throw new Error(`${fullName} is gone, or your account can’t see it.`)
  if (!info.canPush) throw new Error(`Your account can’t write to ${info.fullName}.`)
  if (!info.private) throw new Error(`${info.fullName} is public. Make it private first: it holds your notes.`)
  return info
}

/** The account's backup of this workspace, on any branch of its repos named devflow-backup…, by the id in devflow.json. */
export async function ownBackup(gh: GitHub, workspace: string, taken: Set<string>, login: string) {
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
