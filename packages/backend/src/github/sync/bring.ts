import { github, githubWith } from '@devflow/core/github/token'
import { splitRepo } from '@devflow/core/github/types'
import { AUTH_KEY, authSharedWith, BRING_IN_KEY, getAuth, getLocal, setAuth, setLocal, type GitHubAuth } from '@devflow/core/session'
import { createWorkspace, deleteWorkspace, forgetRemoved, getWorkspace, listWorkspaces, removedHere, updateWorkspace, type Workspace } from '@devflow/core/workspace/registry'
import { currentWorkspace, databaseOf, DEFAULT_WORKSPACE, wsKey } from '@devflow/core/workspace/scope'
import { requestBackup } from '../../shared/request'
import { findBackups, identityOfBackup, type FoundBackup } from './findBackups'

/*
 * Workspaces that are backed up on GitHub but aren't on this computer: made on another one, or another account's.
 * Each comes in as a workspace of its own, with the backup it has and the sign-in of the account it is on.
 */

/** Whose sign-in they get: one a workspace here has already, or a new one. */
export type Account = { from: string } | { auth: GitHubAuth }

/** The workspace here that is signed in to this account itself, if any. */
async function signedInAs(login: string) {
  for (const w of await listWorkspaces()) if ((await getAuth(w.id))?.login.toLowerCase() === login.toLowerCase()) return w.id
  return null
}

export const clientFor = (account: Account) => ('from' in account ? github(account.from) : Promise.resolve(githubWith(account.auth.token)))

export const nameOf = (b: FoundBackup) => b.meta.workspace?.name ?? 'Personal'

/** Two repos can hold the same workspace, one left behind when it moved: only the one written to last. */
export function newestOf(found: FoundBackup[]) {
  const newest = new Map<string, FoundBackup>()
  for (const b of found) {
    const other = newest.get(identityOfBackup(b))
    if (!other || (b.pushedAt ?? '') > (other.pushedAt ?? '')) newest.set(identityOfBackup(b), b)
  }
  return [...newest.values()]
}

/** Add these backups as workspaces here. What is in them comes with their first backup run (`fill`). */
export async function bringIn(found: FoundBackup[], account: Account): Promise<Workspace[]> {
  const login = 'auth' in account ? account.auth.login : (await getAuth(account.from))?.login
  if (!login) throw new Error('Sign in with GitHub first.')
  // One sign-in for an account, however many workspaces use it: a renewal in one would end the others'.
  let from = 'from' in account ? account.from : await signedInAs(login)
  if ('auth' in account && from) await setAuth(account.auth, from)
  const added: Workspace[] = []
  for (const b of found) {
    const meta = b.meta.workspace ?? { id: DEFAULT_WORKSPACE, name: 'Personal' }
    const list = await listWorkspaces()
    const names = new Set(list.map(w => w.name.toLowerCase()))
    const { owner, repo } = splitRepo(b.fullName)
    let name = meta.name
    for (let n = 1; names.has(name.toLowerCase()); n++) name = `${meta.name} (${owner}${n > 1 ? ` ${n}` : ''})`.slice(-60)
    const ws = await createWorkspace({
      ...(meta.id === DEFAULT_WORKSPACE && list.some(w => w.id === DEFAULT_WORKSPACE) ? { backupId: meta.id } : { id: meta.id }),
      name, logo: { emoji: meta.emoji ?? null, image: meta.image ?? null }, color: meta.color,
    })
    try {
      await databaseOf(ws.id).backup.put({ id: 'backup', owner, repo, branch: b.branch, account: login, lastCommit: null, lastSyncAt: null, lastError: null, paused: null })
      if (from) await setLocal(wsKey(AUTH_KEY, ws.id), { sameAs: await authSharedWith(from) ?? from })
      else if ('auth' in account) { await setLocal(wsKey(AUTH_KEY, ws.id), account.auth); from = ws.id }
    } catch (e) { await deleteWorkspace(ws.id).catch(() => {}); throw e }
    await forgetRemoved(identityOfBackup(b))
    added.push(ws)
  }
  return added
}

/** Fetch what is in them, one after another. Those that couldn't be are tried again by the timer; this says why. */
export async function fill(added: Workspace[], say: (ws: Workspace, n: number) => void = () => {}): Promise<string | null> {
  let problem: string | null = null
  for (const [i, ws] of added.entries()) {
    say(ws, i + 1)
    const r = await requestBackup(ws.id).catch(e => ({ ok: false as const, error: (e as Error).message }))
    if (!r?.ok) problem ??= `${ws.name}: ${r?.error ?? 'the backup didn’t answer.'}`
  }
  return problem
}

/** Restore a backup in place of a workspace that has just been made, is still empty, and is signed in to its account. */
export async function restoreInstead(empty: string, b: FoundBackup) {
  const was = await getWorkspace(empty)
  // The name goes with the workspace it belongs to.
  if (was?.name.toLowerCase() === nameOf(b).toLowerCase()) await updateWorkspace(empty, { name: `${was.name.slice(0, 50)} (empty)` })
  let ws: Workspace
  try { [ws] = await bringIn([b], { from: empty }) } catch (e) {
    if (was) await updateWorkspace(empty, { name: was.name }).catch(() => {})
    throw e
  }
  void fill([ws])
  await deleteWorkspace(empty, ws.id)
}

const alone = <T>(run: () => Promise<T>): Promise<T> =>
  typeof navigator !== 'undefined' && navigator.locks ? navigator.locks.request('devflow-bring-in', run) as Promise<T> : run()

/**
 * After signing in: the account's other workspaces come in too. Only those in its own repos, and not one that was
 * deleted here; both can still be connected by hand. When GitHub can't be asked it is tried again at the next start.
 */
export const bringInOthers = (): Promise<Workspace[]> => alone(async () => {
  const key = wsKey(BRING_IN_KEY)
  if (!(await getLocal(key, false))) return []
  const login = (await getAuth())?.login.toLowerCase()
  if (!login) return []
  const removed = new Set(await removedHere())
  const found = (await findBackups()).filter(b => splitRepo(b.fullName).owner.toLowerCase() === login && !removed.has(identityOfBackup(b)))
  const added = await bringIn(newestOf(found), { from: currentWorkspace() })
  await setLocal(key, null)
  return added
})
