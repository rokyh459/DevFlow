import { keyWorkspace } from '@devflow/core/workspace/scope'
import { getWorkspace } from '@devflow/core/workspace/registry'
import { currentWorkspace } from '@devflow/core/workspace/scope'
import { db } from '@devflow/core/database/db'
import { requestBackup, backupState } from '../shared/request'
import type { Backend } from '@devflow/core/backend'
import { API_KEY, API_URL, getApiAuth, getState } from './account'
import { journal } from './outbox'

const client = async () => {
  const [{ api }, auth, state] = await Promise.all([import('./client'), getApiAuth(), getState()])
  if (!auth || !state) throw new Error('Sign in first.')
  return { api: api(auth.token), workspace: state.workspace }
}

/** Kept on this device, and on a server that brings devices and people in step (contract.ts). */
export const backend: Backend = {
  id: 'api',
  journal,
  async account(workspace) {
    const a = (await getApiAuth(workspace))?.account
    return a ? { login: a.email, name: a.name, avatarUrl: a.avatarUrl } : null
  },
  isAccountKey: key => keyWorkspace(key, API_KEY) !== null,
  async entry(account) {
    const state = await getState()
    return !account || !state ? 'signin' : state.account !== account.login ? 'changed' : 'in'
  },
  async status() {
    const s = await getState()
    return s && { place: new URL(API_URL).host, at: s.at, error: s.error, paused: false }
  },
  unsent: async paths => (await db.outbox.bulkGet(paths.map(p => `file:${/^files\/([^.]+)/.exec(p)?.[1]}`))).some(Boolean),
  syncNow: requestBackup,
  syncState: backupState,
  async versions(type, record) {
    const c = await client()
    return (await c.api.versions(c.workspace, type, record.id)).versions.map(v => ({ id: v.rev, date: v.at }))
  },
  async versionText(type, record, id) {
    const c = await client(), { record: then } = await c.api.version(c.workspace, type, record.id, id)
    return String((then as { body?: unknown } | null)?.body ?? '')
  },
  async workspaceRenamed() {
    try {
      const c = await client(), ws = await getWorkspace(currentWorkspace())
      if (ws) await c.api.renameWorkspace(c.workspace, ws.name)
      return { renamed: null }
    } catch (e) { return { renamed: null, error: (e as Error).message } }
  },
}
