import { GITHUB_API, GITHUB_CLIENT_ID, GITHUB_WEB } from './config'
import { getAuth, setAuth, type GitHubAuth } from '../session'
import { noteScopes } from './scopes'
import { askPeer } from '../link/ask'
import { currentWorkspace } from '../workspace/scope'

/** Requests to GitHub, and the git operations the backup needs. What happens in projects' repos is in repo.ts. */

export interface RepoRef { owner: string; repo: string }
export interface Head { commitSha: string; treeSha: string }
export interface TreeEntry { path: string; sha: string; /** In bytes. */ size: number; /** 100644, 100755 (can be run) or 120000 (a symlink). */ mode: string }
export interface FileWrite {
  path: string
  /** null deletes the file. */
  content: string | null
  /** content is base64, for files that aren't text. */
  binary?: boolean
  /** 100755 for a script that can be run; 100644 when left out. */
  mode?: string
}
export interface RepoInfo { fullName: string; defaultBranch: string; canPush: boolean; private: boolean; /** In bytes, its history included. GitHub works it out now and then, so it lags. */ size: number }

export class GitHubError extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}
export class NonFastForwardError extends Error {}

export const splitRepo = (fullName: string): RepoRef => {
  const [owner, repo] = fullName.split('/')
  return { owner, repo }
}

/** "owner/repo" from "owner/repo", a github.com URL or a clone URL; null when it is none of those. */
export const parseRepo = (input: string): string | null => {
  const m = /^(?:(?:https?:\/\/|git@|ssh:\/\/git@)?(?:www\.)?github\.com[/:])?([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/?#].*)?$/.exec(input.trim())
  return m ? `${m[1]}/${m[2]}` : null
}

export const bytesToBase64 = (bytes: Uint8Array) => {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}
export const base64ToBytes = (b64: string) => Uint8Array.from(atob(b64.replace(/\s/g, '')), c => c.charCodeAt(0))
const textToBase64 = (text: string) => bytesToBase64(new TextEncoder().encode(text))
const enc = (path: string) => path.split('/').map(encodeURIComponent).join('/')

export class GitHub {
  constructor(private token: string, private fetchImpl: typeof fetch = (...a) => fetch(...a)) {}

  /** One REST call. Statuses in `allow` answer null instead of throwing. */
  async call<T = any>(method: string, path: string, body?: unknown, allow: number[] = []): Promise<T | null> {
    let res: Response
    const sent = body ? JSON.stringify(body) : undefined
    // A connection that went quiet (the computer slept, the network changed) would otherwise be waited for without end.
    // A minute, and more for a big file: as long as it takes at 50 KB a second.
    const signal = AbortSignal.timeout(60_000 + Math.ceil((sent?.length ?? 0) / 50))
    const late = () => new GitHubError('GitHub took too long to answer. DevFlow tries again later.', 0)
    try {
      res = await this.fetchImpl(`${GITHUB_API}${path}`, {
        method, signal,
        headers: {
          Accept: 'application/vnd.github+json', Authorization: `Bearer ${this.token}`, 'X-GitHub-Api-Version': '2022-11-28',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: sent,
        cache: 'no-store',
      })
    } catch {
      if (signal.aborted) throw late()
      throw new GitHubError('Can’t reach GitHub. Check your connection.', 0)
    }
    noteScopes(res.headers.get('x-oauth-scopes')).catch(() => {})
    if (allow.includes(res.status)) return null
    if (!res.ok) throw await this.explain(res, path)
    return res.status === 204 || res.status === 205 ? (null as T) : ((await res.json().catch(e => { throw signal.aborted ? late() : e })) as T)
  }

  /** One page of a REST list, and whether GitHub has another after it (its Link header). */
  async page<T = any>(path: string, page = 1, perPage = 50): Promise<{ items: T[]; more: boolean }> {
    const sep = path.includes('?') ? '&' : '?'
    const url = `${path}${sep}per_page=${perPage}&page=${page}`
    let res: Response
    try {
      res = await this.fetchImpl(`${GITHUB_API}${url}`, { headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${this.token}`, 'X-GitHub-Api-Version': '2022-11-28' }, cache: 'no-store' })
    } catch { throw new GitHubError('Can’t reach GitHub. Check your connection.', 0) }
    noteScopes(res.headers.get('x-oauth-scopes')).catch(() => {})
    if (!res.ok) throw await this.explain(res, path)
    const body = res.status === 204 ? [] : await res.json()
    // Some lists come wrapped: { total_count, workflow_runs: [...] }.
    const items: T[] = Array.isArray(body) ? body : (Object.values(body).find(Array.isArray) as T[] | undefined) ?? []
    const link = res.headers.get('link')
    return { items, more: link ? /rel="next"/.test(link) : items.length === perPage }
  }

  private async explain(res: Response, path: string) {
    const data: any = await res.json().catch(() => ({}))
    let message: string = data.message ?? res.statusText
    const details = (data.errors ?? []).map((e: any) => e.message ?? `${e.field} ${e.code}`).filter(Boolean).join('; ')
    if (details) message = `${message}: ${details}`
    if (res.status === 401) message = 'GitHub no longer accepts your sign-in. Sign out in Settings and sign in again.'
    else if ((res.status === 403 || res.status === 429) && res.headers.get('x-ratelimit-remaining') === '0') message = 'GitHub’s hourly limit is reached. DevFlow tries again later.'
    else if (/OAuth App access restrictions/i.test(message)) message = 'This organisation hasn’t approved DevFlow yet. An owner can approve it under the organisation’s Settings → Third-party access.'
    else if (res.status === 404) message = `GitHub can’t find ${path.replace(/^\/repos\//, '').split('?')[0]}, or your account can’t see it.`
    else if (res.status === 403 && /scope|Resource not accessible by integration|must have admin/i.test(message)) message = `GitHub refused: ${message}. Your sign-in may not allow this: sign in again to grant it.`
    else if (res.status === 403) message = `GitHub refused: ${message}`
    return new GitHubError(message, res.status)
  }

  /**
   * A list read only when it changed since `lastModified` (GitHub doesn't count an unchanged answer against the rate
   * limit), with how long GitHub wants us to wait before asking again.
   */
  async poll<T = any>(path: string, lastModified: string | null): Promise<{ changed: boolean; items: T[]; lastModified: string | null; interval: number }> {
    let res: Response
    try {
      res = await this.fetchImpl(`${GITHUB_API}${path}`, {
        headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${this.token}`, 'X-GitHub-Api-Version': '2022-11-28', ...(lastModified ? { 'If-Modified-Since': lastModified } : {}) },
        cache: 'no-store',
      })
    } catch { throw new GitHubError('Can’t reach GitHub. Check your connection.', 0) }
    const interval = Number(res.headers.get('x-poll-interval')) || 60
    if (res.status === 304) return { changed: false, items: [], lastModified, interval }
    if (!res.ok) throw await this.explain(res, path)
    return { changed: true, items: res.status === 204 ? [] : await res.json(), lastModified: res.headers.get('last-modified') ?? lastModified, interval }
  }

  /** A path in the media type asked for (GitHub's rendered HTML, a raw file). Null when it isn't there. */
  async fetchAs(path: string, accept: string): Promise<Response | null> {
    let res: Response
    try {
      res = await this.fetchImpl(`${GITHUB_API}${path}`, { headers: { Accept: accept, Authorization: `Bearer ${this.token}`, 'X-GitHub-Api-Version': '2022-11-28' }, cache: 'no-store' })
    } catch { throw new GitHubError('Can’t reach GitHub. Check your connection.', 0) }
    if (res.status === 404) return null
    if (!res.ok) throw await this.explain(res, path)
    return res
  }

  /** The README rendered by GitHub itself, exactly as github.com shows it. */
  async readmeHtml({ owner, repo }: RepoRef): Promise<string | null> {
    return (await this.fetchAs(`/repos/${owner}/${repo}/readme`, 'application/vnd.github.html+json'))?.text() ?? null
  }

  /** A Markdown file at a ref, rendered by GitHub the way github.com shows it. */
  async fileHtml({ owner, repo }: RepoRef, path: string, ref?: string): Promise<string | null> {
    return (await this.fetchAs(`/repos/${owner}/${repo}/contents/${enc(path)}${ref ? `?ref=${encodeURIComponent(ref)}` : ''}`, 'application/vnd.github.html+json'))?.text() ?? null
  }

  /** A file's bytes, for images in a private repo's README. */
  async rawFile({ owner, repo }: RepoRef, path: string, ref?: string): Promise<Blob | null> {
    return (await this.fetchAs(`/repos/${owner}/${repo}/contents/${enc(path)}${ref ? `?ref=${encodeURIComponent(ref)}` : ''}`, 'application/vnd.github.raw'))?.blob() ?? null
  }

  async graphql<T = any>(query: string, variables: Record<string, unknown>): Promise<T> {
    const r = await this.call<any>('POST', '/graphql', { query, variables })
    if (r.errors?.length && !r.data?.repository) {
      const e = r.errors[0]
      throw new GitHubError(e.type === 'NOT_FOUND' ? 'GitHub can’t find that repo, or your account can’t see it.' : e.message, e.type === 'NOT_FOUND' ? 404 : 400)
    }
    return r.data
  }

  async getUser() {
    const u = (await this.call('GET', '/user'))!
    return { login: u.login as string, name: (u.name ?? null) as string | null, avatarUrl: (u.avatar_url ?? null) as string | null }
  }

  /** null when it doesn't exist or can't be seen. */
  async getRepo({ owner, repo }: RepoRef): Promise<RepoInfo | null> {
    const r = await this.call('GET', `/repos/${owner}/${repo}`, undefined, [404])
    return r && { fullName: r.full_name, defaultBranch: r.default_branch ?? 'main', canPush: !!r.permissions?.push, private: !!r.private, size: (r.size ?? 0) * 1024 }
  }

  async createRepo(name: string, opts: { private: boolean; description: string; init?: boolean }): Promise<RepoInfo> {
    const r = (await this.call('POST', '/user/repos', { name, private: opts.private, description: opts.description, auto_init: !!opts.init }))!
    return { fullName: r.full_name, defaultBranch: r.default_branch ?? 'main', canPush: true, private: !!r.private, size: (r.size ?? 0) * 1024 }
  }

  /** GitHub sends visitors of the old name on to the new one. */
  async renameRepo({ owner, repo }: RepoRef, name: string): Promise<RepoInfo> {
    const r = (await this.call('PATCH', `/repos/${owner}/${repo}`, { name }))!
    return { fullName: r.full_name, defaultBranch: r.default_branch ?? 'main', canPush: !!r.permissions?.push, private: !!r.private, size: (r.size ?? 0) * 1024 }
  }

  /** The person's repos, most recently pushed first. */
  async listRepos(): Promise<{ fullName: string; private: boolean; description: string | null; pushedAt: string | null }[]> {
    const out: any[] = []
    for (let page = 1; page <= 3; page++) {
      const list = (await this.call<any[]>('GET', `/user/repos?per_page=100&sort=pushed&page=${page}`))!
      out.push(...list)
      if (list.length < 100) break
    }
    return out.map(r => ({ fullName: r.full_name, private: !!r.private, description: r.description ?? null, pushedAt: r.pushed_at ?? null }))
  }

  /** The repo's branch names (the first 300), none for an empty repo. */
  async listBranches({ owner, repo }: RepoRef): Promise<string[]> {
    const out: string[] = []
    for (let page = 1; page <= 3; page++) {
      const list = (await this.call<any[]>('GET', `/repos/${owner}/${repo}/branches?per_page=100&page=${page}`, undefined, [404, 409])) ?? []
      out.push(...list.map(b => b.name as string))
      if (list.length < 100) break
    }
    return out
  }

  async getHead({ owner, repo }: RepoRef, branch: string): Promise<Head | null> {
    // 409: the repo is empty. 404: the branch doesn't exist yet.
    const ref = await this.call('GET', `/repos/${owner}/${repo}/git/ref/heads/${enc(branch)}`, undefined, [404, 409])
    if (!ref) return null
    const commit = (await this.call('GET', `/repos/${owner}/${repo}/git/commits/${ref.object.sha}`))!
    return { commitSha: ref.object.sha, treeSha: commit.tree.sha }
  }

  async getTree({ owner, repo }: RepoRef, treeSha: string): Promise<TreeEntry[]> {
    const t = (await this.call('GET', `/repos/${owner}/${repo}/git/trees/${treeSha}?recursive=1`))!
    if (t.truncated) throw new GitHubError('This repo has too many files to list at once.', 413)
    return (t.tree as any[]).filter(e => e.type === 'blob').map(e => ({ path: e.path, sha: e.sha, size: e.size ?? 0, mode: e.mode ?? '100644' }))
  }

  async getBlob({ owner, repo }: RepoRef, sha: string, binary = false): Promise<string> {
    const b = (await this.call('GET', `/repos/${owner}/${repo}/git/blobs/${sha}`))!
    const base64 = b.encoding === 'base64' ? b.content.replace(/\s/g, '') : textToBase64(b.content)
    return binary ? base64 : new TextDecoder().decode(base64ToBytes(base64))
  }

  /** A text file at a branch or commit; null when it isn't there. */
  async getFile({ owner, repo }: RepoRef, path: string, ref?: string): Promise<string | null> {
    const f = await this.call('GET', `/repos/${owner}/${repo}/contents/${enc(path)}${ref ? `?ref=${encodeURIComponent(ref)}` : ''}`, undefined, [404])
    if (!f) return null
    if (Array.isArray(f) || f.type !== 'file') throw new GitHubError(`${path} is not a file.`, 400)
    return f.encoding === 'base64' ? new TextDecoder().decode(base64ToBytes(f.content)) : this.getBlob({ owner, repo }, f.sha)
  }

  /** A file's commits, on `branch` or else the default one. */
  async history({ owner, repo }: RepoRef, path: string, branch?: string): Promise<{ sha: string; date: string; message: string }[]> {
    const list = (await this.call<any[]>('GET', `/repos/${owner}/${repo}/commits?path=${encodeURIComponent(path)}&per_page=50${branch ? `&sha=${encodeURIComponent(branch)}` : ''}`)) ?? []
    return list.map(c => ({ sha: c.sha, date: c.commit.author?.date ?? '', message: c.commit.message.split('\n')[0] }))
  }

  /** The latest commits of a branch. `about` is the first line under the title, if there is one. */
  async recentCommits({ owner, repo }: RepoRef, branch: string, count: number): Promise<{ sha: string; date: string; message: string; about: string }[]> {
    // 409: the repo is empty.
    const list = (await this.call<any[]>('GET', `/repos/${owner}/${repo}/commits?sha=${encodeURIComponent(branch)}&per_page=${count}`, undefined, [404, 409])) ?? []
    return list.map(c => ({ sha: c.sha, date: c.commit.committer?.date ?? c.commit.author?.date ?? '', message: c.commit.message.split('\n')[0], about: c.commit.message.split('\n').slice(1).find((l: string) => l.trim()) ?? '' }))
  }

  /** Commit files on top of parent. Throws NonFastForwardError when the branch moved meanwhile. */
  async commit(ref: RepoRef, branch: string, parent: Head | null, files: FileWrite[], message: string): Promise<Head> {
    const base = `/repos/${ref.owner}/${ref.repo}`
    if (!parent) {
      // A new branch in a repo that has others: a first commit of its own, sharing no history with them.
      const orphan = await this.orphanCommit(ref, branch, files, message)
      if (orphan) return orphan
      // The git API refuses to work on an empty repo; the contents API can make its first commit.
      const first = files.find(f => f.content !== null)
      if (!first) throw new GitHubError('There is nothing to commit.', 400)
      await this.call('PUT', `${base}/contents/${enc(first.path)}`, { message, content: first.binary ? first.content : textToBase64(first.content!), branch })
      const head = await this.getHead(ref, branch)
      if (!head) throw new GitHubError('Could not make the first commit.', 500)
      const rest = files.filter(f => f !== first)
      return rest.length ? this.commit(ref, branch, head, rest, message) : head
    }
    const tree = (await this.call('POST', `${base}/git/trees`, { base_tree: parent.treeSha, tree: await this.treeEntries(ref, files) }))!
    const commit = (await this.call('POST', `${base}/git/commits`, { message, tree: tree.sha, parents: [parent.commitSha] }))!
    try {
      await this.call('PATCH', `${base}/git/refs/heads/${enc(branch)}`, { sha: commit.sha, force: false })
    } catch (error) {
      if (error instanceof GitHubError && error.status === 422) throw new NonFastForwardError('The branch moved in the meantime.')
      throw error
    }
    return { commitSha: commit.sha, treeSha: tree.sha }
  }

  private async treeEntries(ref: RepoRef, files: FileWrite[]) {
    const entries = []
    for (const f of files) {
      const entry = { path: f.path, mode: f.mode ?? '100644', type: 'blob' }
      if (f.content === null) entries.push({ ...entry, sha: null })
      else if (f.binary) {
        const blob = (await this.call('POST', `/repos/${ref.owner}/${ref.repo}/git/blobs`, { content: f.content, encoding: 'base64' }))!
        entries.push({ ...entry, sha: blob.sha })
      } else entries.push({ ...entry, content: f.content })
    }
    return entries
  }

  /** The first commit of a branch, with no parent, in a repo that isn't empty; null when the repo is empty. */
  private async orphanCommit(ref: RepoRef, branch: string, files: FileWrite[], message: string): Promise<Head | null> {
    const base = `/repos/${ref.owner}/${ref.repo}`
    // An empty repo has no branches, and the git API can't be used on it until its first commit.
    if (!(await this.listBranches(ref)).length) return null
    const tree = (await this.call('POST', `${base}/git/trees`, { tree: await this.treeEntries(ref, files.filter(f => f.content !== null)) }))!
    const commit = (await this.call('POST', `${base}/git/commits`, { message, tree: tree.sha, parents: [] }))!
    try {
      await this.call('POST', `${base}/git/refs`, { ref: `refs/heads/${branch}`, sha: commit.sha })
    } catch (error) {
      if (error instanceof GitHubError && error.status === 422) throw new NonFastForwardError('The branch was made in the meantime.')
      throw error
    }
    return { commitSha: commit.sha, treeSha: tree.sha }
  }
}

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
    let r: any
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
    if (!r.access_token) throw new GitHubError('Your GitHub sign-in has run out. Sign out in Settings and sign in again.', 401)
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
