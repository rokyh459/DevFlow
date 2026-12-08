import { db, getKV, setKV } from '../database/db'

/** Per-user, per-device state. The GitHub token never leaves this device and is never synced. */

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
  await setKV(`local:${key}`, value)
}

export interface GitHubAuth {
  token: string
  login: string
  name: string | null
  avatarUrl: string | null
}

export const getAuth = () => getLocal<GitHubAuth | null>('devflow_github', null)
export const setAuth = (auth: GitHubAuth | null) => setLocal('devflow_github', auth)

/** The login used for authorship; "me" until GitHub is connected. */
export const currentLogin = async () => (await getAuth())?.login ?? null

export async function getActiveWorkspaceId(): Promise<string> {
  const stored = await getLocal<string | null>('devflow_active_workspace', null)
  if (stored && (await db.workspaces.get(stored))) return stored
  const first = await db.workspaces.orderBy('name').first()
  if (first) {
    await setLocal('devflow_active_workspace', first.id)
    return first.id
  }
  throw new Error('No workspace exists yet')
}

export const setActiveWorkspaceId = (id: string) => setLocal('devflow_active_workspace', id)

export const getSetting = <T>(key: string, fallback: T) => getKV(`setting:${key}`, fallback)
export const setSetting = (key: string, value: unknown) => setKV(`setting:${key}`, value)
