import { DbError, send } from '../databases/client'
import type { DiffFile } from '../github/reads'
import type { GraphDocument } from '../../../code-map/src/graph/types'

/**
 * Project folders on this computer. A project needs no GitHub repo for this, and the folder needs no git: what git adds is
 * `git`, null without it. Requests go through the helper (packages/devflow-chrome-mcp/src/local), which works only in
 * folders that were linked here. Which folder a project has is kept in chrome.storage.local: on this computer only, never
 * in the backup, since another computer has it elsewhere.
 */

export interface LocalFile { path: string; previous?: string; status: 'new' | 'added' | 'modified' | 'removed' | 'renamed' | 'copied' | 'conflict'; staged: boolean }
export interface LocalCommit { sha: string; subject: string; author: string; at: string }
export interface Worktree { path: string; branch: string | null; head: string | null; main: boolean; /** Its folder was deleted. */ gone: boolean }
export interface LocalGit {
  root: string; branch: string | null; head: string | null; upstream: string | null; ahead: number; behind: number
  remote: string | null; /** owner/name, when origin is on GitHub. */ github: string | null; hasRemote: boolean; defaultBranch: string | null
  files: LocalFile[]; moreFiles: number; unpushed: LocalCommit[]; moreUnpushed: boolean; worktrees: Worktree[]
}
/** How a script's last run is, or ended. `lost`: it ended without a word, with the computer. */
export interface ScriptRun { running: boolean; startedAt: string; endedAt: string | null; code: number | null; stopped: boolean; error: string | null; lost: boolean; ports: number[] }
/** `dir`: its package's folder within the project, '' for the project's own. */
export interface ScriptRef { dir: string; name: string }
export interface LocalScript extends ScriptRef { package: string | null; command: string; manager: string; run: ScriptRun | null }
export interface LocalService { service: string | null; container: string | null; image: string | null; running: boolean; health: string | null; startedAt: string | null; code: number | null; ports: number[] }
export interface LocalCompose { file: string | null; services: LocalService[]; error?: string; /** Starting all of them, now or the last time. Left out by an older helper. */ up?: (ScriptRef & Omit<ScriptRun, 'ports'>) | null }
/** A folder with .env files: names of keys, never values. `extra`: in its .env and not in the example. */
export interface EnvPlace { dir: string; example: string | null; files: string[]; count: number; missing: string[]; extra: string[]; error?: string }
/** Names, by what writing does to them. `kept`: how many others the file has. */
export interface EnvWritten { added: string[]; changed: string[]; same: string[]; kept: number }
export interface FolderStatus { folder: string; git: LocalGit | null }
/** `remote`: not on this computer yet. `at`: the worktree that has it. */
export interface LocalBranch { name: string; date: string; remote: string | null; at: string | null }
export interface LocalApps { editors: { id: string; name: string }[]; terminals: { id: string; name: string }[] }
export interface Browsed { path: string; parent: string | null; git: boolean; folders: { name: string; path: string; git: boolean }[] }

/** How the reading of a folder's code goes. `read` of `total` files, once it knows how many. `error`: why the last one stopped; the map from before stays. */
export interface MapScan { scanning: boolean; error: string | null; read?: number; total?: number; scannedAt: string | null; /** Names the map: another one has another. */ stamp: string | null }
/** `map` is null while there is none, and when it is the one the page has. `stale`: files changed since. */
export interface LocalMap extends MapScan { stale: boolean; map: GraphDocument | null }

/** The browser goes on with the helper it started, also when DevFlow's files are newer by now. */
export const oldHelper = () => new DbError('The helper on this computer is older than DevFlow. Reload DevFlow on the browser’s extensions page, or restart the browser. If this stays, run the helper’s installer again.', 'old-helper')
/** A helper from before this answers that it doesn't know the request, or that it is the older one. */
export const ask = <T>(op: string, more: Record<string, unknown> = {}) => send<T>({ op: `local.${op}`, ...more }).catch(e => {
  if (e instanceof DbError && /Unknown database request|^The helper on this computer is older/.test(e.message)) throw oldHelper()
  throw e
}) as Promise<T>

export const local = {
  browse: (path?: string) => ask<Browsed>('browse', { path }),
  link: (path: string) => ask<{ folder: string; git: boolean; github: string | null }>('link', { path }),
  unlink: (folder: string) => ask('unlink', { folder }),
  status: (folder: string) => ask<FolderStatus>('status', { folder }),
  diff: (folder: string, at?: string) => ask<{ files: DiffFile[]; more: number }>('diff', { folder, at }),
  apps: () => ask<LocalApps>('apps'),
  open: (folder: string, kind: 'editor' | 'terminal', app?: string, at?: string, /** A file in it, for an editor. */ file?: string) => ask<{ app: string; name: string }>('open', { folder, kind, app, at, file }),
  branches: (folder: string) => ask<{ branches: LocalBranch[]; more: number }>('branches', { folder }).then(r => r.branches),
  switch: (folder: string, name: string) => ask<{ branch: string }>('switch', { folder, name }),
  branch: (folder: string, name: string) => ask<{ branch: string; made: boolean }>('branch', { folder, name }),
  scripts: (folder: string) => ask<{ scripts: LocalScript[] }>('scripts', { folder }).then(r => r.scripts),
  containers: (folder: string) => ask<LocalCompose>('containers', { folder }),
  start: (folder: string, s: ScriptRef) => ask<ScriptRun | null>('start', { folder, dir: s.dir, name: s.name }),
  stop: (folder: string, s: ScriptRef) => ask<ScriptRun | null>('stop', { folder, dir: s.dir, name: s.name }),
  /** `from`: where the last answer ended (`next`). */
  log: (folder: string, s: ScriptRef, from?: number) => ask<{ text: string; next: number; startedAt: string | null; running: boolean } & Partial<Pick<ScriptRun, 'code' | 'stopped' | 'lost'>>>('log', { folder, dir: s.dir, name: s.name, from }),
  container: (folder: string, service: string, action: 'start' | 'stop') => ask('container', { folder, service, action }),
  /** All of the Compose file's. `start` answers at once and goes on by itself: see `up`. */
  compose: (folder: string, action: 'start' | 'stop') => ask('compose', { folder, action }),
  containerLog: (folder: string, service: string) => ask<{ text: string; running: boolean; startedAt: string | null } & Partial<Pick<LocalService, 'code' | 'health'>>>('containerLog', { folder, service }),
  env: (folder: string) => ask<{ places: EnvPlace[] }>('env', { folder }),
  /** Puts values in a .env that git ignores; what else is in it stays. `look`: only says what it would do. A value never comes back. */
  envWrite: (folder: string, at: { dir: string; file: string; set: Record<string, string>; look?: boolean }) => ask<EnvWritten>('envWrite', { folder, ...at }),
  map: (folder: string, { have, quick }: { have?: string | null; quick?: boolean } = {}) => ask<LocalMap>('map', { folder, have: have ?? undefined, quick }),
  mapScan: (folder: string) => ask<LocalMap>('mapScan', { folder }),
  /** The same of another branch or commit, read from git: nothing in the folder changes. Asked again until it isn't scanning. */
  mapAt: (folder: string, ref: string) => ask<MapScan & { commit: string; map: GraphDocument | null }>('mapAt', { folder, ref }),
  worktree: (folder: string, name: string) => ask<{ path: string; branch: string; made: boolean }>('worktree', { folder, name }),
}

/* ── Which folder a project has ── */

export const FOLDERS_KEY = 'devflow_folders'
type Folders = Record<string, string>
export async function loadFolders(): Promise<Folders> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) return {}
  return ((await chrome.storage.local.get(FOLDERS_KEY))[FOLDERS_KEY] as Folders | undefined) ?? {}
}
const alone = <T>(work: () => Promise<T>): Promise<T> => (typeof navigator !== 'undefined' && navigator.locks ? navigator.locks.request(FOLDERS_KEY, work) as Promise<T> : work())

/** Gives a project its folder, in place of one it had. */
export async function linkFolder(projectId: string, path: string) {
  const linked = await local.link(path)
  await setFolder(projectId, linked.folder)
  return linked
}
/** Only takes the link away: nothing in the folder changes. */
export const unlinkFolder = (projectId: string) => setFolder(projectId, null)

const setFolder = (projectId: string, folder: string | null) => alone(async () => {
  const { [projectId]: old, ...rest } = await loadFolders()
  await chrome.storage.local.set({ [FOLDERS_KEY]: folder ? { ...rest, [projectId]: folder } : rest })
  // Two projects may share a folder: the helper forgets it with the last one.
  if (old && old !== folder && !Object.values(rest).includes(old)) await local.unlink(old).catch(() => {})
})

/** What a person calls a folder: its own name. */
export const folderName = (path: string) => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path
/** Whether the folder's GitHub repo is another one than the project's. False when either has none: that is fine. */
export const otherRepo = (repo: string | null | undefined, git: Pick<LocalGit, 'github'> | null | undefined) => !!repo && !!git?.github && repo.toLowerCase() !== git.github.toLowerCase()
