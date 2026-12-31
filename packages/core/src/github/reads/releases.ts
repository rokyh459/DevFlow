import type { GitHub } from '../client'
import type { RestRelease, RestReleaseNotes, RestTag } from '../wire/code'
import { gh } from './cache'
import type { Tag } from './code'

export interface ReleaseDetail {
  id: number; name: string; tag: string; target: string; body: string; url: string; author: string | null
  draft: boolean; prerelease: boolean; at: string
  assets: { id: number; name: string; size: number; downloads: number; url: string }[]
}

/* ── Tags and releases ── */

export async function tags(repo: string, page = 1, client?: GitHub) {
  const r = await (await gh(client)).page<RestTag>(`/repos/${repo}/tags`, page, 100)
  return { items: r.items.map((t): Tag => ({ name: t.name, sha: t.commit?.sha })), more: r.more }
}

export const toRelease = (r: RestRelease): ReleaseDetail => ({
  id: r.id, name: r.name || r.tag_name, tag: r.tag_name, target: r.target_commitish, body: r.body ?? '', url: r.html_url, author: r.author?.login ?? null,
  draft: !!r.draft, prerelease: !!r.prerelease, at: r.published_at ?? r.created_at,
  assets: (r.assets ?? []).map(a => ({ id: a.id, name: a.name, size: a.size, downloads: a.download_count ?? 0, url: a.browser_download_url })),
})
export async function releases(repo: string, page = 1, client?: GitHub) {
  const r = await (await gh(client)).page<RestRelease>(`/repos/${repo}/releases`, page, 30)
  return { items: r.items.map(toRelease), more: r.more }
}
export async function releaseByTag(repo: string, tag: string, client?: GitHub): Promise<ReleaseDetail | null> {
  const r = await (await gh(client)).call<RestRelease>('GET', `/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`, undefined, [404])
  return r && toRelease(r)
}

/** The notes GitHub would write for a release on `tag` (from `target` when the tag is new), since the previous one. */
export async function generateNotes(repo: string, tag: string, target?: string, previous?: string, client?: GitHub): Promise<{ name: string; body: string }> {
  const r = (await (await gh(client)).call<RestReleaseNotes>('POST', `/repos/${repo}/releases/generate-notes`, { tag_name: tag, target_commitish: target, previous_tag_name: previous }))!
  return { name: r.name ?? tag, body: r.body ?? '' }
}
