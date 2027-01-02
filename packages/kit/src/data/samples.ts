import { handoffBody } from '@devflow/core/model/handoff'
import { ENTITY_SCHEMAS, type EntityType, type Project, type Task, type TypeMap } from '@devflow/core/model/schemas'
import type { Commit, RepoSnapshot } from '@devflow/core/github/repo'

/**
 * Stand-ins the skeletons are drawn from (ui/Ghost.tsx): inside one, the data hooks answer with these. Nobody reads
 * the words: only their length and how many there are shows. Nothing here reaches the database.
 */
const DAY = 86_400_000
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString()
const TITLES = ['Show the changes of a pull request', 'Keep the list where it was', 'Read more than one page of results from the server', 'Sort by date', 'Make the settings page work on a phone', 'Remember the last view', 'Write the release notes', 'Check that an old backup can still be read']
const TEXT = 'It remembers where the list was, so going back does not start from the top again. The order stays the same too, also after something is added or taken away.'

const make = <T extends EntityType>(type: T, i: number, fields: object): TypeMap[T] =>
  ENTITY_SCHEMAS[type].parse({ id: `${type}-${i}`, createdAt: ago(i + 1), updatedAt: ago(i + 1), order: i, ...fields }) as TypeMap[T]
const title = (i: number) => TITLES[i % TITLES.length]

const PROJECTS: Project[] = ['Dashboard', 'Mobile app', 'Design system', 'Website'].map((name, i) =>
  make('project', i, { name, key: `AB${i}`, goal: 'People find what they need without asking anyone for it.', repo: `someone/${name.toLowerCase().replace(' ', '-')}` }))
const STATES = ['In Progress', 'In Progress', 'Todo', 'Todo', 'Todo', 'Todo', 'Todo', 'Done', 'Done', 'Done'] as const
const tasksOf = (projectId: string | null, from = 0): Task[] => STATES.map((status, i) =>
  make('task', from + i, { projectId, number: projectId ? i + 100 : null, title: title(i), status, milestoneId: projectId && i < 8 ? `milestone-${i % 3}` : null, completedAt: status === 'Done' ? ago(i) : null }))
export const TASKS: Task[] = [...PROJECTS.flatMap((p, i) => tasksOf(p.id, i * 10)), ...tasksOf(null, 90).slice(2, 7)]

const phases = (projectId: string) => [0, 1].map(i => make('phase', i, { projectId, title: i ? 'Release it' : 'Build the first part', goal: 'Someone else can use it without help.' }))
const milestones = (projectId: string) => [0, 1, 2].map(i => make('milestone', i, { projectId, phaseId: `phase-${i >> 1}`, title: title(i + 2), finishLine: TEXT.slice(0, 80) }))
/** A whole plan for one project. */
export const planOf = (projectId: string) => ({ phases: phases(projectId), milestones: milestones(projectId), tasks: tasksOf(projectId) })

const today = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` })()
const line = (kind: string, i: number, amount: number) => [`${kind}-${i}`, { kind, title: title(i).slice(0, 14), amount, order: i, categoryId: kind === 'budget' ? `moneyCategory-${i}` : null }]
const MONEY = {
  moneyPlan: [make('moneyPlan', 0, {
    month: today.slice(0, 7),
    lines: Object.fromEntries([line('income', 0, 250_000), ...[0, 1, 2].map(i => line('bill', i, 45_000)), ...[0, 1, 2].map(i => line('budget', i, 30_000))]),
  })],
  moneyTemplate: [],
  moneyDebt: ['Someone', 'Another'].map((person, i) => make('moneyDebt', i, { person, way: i ? 'borrowed' : 'lent', currency: 'USD', opening: 50_000 })),
  moneyGoal: ['Holiday', 'New laptop'].map((name, i) => make('moneyGoal', i, { name, target: 150_000, log: { a: { date: today, amount: 40_000 } } })),
  moneyAccount: ['Cash', 'Bank'].map((name, i) => make('moneyAccount', i, { name, currency: 'USD', opening: 250_000 })),
  moneyCategory: ['Food', 'Transport', 'Home', 'Bills', 'Health'].map((name, i) => make('moneyCategory', i, { name })),
  moneyEntry: Array.from({ length: 8 }, (_, i) => make('moneyEntry', i, {
    date: today, title: title(i).slice(0, 22),
    money: { kind: 'expense', accountId: 'moneyAccount-0', currency: 'USD', amount: 4_500, parts: [{ categoryId: `moneyCategory-${i % 5}`, amount: 4_500 }] },
  })),
}

/** By type, as if they were everything in the database. */
export const STAND_IN: { [T in EntityType]: TypeMap[T][] } = {
  project: PROJECTS, phase: phases(PROJECTS[0].id), milestone: milestones(PROJECTS[0].id), task: TASKS, status: [], folder: [],
  note: [
    ...[0, 1, 2, 3, 4, 5].map(i => make('note', i, { projectId: PROJECTS[0].id, title: title(i), body: i % 2 ? TEXT : TEXT.slice(0, 90) })),
    ...[6, 7, 8].map(i => make('note', i, { projectId: PROJECTS[0].id, kind: 'handoff', title: 'Handoff', body: handoffBody({ done: TEXT, next: TEXT.slice(0, 80) }) })),
  ],
  doc: [0, 1, 2, 3, 4, 5].map(i => make('doc', i, { projectId: PROJECTS[0].id, title: title(i), template: 'plan', body: TEXT })),
  snippet: [0, 1, 2, 3].map(i => make('snippet', i, { title: title(i), language: 'typescript', body: ['const list = await read()', 'for (const item of list) {', '  if (item.done) continue', '  show(item)', '}'].join('\n') })),
  request: [],
  collection: [],
  routine: ['Morning', 'Start of work', 'Evening'].map((name, i) => make('routine', i, { title: name, time: '07:00' })),
  habit: Array.from({ length: 11 }, (_, i) => make('habit', i, { title: title(i).slice(0, 24), routineId: i < 9 ? `routine-${i % 3}` : null, minutes: 10 })),
  day: [], journal: [], template: [], secret: [],
  place: ['Website', 'API'].map((name, i) => make('place', i, { projectId: PROJECTS[0].id, name, platform: 'Vercel', url: 'https://example.com', branch: 'main', how: TEXT })),
  deploy: [0, 1, 2, 3].map(i => make('deploy', i, { projectId: PROJECTS[0].id, placeId: `place-${i % 2}`, version: `1.${i}.0`, at: ago(i) })),
  ...MONEY,
}

export const COMMITS: Commit[] = Array.from({ length: 12 }, (_, i) => ({ sha: `${i}`.repeat(40).slice(0, 40), message: title(i), url: '', author: 'someone', login: 'someone', date: ago(i), parents: [`${i + 1}`.repeat(40).slice(0, 40)] }))
const NOW = new Date().toISOString()
/** A repo as it was just read. `at` is now, so nothing thinks it is time to read it again. */
export const SNAP: RepoSnapshot = {
  repo: PROJECTS[0].repo!, at: NOW, viewer: 'someone', canPush: true, description: 'Small tools that stay out of the way', url: 'https://github.com', private: false, archived: false,
  stars: 12, language: { name: 'TypeScript', color: null }, license: 'MIT', pushedAt: ago(1), defaultBranch: 'main', readme: TEXT, openIssues: 3, openPulls: 3, commits: COMMITS,
  branches: [0, 1, 2].map(i => ({ name: i ? `feature/part-${i}` : 'main', sha: COMMITS[i].sha, date: ago(i), message: title(i) })),
  issues: Array.from({ length: 6 }, (_, i) => ({ number: 100 + i, title: title(i), body: TEXT, url: '', state: 'open' as const, reason: null, author: 'someone', assignees: [], labels: [], comments: 0, createdAt: ago(i), updatedAt: ago(i), closedAt: null })),
  pulls: Array.from({ length: 6 }, (_, i) => ({
    number: 200 + i, title: title(i + 1), body: TEXT, url: '', state: 'open' as const, draft: false, author: 'someone', head: 'feature/part', headSha: COMMITS[i].sha, base: 'main', additions: 120, deletions: 12, files: 4,
    review: null, mergeable: true, checks: 'passing' as const, reviewers: [], createdAt: ago(i), updatedAt: ago(i), mergedAt: null, closedAt: null, labels: [], comments: 0,
  })),
  details: {
    at: NOW, homepage: null, topics: [], forks: 1, watchers: 1, closedIssues: 12, mergedPulls: 12, totalCommits: 240, totalBranches: 3, totalReleases: 4,
    languages: [['TypeScript', 80], ['CSS', 16], ['HTML', 4]].map(([name, percent]) => ({ name: name as string, color: null, percent: percent as number })),
    weeks: [1, 0].map(w => ({ from: ago(w * 7 + 7), to: ago(w * 7), commits: 12 })),
    days: Array.from({ length: 365 }, (_, i) => ({ date: ago(364 - i).slice(0, 10), count: 0, level: 0 })),
    checksState: 'passing', totalChecks: 3, checks: ['build', 'lint', 'test on linux'].map(name => ({ name, workflow: null, state: 'passing' as const, url: null, seconds: 90 })),
    commits: {}, branches: { main: { ahead: 0, behind: 0, checks: 'passing' } },
    releases: [0, 1, 2, 3].map(i => ({ name: `v1.${4 - i}.0`, tag: `v1.${4 - i}.0`, url: '', author: 'someone', at: ago(i * 7), latest: !i, prerelease: false, draft: false })),
    contributors: ['someone', 'another'].map(login => ({ login, url: '', avatarUrl: null, commits: 120 })),
  },
}

export const DOC_TEXT = `# ${TITLES[2]}\n\n${TEXT}\n\n## What comes first\n\n${TEXT} ${TEXT}\n\n- ${TITLES[0]}\n- ${TITLES[4]}\n- ${TITLES[5]}\n\n## After that\n\n${TEXT} ${TEXT}`
const ROWS = Array.from({ length: 16 }, (_, r) => ['Name of it', `${120 + r * 7}`, 'Open', `${(r * 37) % 90}`])
export const CELLS = { shown: ROWS, typed: ROWS }
