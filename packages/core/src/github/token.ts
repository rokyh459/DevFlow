import { GITHUB_CLIENT_ID, GITHUB_WEB } from './config'
import { getAuth, setAuth, type GitHubAuth } from '../session'
import { askPeer } from '../link/ask'
import { currentWorkspace } from '../workspace/scope'
import { GitHub } from './client'
import { GitHubError } from './types'

let factory = (token: string): GitHub => new GitHub(token)
/** Tests talk to a fake GitHub. */
export const setGitHubFactory = (f: typeof factory) => { factory = f }

/** What GitHub's token answer says about renewing. Empty for a token that doesn't expire. */
export const renewal = (r: { refresh_token?: string; expires_in?: number }): Pick<GitHubAuth, 'refreshToken' | 'expiresAt'> =>
  r.refresh_token && r.expires_in ? { refreshToken: r.refresh_token, expiresAt: Date.now() + r.expires_in * 1000 } : {}

const RENEW_BEFORE = 10 * 60_000
const expiring = (a: GitHubAuth) => !!a.refreshToken && !!a.expiresAt && a.expiresAt - Date.now() < RENEW_BEFORE
// Pages and the service worker share the sign-in, and a refresh token works once: one of them renews, the rest wait.
const alone = <T>(run: () => Promise<T>): Promise<T> =>
  typeof navigator !== 'undefined' && navigator.locks ? navigator.locks.request('devflow-renew', run) as Promise<T> : run()

/** The sign-in of a workspace, with a token that still works for a while. */
export async function freshAuth(fetchImpl: typeof fetch = (...a) => fetch(...a), workspace = currentWorkspace()): Promise<GitHubAuth> {
  const current = await getAuth(workspace)
  if (!current) throw new GitHubError('Sign in with GitHub first.', 401)
  if (!expiring(current)) return current
  return alone(async () => {
    const auth = await getAuth(workspace)
    if (!auth) throw new GitHubError('Sign in with GitHub first.', 401)
    if (!expiring(auth)) return auth
    // The desktop app has this sign-in too, and a refresh token works once: while both run, the app renews for both.
    const theirs = await askPeer('github', { login: auth.login }, workspace) as GitHubAuth | null
    if (theirs?.token && theirs.login === auth.login && !expiring(theirs)) { await setAuth(theirs, workspace); return theirs }
    let r: { access_token?: string; refresh_token?: string; expires_in?: number }
    try {
      const res = await fetchImpl(`${GITHUB_WEB}/login/oauth/access_token`, {
        method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_id: GITHUB_CLIENT_ID, grant_type: 'refresh_token', refresh_token: auth.refreshToken }),
      })
      if (!res.ok) throw new Error(String(res.status))
      r = await res.json()
    } catch {
      if (auth.expiresAt! > Date.now()) return auth // still good for a few minutes; the next call tries again
      throw new GitHubError('Can’t reach GitHub. Check your connection.', 0)
    }
    if (!r.access_token) throw new GitHubError('GitHub sign-in expired. Sign in again in Settings.', 401)
    const next: GitHubAuth = { ...auth, token: r.access_token, refreshToken: undefined, expiresAt: undefined, ...renewal(r) }
    // Signed out or switched accounts meanwhile: leave that as it is.
    if ((await getAuth(workspace))?.refreshToken !== auth.refreshToken) throw new GitHubError('Sign in with GitHub first.', 401)
    await setAuth(next, workspace)
    return next
  })
}

/** A client for an account that isn't any workspace's yet. */
export const githubWith = (token: string) => factory(token)

/** A client for the signed-in account. */
export async function github(workspace = currentWorkspace()): Promise<GitHub> {
  return factory((await freshAuth(undefined, workspace)).token)
}
