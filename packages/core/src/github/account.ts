import { type GitHub } from './client'
import { github } from './token'
import { nodesOf, type Nodes, type ViewerAnswer } from './wire/graph'
import type {
  RestAccount, RestEmail, RestGist, RestInvitation, RestMembership, RestPackage, RestRepo, RestSocial, RestUser,
} from './wire/repos'

/** The person's own GitHub account: their profile page, and the lists behind its tabs. Read when someone looks, never stored. */

const gh = async (client?: GitHub) => client ?? await github()

export interface Social { provider: string; url: string }
export interface Status { emoji: string; message: string; busy: boolean; expiresAt: string | null }
export interface Pin { kind: 'repo' | 'gist'; name: string; fullName: string; description: string; url: string; private: boolean; stars: number; forks: number; language: { name: string; color: string | null } | null }
export interface Profile {
  login: string; name: string; bio: string; company: string; location: string; blog: string; twitter: string; hireable: boolean
  avatar: string | null; url: string; since: string | null
  followers: number; following: number
  pronouns: string; pins: Pin[]; stars: number | null; socials: Social[]
  /** undefined: GitHub didn't say. */
  status: Status | null | undefined
}

const MORE = `query{viewer{pronouns starredRepositories{totalCount} pinnedItems(first:6,types:[REPOSITORY,GIST]){nodes{__typename
  ... on Repository{name nameWithOwner description url isPrivate stargazerCount forkCount primaryLanguage{name color}}
  ... on Gist{gistName:name gistAbout:description url isPublic stargazerCount}}}}}`
interface PinNode {
  __typename: string; url: string; stargazerCount?: number
  gistName: string; gistAbout?: string | null; isPublic?: boolean
  name: string; nameWithOwner: string; description?: string | null; isPrivate?: boolean; forkCount?: number; primaryLanguage?: Pin['language']
}
interface More { pronouns?: string | null; starredRepositories?: { totalCount: number }; pinnedItems?: Nodes<PinNode> }
interface StatusNode { emoji?: string | null; emojiHTML?: string | null; message?: string | null; indicatesLimitedAvailability?: boolean; expiresAt?: string | null }
const STATUS = 'query{viewer{status{emoji emojiHTML message indicatesLimitedAvailability expiresAt}}}'

/** GitHub gives the emoji as a name (":wave:") and as HTML with the character in it. */
const emojiOf = (s: StatusNode) => String(s.emojiHTML ?? '').replace(/<[^>]*>/g, '').trim() || s.emoji || ''

export async function profile(client?: GitHub): Promise<Profile> {
  const g = await gh(client)
  const [user, more, status, socials] = await Promise.all([
    g.call<RestAccount>('GET', '/user'),
    // Each of these may be refused on its own (an older sign-in, a fine-grained token): the rest still shows.
    g.graphql<ViewerAnswer<More>>(MORE, {}).catch(() => null), g.graphql<ViewerAnswer<{ status?: StatusNode | null }>>(STATUS, {}).catch(() => null),
    g.call<RestSocial[]>('GET', '/user/social_accounts').catch(() => null),
  ])
  const u = user!, v = more?.viewer, s = status?.viewer
  return {
    login: u.login, name: u.name ?? '', bio: u.bio ?? '', company: u.company ?? '', location: u.location ?? '', blog: u.blog ?? '', twitter: u.twitter_username ?? '', hireable: !!u.hireable,
    avatar: u.avatar_url ?? null, url: u.html_url ?? `https://github.com/${u.login}`, since: u.created_at ?? null,
    followers: u.followers ?? 0, following: u.following ?? 0,
    pronouns: v?.pronouns ?? '', stars: v?.starredRepositories?.totalCount ?? null,
    pins: nodesOf(v?.pinnedItems).map((n): Pin => n.__typename === 'Gist'
      ? { kind: 'gist', name: n.gistAbout || n.gistName, fullName: n.gistName, description: '', url: n.url, private: n.isPublic === false, stars: n.stargazerCount ?? 0, forks: 0, language: null }
      : { kind: 'repo', name: n.name, fullName: n.nameWithOwner, description: n.description ?? '', url: n.url, private: !!n.isPrivate, stars: n.stargazerCount ?? 0, forks: n.forkCount ?? 0, language: n.primaryLanguage ?? null }),
    socials: (Array.isArray(socials) ? socials : []).map(x => ({ provider: x.provider, url: x.url })),
    status: !s ? undefined : s.status ? { emoji: emojiOf(s.status), message: s.status.message ?? '', busy: !!s.status.indicatesLimitedAvailability, expiresAt: s.status.expiresAt ?? null } : null,
  }
}

export interface Repo {
  fullName: string; name: string; owner: string; description: string; homepage: string; url: string; topics: string[]
  private: boolean; fork: boolean; archived: boolean; admin: boolean; language: string | null; stars: number; forks: number; issues: number
  updatedAt: string; issuesOn: boolean; wikiOn: boolean; projectsOn: boolean; discussionsOn: boolean; deleteMerged: boolean | null; autoMerge: boolean | null
}
export const toRepo = (r: RestRepo): Repo => ({
  fullName: r.full_name, name: r.name ?? r.full_name.split('/')[1], owner: r.owner?.login ?? r.full_name.split('/')[0], description: r.description ?? '', homepage: r.homepage ?? '', url: r.html_url ?? `https://github.com/${r.full_name}`,
  topics: r.topics ?? [], private: !!r.private, fork: !!r.fork, archived: !!r.archived, admin: !!r.permissions?.admin, language: r.language ?? null, stars: r.stargazers_count ?? 0, forks: r.forks_count ?? 0, issues: r.open_issues_count ?? 0,
  updatedAt: r.pushed_at ?? r.updated_at ?? '', issuesOn: r.has_issues !== false, wikiOn: !!r.has_wiki, projectsOn: !!r.has_projects, discussionsOn: !!r.has_discussions, deleteMerged: r.delete_branch_on_merge ?? null, autoMerge: r.allow_auto_merge ?? null,
})

/** A REST list to its end, or to `pages` × 100. */
async function every<T>(path: string, pages: number, client?: GitHub) {
  const g = await gh(client), out: T[] = []
  for (let page = 1; page <= pages; page++) {
    const r = await g.page<T>(path, page, 100)
    out.push(...r.items)
    if (!r.more) break
  }
  return out
}

/** Every repo the person owns or works in, the latest pushed first. */
export const repos = async (client?: GitHub) => (await every<RestRepo>('/user/repos?sort=pushed', 10, client)).map(toRepo)
/** One repo with its settings: the list leaves some of them out. */
export const repo = async (fullName: string, client?: GitHub) => toRepo((await (await gh(client)).call<RestRepo>('GET', `/repos/${fullName}`))!)
export async function stars(page: number, client?: GitHub) {
  const r = await (await gh(client)).page<RestRepo>('/user/starred', page, 100)
  return { items: r.items.map(toRepo), more: r.more }
}

export interface GistFile { name: string; language: string | null; size: number; /** Only when one gist is read; null when GitHub cut it short. */ content?: string | null }
export interface Gist { id: string; description: string; public: boolean; url: string; files: GistFile[]; comments: number; updatedAt: string }
const toGist = (x: RestGist): Gist => ({
  id: x.id, description: x.description ?? '', public: !!x.public, url: x.html_url, comments: x.comments ?? 0, updatedAt: x.updated_at ?? '',
  files: Object.values(x.files ?? {}).map(f => ({
    name: f.filename, language: f.language ?? null, size: f.size ?? 0, ...(f.content !== undefined ? { content: f.truncated ? null : f.content } : {}) })),
})
export const gistTitle = (g: Gist) => g.description || g.files[0]?.name || 'Untitled gist'
export const gists = async (client?: GitHub) => (await every<RestGist>('/gists', 5, client)).map(toGist)
export const gist = async (id: string, client?: GitHub) => toGist((await (await gh(client)).call<RestGist>('GET', `/gists/${encodeURIComponent(id)}`))!)

export interface Org { login: string; description: string; avatar: string | null; url: string; /** A member, or only invited to some of its repos. */ member: boolean; repos: number }
/**
 * GitHub leaves an organization that hasn't approved DevFlow out of its list, without a word. So the public memberships
 * and the owners of the repos the person works in are looked at too.
 */
export async function orgs(client?: GitHub): Promise<Org[]> {
  const g = await gh(client)
  let refused: unknown
  const part = <T>(p: Promise<T[]>) => p.catch((e): T[] => { refused ??= e; return [] })
  const [mine, shown, work] = await Promise.all([
    part(every<RestUser>('/user/orgs', 3, g)),
    part(g.call<RestAccount>('GET', '/user').then(u => every<RestUser>(`/users/${u!.login}/orgs`, 3, g))), part(every<RestRepo>('/user/repos?sort=pushed', 10, g)),
  ])
  const by = new Map<string, Org>()
  const add = (o: RestUser, member: boolean) => {
    const key = o.login.toLowerCase()
    if (!by.has(key)) by.set(key, { login: o.login, description: o.description ?? '', avatar: o.avatar_url ?? null, url: `https://github.com/${o.login}`, member, repos: 0 })
    return by.get(key)!
  }
  for (const o of [...mine, ...shown]) add(o, true)
  for (const r of work) if (r.owner?.type === 'Organization') add(r.owner, false).repos++
  if (!by.size && refused) throw refused
  return [...by.values()].sort((a, b) => Number(b.member) - Number(a.member) || a.login.localeCompare(b.login))
}

/** Someone asks the person to join. A repo's can be answered from here, an organization's only on its own page on github.com. */
export interface Invitation { kind: 'repo' | 'org'; name: string; about: string; private: boolean; by: string | null; avatar: string | null; /** What they may do there: write, admin, member… */ access: string; url: string; at: string }
/** The invitations that still wait for an answer, the newest first, organizations before repos. */
export async function invitations(client?: GitHub): Promise<Invitation[]> {
  const g = await gh(client)
  const [orgs, repos] = await Promise.all([
    // An older sign-in may not see these: the repos still show.
    every<RestMembership>('/user/memberships/orgs?state=pending', 1, g).catch(() => []), every<RestInvitation>('/user/repository_invitations', 3, g),
  ])
  return [
    ...orgs.filter(o => o.state === 'pending').map((o): Invitation => ({ kind: 'org', name: o.organization.login, about: o.organization.description ?? '', private: false, by: null, avatar: o.organization.avatar_url ?? null, access: o.role ?? 'member', url: `https://github.com/orgs/${o.organization.login}/invitation`, at: '' })),
    ...repos.filter(r => !r.expired).map((r): Invitation => ({ kind: 'repo', name: r.repository.full_name, about: r.repository.description ?? '', private: !!r.repository.private, by: r.inviter?.login ?? null, avatar: r.repository.owner?.avatar_url ?? null, access: r.permissions ?? 'read', url: r.html_url ?? `https://github.com/${r.repository.full_name}/invitations`, at: r.created_at ?? '' }))
      .sort((a, b) => b.at.localeCompare(a.at)),
  ]
}
/** Found by the repo's name, so what is answered is what the person was shown. */
export async function answerInvitation(repo: string, accept: boolean, client: GitHub) {
  const it = (await every<RestInvitation>('/user/repository_invitations', 3, client)).find(r => !r.expired && r.repository.full_name.toLowerCase() === repo.toLowerCase())
  if (!it) throw new Error(`There is no open invitation to ${repo}. It may have been taken back or answered already.`)
  await client.call(accept ? 'PATCH' : 'DELETE', `/user/repository_invitations/${it.id}`)
}

export interface Person { login: string; avatar: string | null; url: string }
const toPerson = (p: RestUser): Person => ({ login: p.login, avatar: p.avatar_url ?? null, url: p.html_url ?? `https://github.com/${p.login}` })
export const followers = async (client?: GitHub) => (await every<RestUser>('/user/followers', 10, client)).map(toPerson)
export const following = async (client?: GitHub) => (await every<RestUser>('/user/following', 10, client)).map(toPerson)

export interface Board { /** For opening it (work.ts). */ id: string; number: number; title: string; about: string; url: string; closed: boolean; private: boolean; items: number; updatedAt: string }
const BOARDS = 'query{viewer{projectsV2(first:100,orderBy:{field:UPDATED_AT,direction:DESC}){nodes{id number title shortDescription url closed public updatedAt items{totalCount}}}}}'
interface BoardNode {
  id: string; number: number; title: string; shortDescription?: string | null; url: string; closed?: boolean; public?: boolean; updatedAt: string; items?: { totalCount: number }
}
export const boards = async (client?: GitHub): Promise<Board[]> => nodesOf((await (await gh(client)).graphql<ViewerAnswer<{ projectsV2?: Nodes<BoardNode> }>>(BOARDS, {})).viewer?.projectsV2)
  .map(b => ({
      id: b.id, number: b.number, title: b.title, about: b.shortDescription ?? '', url: b.url, closed: !!b.closed, private: !b.public, items: b.items?.totalCount ?? 0, updatedAt: b.updatedAt }))

export interface Package { id: number; name: string; type: string; private: boolean; repo: string | null; url: string; versions: number; updatedAt: string }
const TYPES = ['container', 'npm', 'docker', 'maven', 'nuget', 'rubygems']
/** GitHub lists packages one kind at a time. */
export const packages = async (client?: GitHub): Promise<Package[]> => (await Promise.all(TYPES.map(t => every<RestPackage>(`/user/packages?package_type=${t}`, 3, client)))).flat()
  .map(p => ({ id: p.id, name: p.name, type: p.package_type, private: p.visibility !== 'public', repo: p.repository?.full_name ?? null, url: p.html_url, versions: p.version_count ?? 0, updatedAt: p.updated_at ?? '' }))
  .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))

export interface Email { email: string; primary: boolean; verified: boolean; visibility: 'public' | 'private' | null }
export const emails = async (client?: GitHub): Promise<Email[]> => (await every<RestEmail>('/user/emails', 1, client)).map(e => ({ email: e.email, primary: !!e.primary, verified: !!e.verified, visibility: e.visibility ?? null }))
