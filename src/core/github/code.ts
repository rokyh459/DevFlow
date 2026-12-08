import { getAuth } from '../session'

/** Read-only views of a linked code repo: open issues and PRs, recent commits. Uses the same token as sync. */

export interface IssueSummary {
  number: number
  title: string
  url: string
  isPr: boolean
  state: string
  author: string | null
  updatedAt: string
  labels: string[]
  draft?: boolean
  assignees: string[]
  comments: number
  repo: string
}

export interface CommitSummary {
  sha: string
  message: string
  url: string
  author: string | null
  date: string
  repo: string
}

async function gh<T>(path: string): Promise<T> {
  const auth = await getAuth()
  const res = await fetch(`https://api.github.com${path}`, {
    headers: {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(auth ? { Authorization: `Bearer ${auth.token}` } : {}),
    },
    // GitHub allows 60s of caching; revalidate (cheap, ETag) so a just-opened issue shows up.
    cache: 'no-cache',
  })
  if (res.status === 404) throw new Error(auth ? 'Repo not found, or your token can’t read it. Add it to the token’s repository access.' : 'Repo not found. If it’s private, connect GitHub in Settings.')
  if ((res.status === 403 || res.status === 429) && res.headers.get('x-ratelimit-remaining') === '0') {
    throw new Error(auth ? 'GitHub rate limit reached. Try again in a few minutes.' : 'GitHub’s limit for requests without a token is reached. Connect GitHub in Settings to keep going.')
  }
  if (res.status === 401) throw new Error('GitHub rejected the token. Reconnect in Settings.')
  if (!res.ok) throw new Error(`GitHub: ${res.status} ${res.statusText}`)
  return res.json()
}

export async function listIssues(fullName: string): Promise<IssueSummary[]> {
  const items = await gh<any[]>(`/repos/${fullName}/issues?state=open&per_page=50&sort=updated`)
  return items.map(i => ({
    number: i.number, title: i.title, url: i.html_url, isPr: !!i.pull_request, state: i.state,
    author: i.user?.login ?? null, updatedAt: i.updated_at, labels: (i.labels ?? []).map((l: any) => l.name), draft: i.draft,
    assignees: (i.assignees ?? []).map((a: any) => a.login), comments: i.comments ?? 0, repo: fullName,
  }))
}

export async function listCommits(fullName: string): Promise<CommitSummary[]> {
  const items = await gh<any[]>(`/repos/${fullName}/commits?per_page=20`)
  return items.map(c => ({
    sha: c.sha, message: c.commit.message.split('\n')[0], url: c.html_url,
    author: c.author?.login ?? c.commit.author?.name ?? null, date: c.commit.author?.date, repo: fullName,
  }))
}

/** Linked repos are read on every visit to Repositories / Issues; keep answers briefly so switching pages is instant. */
const cache = new Map<string, { at: number; value: Promise<unknown> }>()
export function cached<T>(key: string, load: () => Promise<T>, { fresh = false, ttlMs = 60_000 } = {}): Promise<T> {
  const hit = cache.get(key)
  if (!fresh && hit && Date.now() - hit.at < ttlMs) return hit.value as Promise<T>
  const value = load()
  cache.set(key, { at: Date.now(), value })
  value.catch(() => cache.delete(key))
  return value
}

export interface RepoOverview {
  repo: string
  issues: IssueSummary[]
  commits: CommitSummary[]
  error: string | null
}

/** Open issues/PRs and recent commits for each repo; one failing repo doesn't hide the others. */
export async function overview(repos: string[], fresh = false): Promise<RepoOverview[]> {
  return Promise.all(repos.map(async repo => {
    try {
      const [issues, commits] = await Promise.all([
        cached(`issues:${repo}`, () => listIssues(repo), { fresh }),
        cached(`commits:${repo}`, () => listCommits(repo), { fresh }),
      ])
      return { repo, issues, commits, error: null }
    } catch (e) {
      return { repo, issues: [], commits: [], error: (e as Error).message }
    }
  }))
}
