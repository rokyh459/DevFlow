import { db } from '../../database/db'
import { emitChange } from '../events'
import { RestGitHubClient } from '../github/client'
import { setAuth } from '../session'

/** Validate a fine-grained token and remember who it belongs to. */
export async function connectGitHub(token: string) {
  const trimmed = token.trim()
  if (!/^(github_pat_|ghp_|gho_)/.test(trimmed)) throw new Error('That does not look like a GitHub token (it should start with github_pat_).')
  const user = await new RestGitHubClient(trimmed).getUser()
  await setAuth({ token: trimmed, ...user })
  return user
}

export const disconnectGitHub = () => setAuth(null)

export function parseRepo(input: string) {
  const cleaned = input.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/$/, '')
  const match = /^([\w.-]+)\/([\w.-]+)$/.exec(cleaned)
  if (!match) throw new Error('Use the form owner/repo, e.g. acme/devflow-data')
  return { owner: match[1], repo: match[2] }
}

/** Point a workspace at a data repo. Checks the token can push there before saving. */
export async function connectRepo(workspaceId: string, token: string, repoInput: string, intervalMinutes = 15) {
  const { owner, repo } = parseRepo(repoInput)
  const info = await new RestGitHubClient(token).getRepo({ owner, repo })
  if (!info.canPush) throw new Error(`Your token can read ${owner}/${repo} but not write to it. Give it "Contents: Read and write".`)
  await db.syncConfig.put({
    workspaceId, owner, repo, branch: info.defaultBranch, lastCommit: null, lastSyncAt: null, lastError: null,
    intervalMinutes, enabled: true,
  })
  await db.syncBase.where('workspaceId').equals(workspaceId).delete()
  emitChange(workspaceId, 'syncConfig')
  return { owner, repo, branch: info.defaultBranch, private: info.private }
}

export async function disconnectRepo(workspaceId: string) {
  await db.syncConfig.delete(workspaceId)
  await db.syncBase.where('workspaceId').equals(workspaceId).delete()
  emitChange(workspaceId, 'syncConfig')
}
