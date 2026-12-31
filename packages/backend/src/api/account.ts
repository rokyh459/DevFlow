import { logSignIn } from '@devflow/core/log/log'
import { getLocal, setLocal } from '@devflow/core/session'
import { listWorkspaces } from '@devflow/core/workspace/registry'
import { currentWorkspace, wsKey } from '@devflow/core/workspace/scope'
import { getKV, setKV } from '@devflow/core/database/db'
import type { ApiAccount } from './contract'

/** Where the server is. Set when building (VITE_API_URL). */
export const API_URL: string = (import.meta.env?.VITE_API_URL ?? 'http://localhost:8787').replace(/\/$/, '')

/** Per workspace, on this device only. Workspaces of one account have the same token. */
export const API_KEY = 'devflow_api'
export interface ApiAuth { token: string; account: ApiAccount }
export const getApiAuth = (workspace = currentWorkspace()) => getLocal<ApiAuth | null>(wsKey(API_KEY, workspace), null)
export async function setApiAuth(auth: ApiAuth | null, workspace = currentWorkspace()) {
  const was = (await getApiAuth(workspace))?.account.email ?? null
  await setLocal(wsKey(API_KEY, workspace), auth)
  void logSignIn('the server', was, auth?.account.email ?? null, workspace)
}
/** Is another workspace here still signed in with it? */
export async function tokenInUse(token: string) {
  for (const w of await listWorkspaces()) if ((await getApiAuth(w.id))?.token === token) return true
  return false
}

/** How this workspace stands with the server. In its own database. */
export interface ApiState {
  /** The workspace's id there, and whose sign-in set it up. */
  workspace: string
  account: string
  /** All that changed there up to here is here. */
  cursor: string | null
  at: string | null
  error: string | null
  /** This version of DevFlow couldn't read something: a later one asks for everything again. */
  unread?: string | null
}
export const STATE_KEY = 'api:state'
export const getState = () => getKV<ApiState | null>(STATE_KEY, null)
export const setState = (s: ApiState | null) => setKV(STATE_KEY, s)
export const patchState = async (p: Partial<ApiState>) => { const s = await getState(); if (s) await setState({ ...s, ...p }) }
