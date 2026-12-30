import { db, getKV, setKV } from './database/db'
import { logSignIn } from './log/log'
import { handOverAuth } from './workspace/registry'
import { currentWorkspace, wsKey } from './workspace/scope'

/** Per-device state. The GitHub token never leaves this device and is never backed up. */

const hasChromeStorage = () => typeof chrome !== 'undefined' && !!chrome.storage?.local

export async function getLocal<T>(key: string, fallback: T): Promise<T> {
  if (hasChromeStorage()) {
    const got = await chrome.storage.local.get(key)
    return (got[key] as T) ?? fallback
  }
  return getKV(`local:${key}`, fallback)
}

export async function setLocal(key: string, value: unknown) {
  if (hasChromeStorage()) {
    if (value === undefined || value === null) await chrome.storage.local.remove(key)
    else await chrome.storage.local.set({ [key]: value })
    return
  }
  if (value === undefined || value === null) await db.kv.delete(`local:${key}`)
  else await setKV(`local:${key}`, value)
}

export interface GitHubAuth {
  token: string
  login: string
  name: string | null
  avatarUrl: string | null
  /** How the token was obtained, for the right advice when it stops working. */
  method: 'oauth' | 'token'
  /** Signed in with a code: the token lasts 8 hours and is renewed with this one, which works once. */
  refreshToken?: string
  expiresAt?: number
  /** What GitHub says the token may do (its X-OAuth-Scopes). Missing: not known yet, or a fine-grained token, which says nothing. */
  scopes?: string[]
}

/**
 * Per workspace: `wsKey(AUTH_KEY)` is the one of the workspace being worked in. A workspace that uses another one's
 * GitHub account keeps only `{ sameAs }`: the two share one sign-in, since a renewal makes the other's token stop working.
 */
export const AUTH_KEY = 'devflow_auth'
interface SameAs { sameAs: string }
const isLink = (v: unknown): v is SameAs => !!v && typeof (v as SameAs).sameAs === 'string'
/** The key the workspace's sign-in is really kept under. */
export async function authKeyOf(workspace?: string) {
  const own = wsKey(AUTH_KEY, workspace)
  const stored = await getLocal<GitHubAuth | SameAs | null>(own, null)
  return isLink(stored) ? wsKey(AUTH_KEY, stored.sameAs) : own
}
export async function getAuth(workspace?: string): Promise<GitHubAuth | null> {
  const stored = await getLocal<GitHubAuth | SameAs | null>(wsKey(AUTH_KEY, workspace), null)
  if (!isLink(stored)) return stored
  const shared = await getLocal<GitHubAuth | SameAs | null>(wsKey(AUTH_KEY, stored.sameAs), null)
  return isLink(shared) ? null : shared
}
/** Signing out of a shared sign-in signs out only this workspace, whichever of them signed in; renewing it renews it for both. */
export async function setAuth(auth: GitHubAuth | null, workspace = currentWorkspace()) {
  const was = (await getAuth(workspace))?.login ?? null
  if (auth === null) { await handOverAuth(workspace); await setLocal(wsKey(AUTH_KEY, workspace), null) } else await setLocal(await authKeyOf(workspace), auth)
  void logSignIn('GitHub', was, auth?.login ?? null, workspace)
}
/** This workspace uses another one's GitHub sign-in: the one really kept, when that one uses another's itself. */
export const shareAuth = async (from: string) => setLocal(wsKey(AUTH_KEY), { sameAs: await authSharedWith(from) ?? from } satisfies SameAs)
/** Give the sign-in of the workspace being worked in to another one, and sign this one out. */
export async function moveAuth(to: string) {
  await setLocal(wsKey(AUTH_KEY, to), { sameAs: await authSharedWith() ?? currentWorkspace() } satisfies SameAs)
  await setAuth(null)
}
/** The workspace whose sign-in this one uses, if not its own. */
export async function authSharedWith(workspace?: string) {
  const stored = await getLocal<unknown>(wsKey(AUTH_KEY, workspace), null)
  return isLink(stored) ? stored.sameAs : null
}
/** Per workspace: somebody has just signed in to it, and the account's other workspaces haven't been looked for yet (backend/github/sync/bring.ts). */
export const BRING_IN_KEY = 'devflow_bring_in'

/** Who works in DevFlow is the backend's to know (packages/backend/src), which core can't import: bootstrap says how to ask. */
let who: () => Promise<{ login: string } | null> = async () => null
export const setWho = (ask: typeof who) => { who = ask }
/** The name changes made here carry. */
export const currentLogin = async () => (await who())?.login ?? null
