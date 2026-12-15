import { db } from '../../database/db'
import { GitHub, github, splitRepo } from '../github/client'
import { getAuth } from '../session'
import { FORMAT_VERSION } from './files'
import { syncBackup, type SyncResult } from './engine'

const BACKUP_NAME = 'devflow-backup'

/** Is this repo free to use: empty, or already a DevFlow backup of this format? */
async function usable(client: GitHub, fullName: string, branch: string) {
  const ref = splitRepo(fullName)
  if (!(await client.getHead(ref, branch))) return 'empty'
  const meta = await client.getFile(ref, 'devflow.json', branch).catch(() => null)
  try { return meta && JSON.parse(meta).app === 'devflow' && JSON.parse(meta).format === FORMAT_VERSION ? 'backup' : null } catch { return null }
}

/**
 * Find this account's backup repo, or create it. A repo that has the name but isn't a DevFlow backup is never
 * touched: the next name is tried instead.
 */
export async function setUpBackup(client?: GitHub): Promise<{ fullName: string; found: 'new' | 'existing' }> {
  const auth = await getAuth()
  if (!auth) throw new Error('Sign in with GitHub first.')
  const gh = client ?? await github()
  const save = async (fullName: string, branch: string, found: 'new' | 'existing') => {
    const current = await db.backup.get('backup')
    if (!current || `${current.owner}/${current.repo}` !== fullName) {
      await db.syncBase.clear()
      await db.backup.put({ id: 'backup', ...splitRepo(fullName), branch, lastCommit: null, lastSyncAt: null, lastError: null, paused: null })
    }
    return { fullName, found }
  }
  for (let n = 1; n <= 9; n++) {
    const name = n === 1 ? BACKUP_NAME : `${BACKUP_NAME}-${n}`
    const info = await gh.getRepo({ owner: auth.login, repo: name })
    if (!info) {
      const made = await gh.createRepo(name, { private: true, description: 'Backup of my DevFlow projects, tasks, notes and docs' })
      return save(made.fullName, made.defaultBranch, 'new')
    }
    const state = info.canPush ? await usable(gh, info.fullName, info.defaultBranch) : null
    // An empty repo someone made public isn't a place for private notes.
    if (state === 'backup' || (state === 'empty' && info.private)) return save(info.fullName, info.defaultBranch, state === 'backup' ? 'existing' : 'new')
  }
  throw new Error(`Every name from ${BACKUP_NAME} to ${BACKUP_NAME}-9 is taken by another repo.`)
}

let running: Promise<SyncResult> | null = null
export const isBackingUp = () => !!running

/** Back up now. One at a time; a second call joins the first. Runs in the service worker. */
export function runBackup(): Promise<SyncResult> {
  running ??= github().then(syncBackup).finally(() => { running = null })
  return running
}

/** Page side: ask the service worker to back up now. */
export async function requestBackup(): Promise<{ ok: true; result: SyncResult } | { ok: false; error: string }> {
  if (typeof chrome === 'undefined' || !chrome.runtime?.id) return { ok: false, error: 'Backup only runs in the extension.' }
  return chrome.runtime.sendMessage({ type: 'devflow:backup-now' })
}
export const backupState = (): Promise<{ running: boolean }> =>
  typeof chrome === 'undefined' || !chrome.runtime?.id ? Promise.resolve({ running: false })
    : chrome.runtime.sendMessage({ type: 'devflow:backup-state' }).catch(() => ({ running: false }))
