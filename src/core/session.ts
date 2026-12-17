import { db, getKV, setKV } from '../database/db'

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

export const AUTH_KEY = 'devflow_auth'
export const getAuth = () => getLocal<GitHubAuth | null>(AUTH_KEY, null)
export const setAuth = (auth: GitHubAuth | null) => setLocal(AUTH_KEY, auth)
export const currentLogin = async () => (await getAuth())?.login ?? null
