import { getAuth, setAuth } from '../session'
import type { Scope } from './config'

/** What a granted scope also allows (GitHub's own hierarchy, for the scopes DevFlow uses). */
const IMPLIED: Record<string, string[]> = {
  repo: ['repo:status', 'repo_deployment', 'public_repo', 'repo:invite', 'security_events'],
  'admin:org': ['write:org', 'read:org'], 'write:org': ['read:org'],
  project: ['read:project'], user: ['read:user', 'user:email', 'user:follow'], 'write:packages': ['read:packages'],
}

/** Whether `granted` covers `scope`. Unknown scopes (a fine-grained token says nothing) count as granted: GitHub refuses, if anything. */
export function allows(granted: readonly string[] | undefined, scope: Scope): boolean {
  if (!granted) return true
  return granted.includes(scope) || granted.some(g => IMPLIED[g]?.includes(scope))
}

let last: string | null = null
/** Keeps what the token may do with the sign-in, from the X-OAuth-Scopes header of any answer. */
export async function noteScopes(header: string | null) {
  if (header === null || header === last) return
  last = header
  const scopes = header.split(',').map(s => s.trim()).filter(Boolean).sort()
  const auth = await getAuth()
  if (!auth || (auth.scopes ?? []).join(',') === scopes.join(',')) return
  await setAuth({ ...auth, scopes })
}
