import { gitBlobSha } from '../src/core/sync/files'
import { NonFastForwardError, type FileWrite, type GitHubClient, type Head, type RepoRef } from '../src/core/github/client'

/** An in-memory GitHub repo: enough of the API for the sync engine, plus helpers to play "someone else". */
export class FakeGitHub implements GitHubClient {
  blobs = new Map<string, string>()
  commits = new Map<string, Map<string, string>>() // commit sha -> path -> blob sha
  head: string | null = null
  authors = new Map<string, string>()
  history = new Map<string, { parent: string | null; author: string | null; paths: string[] }>()
  calls: string[] = []
  private n = 0

  async getUser() { return { login: 'me', name: 'Me', avatarUrl: null } }
  async getRepo() { return { defaultBranch: 'main', canPush: true, private: true } }
  async getHead(_r: RepoRef, _b: string): Promise<Head | null> {
    this.calls.push('getHead')
    return this.head ? { commitSha: this.head, treeSha: `tree-${this.head}` } : null
  }
  async getTree(_r: RepoRef, treeSha: string) {
    this.calls.push('getTree')
    const files = this.commits.get(treeSha.replace(/^tree-/, ''))!
    return [...files].map(([path, sha]) => ({ path, sha }))
  }
  async getBlob(_r: RepoRef, sha: string) {
    this.calls.push('getBlob')
    const text = this.blobs.get(sha)
    if (text === undefined) throw new Error(`no blob ${sha}`)
    return text
  }
  async commit(_r: RepoRef, _b: string, parent: Head | null, files: FileWrite[], _m: string): Promise<Head> {
    this.calls.push('commit')
    if ((parent?.commitSha ?? null) !== this.head) throw new NonFastForwardError('moved')
    return this.write(files, 'me')
  }
  async listCollaborators() { return [] }
  async lastAuthor(_r: RepoRef, _b: string, path: string) { return this.authors.get(path) ?? null }
  async authorsSince(_r: RepoRef, base: string, head: string) {
    this.calls.push('authorsSince')
    const out = new Map<string, string | null>()
    for (let sha: string | null = head; sha && sha !== base; sha = this.history.get(sha)?.parent ?? null) {
      const c = this.history.get(sha)!
      for (const p of c.paths) if (!out.has(p)) out.set(p, c.author)
    }
    return out
  }

  /** Commit directly, as another person or an agent would. */
  async write(files: FileWrite[], author?: string): Promise<Head> {
    const next = new Map(this.head ? this.commits.get(this.head)! : [])
    for (const f of files) {
      if (f.content === null) next.delete(f.path)
      else {
        const sha = await gitBlobSha(f.content)
        this.blobs.set(sha, f.content)
        next.set(f.path, sha)
        if (author) this.authors.set(f.path, author)
      }
    }
    const sha = `c${++this.n}`
    this.history.set(sha, { parent: this.head, author: author ?? null, paths: files.map(f => f.path) })
    this.commits.set(sha, next)
    this.head = sha
    return { commitSha: sha, treeSha: `tree-${sha}` }
  }

  files(): Record<string, string> {
    if (!this.head) return {}
    return Object.fromEntries([...this.commits.get(this.head)!].map(([p, sha]) => [p, this.blobs.get(sha)!]))
  }
  read(path: string) { return this.files()[path] }
}
