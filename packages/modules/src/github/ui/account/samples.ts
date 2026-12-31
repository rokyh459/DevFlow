import type { BoardView, Notification, SearchItems, SearchKind, WorkItem } from '@devflow/core/github/work'
import type { Board, Email, Gist, Invitation, Org, Package, Person, Profile, Repo } from '@devflow/core/github/account'

/** Stand-ins a ghost is drawn from before anything of the account was ever read. Nobody reads these words: only their length shows. */
const at = '2026-01-01T00:00:00Z'
const NAMES = ['dashboard', 'api-server', 'mobile-app', 'notes', 'design-system', 'dotfiles', 'website', 'worker']
const ABOUT = ['Delivers webhooks and tries again when the other side is down', 'Small tools that stay out of the way', '', 'One component with a translucent thumb and no layout width', 'Everything a new computer needs']
const about = (i: number) => ABOUT[i % ABOUT.length]

export const REPOS: Repo[] = NAMES.map((name, i) => ({
  fullName: `someone/${name}`, name, owner: 'someone', description: about(i), homepage: '', url: '', topics: [], private: i % 3 === 0, fork: false, archived: false, admin: false,
  language: 'TypeScript', stars: 0, forks: 0, issues: 0, updatedAt: at, issuesOn: true, wikiOn: false, projectsOn: false, discussionsOn: false, deleteMerged: null, autoMerge: null,
}))
export const GISTS: Gist[] = NAMES.slice(0, 4).map((name, i) => ({ id: name, description: `${name} in five lines`, public: i % 2 === 0, url: '', files: [{ name: `${name}.ts`, language: 'TypeScript', size: 1 }], comments: 0, updatedAt: at }))
export const BOARDS: Board[] = NAMES.slice(0, 3).map((name, i) => ({ id: name, number: i, title: `${name} launch`, about: about(i), url: name, closed: false, private: i === 0, items: 12, updatedAt: at }))
export const PACKAGES: Package[] = NAMES.slice(0, 3).map((name, i) => ({ id: i, name, type: 'container', private: false, repo: `someone/${name}`, url: '', versions: 12, updatedAt: at }))
export const ORGS: Org[] = NAMES.slice(0, 3).map((login, i) => ({ login, description: about(i), avatar: null, url: '', member: true, repos: 12 }))
export const PEOPLE: Person[] = NAMES.slice(0, 6).map(login => ({ login, avatar: null, url: '' }))
export const PROFILE: Profile = {
  login: 'someone', name: 'Someone Here', bio: 'Builds small tools that stay out of the way.', company: 'Company', location: 'City, Country', blog: 'example.com', twitter: '', hireable: false,
  avatar: null, url: '', since: at, followers: 12, following: 12, pronouns: '', pins: REPOS.slice(0, 4).map(r => ({ kind: 'repo', name: r.name, fullName: r.fullName, description: ABOUT[0], url: r.name, private: false, stars: 1, forks: 0, language: { name: 'TypeScript', color: null } })),
  stars: 1, socials: [], status: null,
} as Profile
export const EMAILS: Email[] = [{ email: 'someone@example.com', primary: true, verified: true, visibility: 'private' }]
/** Most people have none waiting, so nothing is held free for them the first time. */
export const INVITATIONS: Invitation[] = []

const SENTENCES = ['The list keeps its place when you go back', 'Read old backups again', 'Sort by date on every page', 'Show what changed since last time', 'Keep the window where it was']
export const NOTIFICATIONS: Notification[] = Array.from({ length: 8 }, (_, i) => ({ id: String(i), repo: `someone/${NAMES[i]}`, title: SENTENCES[i % 5], type: i % 2 ? 'Issue' : 'PullRequest', number: 12 + i, url: '', reason: 'subscribed', unread: true, at }))
export const WORK = (pull: boolean): WorkItem[] => Array.from({ length: 8 }, (_, i) => ({ repo: `someone/${NAMES[i]}`, number: 12 + i, title: SENTENCES[i % 5], pull, state: 'open', draft: false, author: 'someone', labels: [], comments: 0, url: '', updatedAt: at }))
export const FOUND: { [K in SearchKind]: SearchItems[K][] } = {
  repos: REPOS.map(r => ({ repo: r.fullName, about: r.description, language: 'TypeScript', stars: 12, private: false, archived: false, url: '', updatedAt: at })), issues: WORK(false),
  code: NAMES.slice(0, 5).map(n => ({ repo: `someone/${n}`, path: `src/${n}/index.ts`, url: '', lines: ['export const list = await read(path)\nfor (const item of list) show(item)'] })), users: NAMES.map(login => ({ login, avatar: null, org: false, url: '' })),
}
export const BOARD: BoardView = {
  id: '', title: 'Dashboard launch', about: '', url: '', closed: false, canEdit: true, total: 9, fields: [{ id: 'f', name: 'Status', type: 'choice', options: ['Todo', 'In Progress', 'Done'].map(name => ({ id: name, name, color: 'GRAY' })) }],
  items: Array.from({ length: 9 }, (_, i) => ({ id: String(i), kind: 'issue', title: SENTENCES[i % 5], repo: 'someone/dashboard', number: i + 1, state: 'open', url: '', assignees: [], values: { Status: ['Todo', 'In Progress', 'Done'][i % 3] } })),
}
