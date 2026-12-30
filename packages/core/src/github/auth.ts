import { GITHUB_CLIENT_ID, GITHUB_WEB, OAUTH_SCOPE } from './config'
import { GitHub } from './client'
import { renewal } from './token'
import { BRING_IN_KEY, setAuth, setLocal, type GitHubAuth } from '../session'
import { wsKey } from '../workspace/scope'

/** Signing in with GitHub's device flow: DevFlow shows a code, the person enters it on github.com. */

export interface DeviceCode { deviceCode: string; userCode: string; verificationUri: string; expiresAt: number; interval: number }

/** Couldn't be asked just now: no connection, or GitHub itself has trouble. Asking again is right. */
class Unreachable extends Error {}

const post = async (path: string, body: Record<string, string>, fetchImpl: typeof fetch) => {
  const res = await fetchImpl(`${GITHUB_WEB}${path}`, {
    method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }).catch(() => { throw new Unreachable('Can’t reach GitHub. Check your connection.') })
  // Too many at once from one address, an office's say: the code still counts.
  if (res.status === 429) throw new Unreachable('Too many tries. Wait a minute.')
  if (res.status >= 500) throw new Unreachable(`GitHub has trouble (${res.status}). Try again in a minute.`)
  if (!res.ok) throw new Error(`GitHub sign-in failed (${res.status}). Try again in a minute.`)
  return res.json()
}

const realFetch: typeof fetch = (...a) => fetch(...a)

export async function requestCode(fetchImpl = realFetch): Promise<DeviceCode> {
  const r = await post('/login/device/code', { client_id: GITHUB_CLIENT_ID, scope: OAUTH_SCOPE }, fetchImpl)
  if (r.error) throw new Error(r.error_description ?? r.error)
  return { deviceCode: r.device_code, userCode: r.user_code, verificationUri: r.verification_uri, expiresAt: Date.now() + r.expires_in * 1000, interval: r.interval ?? 5 }
}

/** Wait until the person has entered the code. Resolves with the signed-in account; `use` says what is done with it. */
export async function waitForToken(code: DeviceCode, signal: AbortSignal, fetchImpl = realFetch, sleep = (ms: number) => new Promise(r => setTimeout(r, ms)), use = signIn): Promise<GitHubAuth> {
  let interval = code.interval
  while (!signal.aborted) {
    await sleep(interval * 1000)
    if (signal.aborted) break
    if (Date.now() > code.expiresAt) throw new Error('The code has expired. Get a new one.')
    const r = await post('/login/oauth/access_token', {
      client_id: GITHUB_CLIENT_ID, device_code: code.deviceCode, grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
    }, fetchImpl).catch(e => {
      // The person is on GitHub's page meanwhile, on a phone in another app: a moment offline doesn't end it.
      if (e instanceof Unreachable) return { error: 'authorization_pending' }
      throw e
    })
    if (r.access_token) {
      // GitHub gives the token once, so this is worth a few tries.
      for (let left = 5; ; left--) try { return await use(r.access_token, 'oauth', fetchImpl, renewal(r)) } catch (e) {
        if (!left || signal.aborted) throw e
        await sleep(2_000)
      }
    }
    if (r.error === 'authorization_pending') continue
    if (r.error === 'slow_down') { interval = r.interval ?? interval + 5; continue }
    if (r.error === 'expired_token') throw new Error('The code has expired. Get a new one.')
    if (r.error === 'access_denied') throw new Error('Sign-in was cancelled on GitHub.')
    throw new Error(r.error_description ?? r.error ?? 'GitHub did not answer as expected.')
  }
  throw new Error('Cancelled')
}

/** Whose token it is, without signing any workspace in. */
export async function identify(token: string, method: GitHubAuth['method'], fetchImpl = realFetch, renew: ReturnType<typeof renewal> = {}): Promise<GitHubAuth> {
  const trimmed = token.trim()
  if (method === 'token' && !/^(github_pat_|ghp_|gho_)/.test(trimmed)) throw new Error('Not a GitHub token. It starts with github_pat_ or ghp_.')
  const user = await new GitHub(trimmed, fetchImpl).getUser()
  return { token: trimmed, method, ...user, ...renew }
}

/** Sign in the workspace being worked in. */
export async function signIn(...how: Parameters<typeof identify>): Promise<GitHubAuth> {
  const auth = await identify(...how)
  // Before the sign-in itself: pages act on that at once, and look for the account's other workspaces then.
  await setLocal(wsKey(BRING_IN_KEY), true)
  await setAuth(auth)
  return auth
}
