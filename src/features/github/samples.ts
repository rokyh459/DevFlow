import type { Alert, Collaborator, Discussion, DiscussionDetail, Protection } from '../../core/github/safety'
import type { Artifact, CommitDetail, Compare, Contributor, FolderCommits, GhMilestone, IssueComment, Job, Label, ReleaseDetail, Run, Tag, TreeItem, FileContent } from '../../core/github/reads'
import type { DiffFile } from '../../core/github/reads'
import { COMMITS, SNAP } from '../../app/samples'

/* Stand-ins for what is read from GitHub one by one (app/samples.ts has the rest, and says what they are for). */
const WORDS = ['export const list = await read(path)', 'for (const item of list) {', '  if (item.done) continue', '  show(item, { at: now })', '}', '', 'return list.length']
const at = SNAP.at

export const FILES: DiffFile[] = ['src/app/list.ts', 'src/app/view.tsx', 'README.md'].map(filename => ({
  filename, previous: null, status: 'modified', additions: 3, deletions: 1, sha: null,
  patch: `@@ -1,6 +1,8 @@\n ${WORDS[0]}\n-${WORDS[1]}\n+${WORDS[1]}\n+${WORDS[2]}\n+${WORDS[3]}\n ${WORDS[4]}\n \n ${WORDS[6]}`,
}) as DiffFile)
/** As many as are known to have changed. */
export const filesOf = (n: number): DiffFile[] => Array.from({ length: Math.min(Math.max(1, n), 20) }, (_, i) => (FILES[i] ?? { ...FILES[i % 3], filename: `src/part-${i}/${FILES[i % 3].filename}` }))
export const COMMIT: CommitDetail = { ...COMMITS[0], parents: [COMMITS[1].sha], additions: 9, deletions: 3, files: FILES, verified: false }
export const COMPARE: Compare = { status: 'ahead', ahead: 3, behind: 0, commits: COMMITS.slice(0, 3), files: FILES, url: '' }
export const COMMENTS: IssueComment[] = [0, 1].map(id => ({ id, author: 'someone', body: 'This does what it says. One thing to look at before it goes in: the order of the list.', at, edited: false, reactions: {} }))
export const RELEASE: ReleaseDetail = { id: 0, name: 'v1.4.0', tag: 'v1.4.0', target: 'main', url: '', author: 'someone', draft: false, prerelease: false, at, assets: [],
  body: '## What changed\n\n- The list keeps its place when you go back\n- Sorting by date works on every page\n- Old backups can be read again\n' }
export const LABELS: Label[] = ['bug', 'documentation', 'enhancement', 'good first issue', 'help wanted', 'question'].map(name => ({ name, color: '888888', description: 'What this label is used for' }))
export const MILESTONES: GhMilestone[] = ['First release', 'Second release', 'Later'].map((title, number) => ({ number, title, description: '', state: 'open', due: null, open: 4, closed: 4, url: '' }))
export const TAGS: Tag[] = Array.from({ length: 6 }, (_, i) => ({ name: `v1.${6 - i}.0`, sha: COMMITS[i].sha }))
export const RUNS: Run[] = COMMITS.slice(0, 10).map((c, i) => ({ id: i, name: 'Build', title: c.message, workflowId: 0, branch: 'main', sha: c.sha, event: 'push', actor: 'someone', status: 'completed', conclusion: 'success', number: 120 - i, attempt: 1, at: c.date, updated: c.date, url: '', pr: null }))
export const JOBS: Job[] = ['build', 'lint', 'test on linux'].map((name, id) => ({ id, name, status: 'completed', conclusion: 'success', started: at, completed: at, url: '', steps: [] }))
export const ARTIFACTS: Artifact[] = []
export const LOG = WORDS.concat(WORDS).filter(Boolean).join('\n')
export const DETAILS = [{ label: 'Changes', text: '4 files, +120 −12, up to commit 1111111' }, { label: 'Checks', text: 'All pass' }]
export const README = `<h1>Dashboard</h1><p>${'Small tools that stay out of the way, made to be read at a glance. '.repeat(3)}</p><h2>Start</h2><p>${'Install it, then open the page it names. '.repeat(3)}</p><ul><li>It keeps its place</li><li>It reads every page</li><li>It works offline</li></ul><h2>Settings</h2><p>${'Each one says what it does and what happens when it is off. '.repeat(3)}</p>`
export const FILE = (path: string): FileContent & { text: string } => ({ path, sha: '', size: 1200, base64: null, text: Array.from({ length: 24 }, (_, i) => WORDS[i % WORDS.length]).join('\n') })
const NAMES = ['src', 'docs', 'tests', 'README.md', 'package.json', 'tsconfig.json', 'LICENSE', 'index.html']
/** The folder a path is in (or is), with the file itself when the path names one. */
export const treeAround = (path: string): TreeItem[] => {
  const file = /[^/.]\.\w+$/.test(path), folder = file ? path.split('/').slice(0, -1).join('/') : path
  const parents = folder.split('/').filter(Boolean).map((_, i, all) => all.slice(0, i + 1).join('/')).map(p => ({ path: p, type: 'tree' as const, sha: p, size: null }))
  const here = NAMES.map((name, i) => ({ path: folder ? `${folder}/${name}` : name, type: i < 3 ? 'tree' as const : 'blob' as const, sha: name, size: i < 3 ? null : 1200 }))
  return [...parents, ...here, ...(file && !here.some(x => x.path === path) ? [{ path, type: 'blob' as const, sha: path, size: 1200 }] : [])]
}
export const lastOf = (paths: string[]): FolderCommits => ({ head: COMMITS[0], total: 240, byPath: Object.fromEntries(paths.map((p, i) => [p, COMMITS[i % COMMITS.length]])) }) as FolderCommits

/** Five years of weeks, so every period has the bars it will have. `people`: how many the repo is known to have. */
export const contributors = (people: number): Contributor[] => Array.from({ length: Math.max(1, people) }, (_, p) => {
  const now = Date.now(), weeks = Array.from({ length: 104 }, (_, i) => ({ at: now - (103 - i) * 7 * 86_400_000, commits: 4 + ((i * 7 + p) % 9), additions: 300 + ((i * 131) % 700), deletions: 120 + ((i * 71) % 300) }))
  const sum = (k: 'commits' | 'additions' | 'deletions') => weeks.reduce((n, w) => n + w[k], 0)
  return { login: `someone-${p}`, avatar: null, commits: sum('commits'), additions: sum('additions'), deletions: sum('deletions'), weeks }
})

export const ALERTS: Alert[] = ['A crafted request can read other files', 'Text is written to the page unescaped', 'A long input takes forever'].map((title, i) => ({ kind: 'dependency', number: i, open: true, severity: 'high', title, where: 'package-lock.json', what: 'some-package < 2.1.0', fixedIn: '2.1.0', url: '', at, closedAs: null }))
export const DISCUSSIONS: Discussion[] = ['How do you run this behind a proxy?', 'Ideas for the next release', 'Show what you made with it'].map((title, i) => ({ number: i + 1, title, category: 'General', answerable: false, answered: false, closed: false, author: 'someone', comments: 4, votes: 0, url: '', updatedAt: at }))
export const DISCUSSION: DiscussionDetail = { ...DISCUSSIONS[0], id: '', at, body: 'It works here, but not behind the proxy at work. What has to be set so it finds its way out?', thread: COMMENTS.map(c => ({ id: String(c.id), author: c.author, body: c.body, at, answer: false, canAnswer: false, replies: [] })) }
export const PEOPLE: Collaborator[] = ['someone', 'another'].map((login, i) => ({ login, avatar: null, access: i ? 'push' : 'admin', invitation: null }))
export const RULES: Protection = { on: true, reviews: 1, staleReviews: false, checks: ['build'], upToDate: false, conversations: false, linear: false, admins: false, forcePush: false, deletion: false }
export const VARIABLES = { variables: [{ name: 'NODE_VERSION', value: '22', updatedAt: at }], secrets: [{ name: 'DEPLOY_TOKEN', updatedAt: at }] }
