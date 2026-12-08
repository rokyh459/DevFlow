/**
 * The slice of the GitHub API DevFlow needs. The sync engine depends on this interface only,
 * so tests run against an in-memory fake.
 */

export interface RepoRef {
  owner: string
  repo: string
}

export interface Head {
  commitSha: string
  treeSha: string
}

export interface TreeEntry {
  path: string
  sha: string
}

export interface FileWrite {
  path: string
  /** null deletes the file */
  content: string | null
}

export interface GitHubUser {
  login: string
  name: string | null
  avatarUrl: string | null
}

export interface GitHubClient {
  getUser(): Promise<GitHubUser>
  getRepo(ref: RepoRef): Promise<{ defaultBranch: string; canPush: boolean; private: boolean }>
  /** null when the branch (or the whole repo) has no commits yet. */
  getHead(ref: RepoRef, branch: string): Promise<Head | null>
  getTree(ref: RepoRef, treeSha: string): Promise<TreeEntry[]>
  getBlob(ref: RepoRef, sha: string): Promise<string>
  /** Commit files on top of parent. Throws NonFastForwardError if the branch moved. Returns the new head. */
  commit(ref: RepoRef, branch: string, parent: Head | null, files: FileWrite[], message: string): Promise<Head>
  listCollaborators(ref: RepoRef): Promise<GitHubUser[]>
  /** Author of the latest commit touching path. */
  lastAuthor(ref: RepoRef, branch: string, path: string): Promise<string | null>
  /**
   * For commits after `base` up to `head`: path → GitHub login of the newest commit that changed it
   * (null when the commit's email isn't linked to an account). Used for attribution and role checks.
   */
  authorsSince(ref: RepoRef, base: string, head: string): Promise<Map<string, string | null>>
}

export class GitHubError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}
export class NonFastForwardError extends Error {}

const API = 'https://api.github.com'

const fromBase64 = (b64: string) => {
  const bin = atob(b64.replace(/\n/g, ''))
  const bytes = Uint8Array.from(bin, c => c.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}
const toBase64 = (text: string) => {
  const bytes = new TextEncoder().encode(text)
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

export class RestGitHubClient implements GitHubClient {
  constructor(private token: string, private fetchImpl: typeof fetch = (...a) => fetch(...a)) {}

  private async call<T>(method: string, path: string, body?: unknown, allow: number[] = []): Promise<T | null> {
    const res = await this.fetchImpl(`${API}${path}`, {
      method,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${this.token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    })
    if (allow.includes(res.status)) return null
    if (!res.ok) {
      let message = res.statusText
      try { message = (await res.json()).message ?? message } catch { /* not JSON */ }
      if (res.status === 401) message = 'GitHub rejected the token. Check it has not expired.'
      if (res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0') message = 'GitHub rate limit reached; sync will retry later.'
      if (res.status === 404) message = `Not found: ${path}. Check the repo name and that the token can access it.`
      throw new GitHubError(message, res.status)
    }
    return res.status === 204 ? (null as T) : ((await res.json()) as T)
  }

  async getUser() {
    const u = (await this.call<any>('GET', '/user'))!
    return { login: u.login, name: u.name ?? null, avatarUrl: u.avatar_url ?? null }
  }

  async getRepo({ owner, repo }: RepoRef) {
    const r = (await this.call<any>('GET', `/repos/${owner}/${repo}`))!
    return { defaultBranch: r.default_branch ?? 'main', canPush: !!r.permissions?.push, private: !!r.private }
  }

  async getHead({ owner, repo }: RepoRef, branch: string) {
    // 409: the repository is empty. 404: the branch doesn't exist yet.
    const ref = await this.call<any>('GET', `/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(branch)}`, undefined, [404, 409])
    if (!ref) return null
    const commit = (await this.call<any>('GET', `/repos/${owner}/${repo}/git/commits/${ref.object.sha}`))!
    return { commitSha: ref.object.sha, treeSha: commit.tree.sha }
  }

  async getTree({ owner, repo }: RepoRef, treeSha: string) {
    const t = (await this.call<any>('GET', `/repos/${owner}/${repo}/git/trees/${treeSha}?recursive=1`))!
    if (t.truncated) throw new GitHubError('The data repo is too large to list in one request.', 413)
    return (t.tree as any[]).filter(e => e.type === 'blob').map(e => ({ path: e.path, sha: e.sha }))
  }

  async getBlob({ owner, repo }: RepoRef, sha: string) {
    const b = (await this.call<any>('GET', `/repos/${owner}/${repo}/git/blobs/${sha}`))!
    return b.encoding === 'base64' ? fromBase64(b.content) : b.content
  }

  async commit(ref: RepoRef, branch: string, parent: Head | null, files: FileWrite[], message: string): Promise<Head> {
    const { owner, repo } = ref
    if (!parent) {
      // The Git Data API refuses to work on an empty repo; the Contents API can make the first commit.
      const first = files.find(f => f.content !== null)
      if (!first) throw new GitHubError('Nothing to commit to an empty repo', 400)
      await this.call('PUT', `/repos/${owner}/${repo}/contents/${first.path.split('/').map(encodeURIComponent).join('/')}`, {
        message, content: toBase64(first.content!), branch,
      })
      const head = await this.getHead(ref, branch)
      if (!head) throw new GitHubError('Could not create the first commit', 500)
      const rest = files.filter(f => f !== first)
      return rest.length ? this.commit(ref, branch, head, rest, message) : head
    }
    const tree = (await this.call<any>('POST', `/repos/${owner}/${repo}/git/trees`, {
      base_tree: parent.treeSha,
      tree: files.map(f => f.content === null
        ? { path: f.path, mode: '100644', type: 'blob', sha: null }
        : { path: f.path, mode: '100644', type: 'blob', content: f.content }),
    }))!
    const commit = (await this.call<any>('POST', `/repos/${owner}/${repo}/git/commits`, {
      message, tree: tree.sha, parents: [parent.commitSha],
    }))!
    try {
      await this.call('PATCH', `/repos/${owner}/${repo}/git/refs/heads/${encodeURIComponent(branch)}`, { sha: commit.sha, force: false })
    } catch (error) {
      if (error instanceof GitHubError && error.status === 422) throw new NonFastForwardError('The branch moved while syncing')
      throw error
    }
    return { commitSha: commit.sha, treeSha: tree.sha }
  }

  async listCollaborators({ owner, repo }: RepoRef) {
    const list = (await this.call<any[]>('GET', `/repos/${owner}/${repo}/collaborators?per_page=100`, undefined, [403])) ?? []
    return list.map(u => ({ login: u.login, name: null, avatarUrl: u.avatar_url ?? null }))
  }

  async authorsSince({ owner, repo }: RepoRef, base: string, head: string) {
    const authors = new Map<string, string | null>()
    const cmp = await this.call<any>('GET', `/repos/${owner}/${repo}/compare/${base}...${head}`)
    const commits: any[] = (cmp?.commits ?? []).slice(-30) // oldest → newest; newest wins below
    for (const c of commits) {
      const full = await this.call<any>('GET', `/repos/${owner}/${repo}/commits/${c.sha}`)
      for (const f of full?.files ?? []) {
        authors.set(f.filename, full.author?.login ?? null)
        if (f.previous_filename) authors.set(f.previous_filename, full.author?.login ?? null)
      }
    }
    return authors
  }

  async lastAuthor({ owner, repo }: RepoRef, branch: string, path: string) {
    const list = (await this.call<any[]>('GET', `/repos/${owner}/${repo}/commits?sha=${encodeURIComponent(branch)}&path=${encodeURIComponent(path)}&per_page=1`)) ?? []
    return list[0]?.author?.login ?? null
  }
}
