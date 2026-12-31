import type { GitHub } from '../client'
import type { Commit } from '../repo'
import type { RestCommit, RestCompare, RestContent, RestFile, RestTree } from '../wire/code'
import { gh, enc } from './cache'

export interface DiffFile {
  filename: string
  previous: string | null
  status: 'added' | 'removed' | 'modified' | 'renamed' | 'copied' | 'changed' | 'unchanged'
  additions: number
  deletions: number
  /** GitHub's unified diff of the file; missing for binary files and very large diffs. */
  patch: string | null
  sha: string | null
}
export interface CommitDetail extends Commit {
  parents: string[]
  additions: number
  deletions: number
  files: DiffFile[]
  verified: boolean
}
export interface Compare {
  status: 'ahead' | 'behind' | 'identical' | 'diverged'
  ahead: number
  behind: number
  commits: Commit[]
  files: DiffFile[]
  url: string
}
export interface TreeItem { path: string; type: 'blob' | 'tree' | 'commit'; sha: string; size: number | null }
export interface Tag { name: string; sha: string }
export interface FileContent { path: string; sha: string; size: number; text: string | null; /** base64, for an image or other binary file. */ base64: string | null }

export const toDiffFile = (f: RestFile): DiffFile => ({
  filename: f.filename, previous: f.previous_filename ?? null, status: f.status, additions: f.additions ?? 0, deletions: f.deletions ?? 0,
  patch: f.patch ?? null, sha: f.sha ?? null,
})
export const toCommit = (c: RestCommit, repo: string): Commit => ({
  sha: c.sha, message: c.commit?.message ?? '', url: c.html_url ?? `https://github.com/${repo}/commit/${c.sha}`,
  author: c.author?.login ?? c.commit?.author?.name ?? null, login: c.author?.login ?? null,
  date: c.commit?.committer?.date ?? c.commit?.author?.date ?? '',
  ...(c.parents ? { parents: c.parents.map(p => p.sha) } : {}),
})

/* ── Commits, compares, diffs ── */

/** A page of commits on any branch, tag or sha; with `path`, only those that changed it. */
export async function commits(repo: string, ref: string, page = 1, path?: string, client?: GitHub) {
  const r = await (await gh(client)).page<RestCommit>(`/repos/${repo}/commits?sha=${encodeURIComponent(ref)}${path ? `&path=${encodeURIComponent(path)}` : ''}`, page, 40)
  return { items: r.items.map(c => toCommit(c, repo)), more: r.more }
}

export async function commit(repo: string, sha: string, client?: GitHub): Promise<CommitDetail> {
  const c = (await (await gh(client)).call<RestCommit>('GET', `/repos/${repo}/commits/${encodeURIComponent(sha)}`))!
  return {
    ...toCommit(c, repo), parents: (c.parents ?? []).map(p => p.sha), additions: c.stats?.additions ?? 0, deletions: c.stats?.deletions ?? 0,
    files: (c.files ?? []).map(toDiffFile), verified: !!c.commit?.verification?.verified,
  }
}

/** What `head` has that `base` doesn't (and the other way round). */
export async function compare(repo: string, base: string, head: string, client?: GitHub): Promise<Compare> {
  const c = (await (await gh(client)).call<RestCompare>('GET', `/repos/${repo}/compare/${enc(base)}...${enc(head)}`))!
  return {
    status: c.status, ahead: c.ahead_by ?? 0, behind: c.behind_by ?? 0, url: c.html_url,
    commits: (c.commits ?? []).map(x => toCommit(x, repo)).reverse(), files: (c.files ?? []).map(toDiffFile),
  }
}

/** A pull request's changed files: up to 300 (GitHub gives no more than 3000, and nobody reads them all here). */
export async function pullFiles(repo: string, number: number, client?: GitHub): Promise<DiffFile[]> {
  const g = await gh(client)
  const out: DiffFile[] = []
  for (let page = 1; page <= 3; page++) {
    const r = await g.page<RestFile>(`/repos/${repo}/pulls/${number}/files`, page, 100)
    out.push(...r.items.map(toDiffFile))
    if (!r.more) break
  }
  return out
}

export async function pullCommits(repo: string, number: number, client?: GitHub): Promise<Commit[]> {
  const r = await (await gh(client)).page<RestCommit>(`/repos/${repo}/pulls/${number}/commits`, 1, 100)
  return r.items.map(c => toCommit(c, repo))
}

/* ── Code ── */

/** Every file and folder at a branch, tag or sha. `truncated`: the repo is too big for one answer. */
export async function tree(repo: string, ref: string, client?: GitHub): Promise<{ items: TreeItem[]; truncated: boolean }> {
  const t = (await (await gh(client)).call<RestTree>('GET', `/repos/${repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`, undefined, [404, 409]))
  if (!t) return { items: [], truncated: false }
  return { items: (t.tree ?? []).map(e => ({ path: e.path, type: e.type, sha: e.sha, size: e.size ?? null })), truncated: !!t.truncated }
}

const TEXT_LIMIT = 1_000_000
/** One file at a ref: its text, or base64 for a binary file. null when there is none. */
export async function file(repo: string, path: string, ref: string, client?: GitHub): Promise<FileContent | null> {
  const f = await (await gh(client)).call<RestContent | RestContent[]>('GET', `/repos/${repo}/contents/${enc(path)}?ref=${encodeURIComponent(ref)}`, undefined, [404])
  if (!f || Array.isArray(f) || f.type !== 'file') return null
  const base64 = (f.content ?? '').replace(/\s/g, '')
  const bytes = Uint8Array.from(atob(base64), ch => ch.charCodeAt(0))
  // Text when it decodes and has no NUL: the same test git uses.
  let text: string | null = null
  const bytesLong = f.size ?? bytes.length
  if (bytesLong <= TEXT_LIMIT && !bytes.subarray(0, 8000).includes(0)) {
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { text = null }
  }
  return { path: f.path ?? path, sha: f.sha, size: bytesLong, text, base64: text === null ? base64 : null }
}
