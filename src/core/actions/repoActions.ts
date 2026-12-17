import { z } from 'zod'
import { db, type Approval } from '../../database/db'
import { github, splitRepo, type GitHub } from '../github/client'
import { cachedSnapshot, type RepoSnapshot } from '../github/repo'
import { refreshRepo } from '../github/automation'
import { emitChange } from '../events'
import { branchName, newId, nowIso } from '../model/ids'
import { taskKey } from '../model/plan'
import { REPO_NAME, type Project } from '../model/schemas'
import { ActionError, execute, formatIssues } from './registry'
import { withKit } from '../docs/pageKit'

/**
 * Changes to a project's real repo. Never undoable from here, so they go through a gate when an agent asks:
 * check → describe exactly what will happen → a person allows it → do it on GitHub → record it locally.
 * Kept apart from execute(), which runs inside a database transaction and can't wait for the network.
 */

interface Env { project: Project; repo: string; gh: GitHub; snap: RepoSnapshot | null; via: 'ui' | 'agent'; actor: string | null }
type Detail = Approval['items'][number]['details'][number]
interface Preview<I> { title: string; details: Detail[]; /** The checked input, with anything pinned that must not change before approval. */ input?: I }

export interface RepoActionDef<I = any> {
  name: string
  title: string
  description: string
  input: z.ZodType<I>
  /** Ask every time, even when this kind was allowed for an hour. */
  always(input: I, env: Env): boolean
  preview(input: I, env: Env): Promise<Preview<I>> | Preview<I>
  run(input: I, env: Env): Promise<{ result: unknown; summary: string }>
}

const defs = new Map<string, RepoActionDef>()
const define = <I>(def: Omit<RepoActionDef<I>, 'always'> & { always?: RepoActionDef<I>['always'] }) => {
  defs.set(def.name, { always: () => false, ...def } as RepoActionDef)
}
export const listRepoActions = () => [...defs.values()]
export const getRepoAction = (name: string) => defs.get(name)

const base = { projectId: z.string() }
const num = z.number().int().positive()
const text = (label: string, value: string | undefined | null): Detail[] => (value ? [{ label, text: value }] : [])
const path = (env: Env) => `/repos/${env.repo}`
const defaultBranch = async (env: Env) => env.snap?.defaultBranch ?? (await env.gh.getRepo(splitRepo(env.repo)))?.defaultBranch ?? 'main'
const isDefault = (branch: string, env: Env) => !env.snap?.defaultBranch || branch.toLowerCase() === env.snap.defaultBranch.toLowerCase()
const issueName = (n: number, env: Env) => {
  const item = env.snap?.issues.find(i => i.number === n) ?? env.snap?.pulls.find(p => p.number === n)
  return `#${n}${item ? ` “${item.title}”` : ''}`
}
const linkTask = async (env: Env, taskId: string | undefined, kind: 'issue' | 'pr' | 'branch', ref: string) => {
  if (taskId) await execute('task.link', { id: taskId, link: { kind, repo: env.repo, ref } }, { via: env.via, actor: env.actor })
}
const ownTask = async (id: string | undefined, env: Env) => {
  if (!id) return null
  const task = await db.tasks.get(id)
  if (!task || task.deletedAt || task.projectId !== env.project.id) throw new ActionError('That task isn’t in this project.')
  return task
}

define({
  name: 'issue.open', title: 'Open an issue', description: 'Open a GitHub issue. Pass taskId to link it to a task.',
  input: z.object({ ...base, title: z.string().trim().min(1), body: z.string().default(''), labels: z.array(z.string()).default([]), taskId: z.string().optional() }).strict(),
  async preview(i, env) { await ownTask(i.taskId, env); return { title: `Open an issue: ${i.title}`, details: [...text('Text', i.body), ...text('Labels', i.labels.join(', '))] } },
  async run(i, env) {
    const r = (await env.gh.call('POST', `${path(env)}/issues`, { title: i.title, body: i.body, labels: i.labels }))!
    await linkTask(env, i.taskId, 'issue', String(r.number))
    return { result: { number: r.number, url: r.html_url }, summary: `Opened issue #${r.number} “${i.title}”` }
  },
})

/** Only what is meant for the public: the task's title, description and acceptance list. Never its notes. */
async function taskAsIssue(taskId: string, env: Env) {
  const task = (await ownTask(taskId, env))!
  if (task.links.some(l => l.kind === 'issue' && l.repo.toLowerCase() === env.repo.toLowerCase())) throw new ActionError('This task already has an issue in this repo.', 'conflict')
  const list = task.acceptance.map(a => `- [${a.done ? 'x' : ' '}] ${a.text}`).join('\n')
  return { title: task.title, body: [task.description, list && `### Done when\n\n${list}`, `_${taskKey(task, env.project)}_`].filter(Boolean).join('\n\n') }
}
define({
  name: 'task.publish', title: 'Publish a task as an issue', description: 'Open a GitHub issue from a task (title, description and acceptance list; never its notes) and link them.',
  input: z.object({ ...base, taskId: z.string() }).strict(),
  async preview(i, env) { const t = await taskAsIssue(i.taskId, env); return { title: `Open an issue: ${t.title}`, details: text('Text', t.body) } },
  async run(i, env) {
    const r = (await env.gh.call('POST', `${path(env)}/issues`, await taskAsIssue(i.taskId, env)))!
    await linkTask(env, i.taskId, 'issue', String(r.number))
    return { result: { number: r.number, url: r.html_url }, summary: `Opened issue #${r.number} “${r.title}”` }
  },
})

define({
  name: 'issue.edit', title: 'Edit an issue', description: 'Change the title, text, labels or assignees of an issue or pull request.',
  input: z.object({ ...base, number: num, title: z.string().min(1).optional(), body: z.string().optional(), labels: z.array(z.string()).optional(), assignees: z.array(z.string()).optional() }).strict(),
  preview: (i, env) => ({ title: `Edit ${issueName(i.number, env)}`, details: [...text('New title', i.title), ...text('New text', i.body), ...text('Labels', i.labels && (i.labels.join(', ') || 'none')), ...text('Assignees', i.assignees && (i.assignees.join(', ') || 'none'))] }),
  async run({ projectId: _p, number, ...fields }, env) {
    const r = (await env.gh.call('PATCH', `${path(env)}/issues/${number}`, fields))!
    return { result: { number, url: r.html_url }, summary: `Edited #${number}` }
  },
})
define({
  name: 'issue.comment', title: 'Comment', description: 'Comment on an issue or pull request.',
  input: z.object({ ...base, number: num, body: z.string().trim().min(1) }).strict(),
  preview: (i, env) => ({ title: `Comment on ${issueName(i.number, env)}`, details: text('Comment', i.body) }),
  async run(i, env) {
    const r = (await env.gh.call('POST', `${path(env)}/issues/${i.number}/comments`, { body: i.body }))!
    return { result: { url: r.html_url }, summary: `Commented on #${i.number}` }
  },
})
define({
  name: 'issue.close', title: 'Close', description: 'Close an issue, or a pull request without merging it.',
  input: z.object({ ...base, number: num, reason: z.enum(['completed', 'not_planned']).default('completed') }).strict(),
  preview: (i, env) => ({ title: `Close ${issueName(i.number, env)}`, details: text('Reason', i.reason === 'completed' ? 'Completed' : 'Not planned') }),
  async run(i, env) {
    const pr = env.snap?.pulls.some(p => p.number === i.number)
    await env.gh.call('PATCH', `${path(env)}/issues/${i.number}`, { state: 'closed', ...(pr ? {} : { state_reason: i.reason }) })
    return { result: { number: i.number }, summary: `Closed #${i.number}` }
  },
})
define({
  name: 'issue.reopen', title: 'Reopen', description: 'Reopen an issue or pull request.',
  input: z.object({ ...base, number: num }).strict(),
  preview: (i, env) => ({ title: `Reopen ${issueName(i.number, env)}`, details: [] }),
  async run(i, env) {
    await env.gh.call('PATCH', `${path(env)}/issues/${i.number}`, { state: 'open' })
    return { result: { number: i.number }, summary: `Reopened #${i.number}` }
  },
})

const makeBranch = async (env: Env, name: string, from?: string) => {
  const source = from ?? await defaultBranch(env)
  const head = await env.gh.getHead(splitRepo(env.repo), source)
  if (!head) throw new ActionError(`There is no branch “${source}” to start from.`, 'not_found')
  await env.gh.call('POST', `${path(env)}/git/refs`, { ref: `refs/heads/${name}`, sha: head.commitSha })
  return head
}
define({
  name: 'branch.create', title: 'Create a branch', description: 'Create a branch, by default from the default branch. Pass taskId to name it after a task and link it.',
  input: z.object({ ...base, name: z.string().optional(), from: z.string().optional(), taskId: z.string().optional() }).strict(),
  async preview(i, env) {
    const task = await ownTask(i.taskId, env)
    const name = i.name ?? (task && branchName(taskKey(task, env.project), task.title))
    if (!name) throw new ActionError('Give the branch a name, or a taskId to name it after.')
    return { title: `Create branch ${name}`, details: text('From', i.from ?? await defaultBranch(env)), input: { ...i, name } }
  },
  async run(i, env) {
    await makeBranch(env, i.name!, i.from)
    await linkTask(env, i.taskId, 'branch', i.name!)
    return { result: { branch: i.name }, summary: `Created branch ${i.name}` }
  },
})
define({
  name: 'branch.delete', title: 'Delete a branch', description: 'Delete a branch. Always asks.',
  input: z.object({ ...base, name: z.string().min(1) }).strict(),
  always: () => true,
  preview(i, env) {
    if (isDefault(i.name, env)) throw new ActionError('DevFlow doesn’t delete the default branch.')
    return { title: `Delete branch ${i.name}`, details: text('Last commit', env.snap?.branches.find(b => b.name === i.name)?.message) }
  },
  async run(i, env) {
    if (i.name === await defaultBranch(env)) throw new ActionError('DevFlow doesn’t delete the default branch.')
    await env.gh.call('DELETE', `${path(env)}/git/refs/heads/${i.name.split('/').map(encodeURIComponent).join('/')}`)
    return { result: { branch: i.name }, summary: `Deleted branch ${i.name}` }
  },
})
define({
  name: 'files.commit', title: 'Commit files', description: 'Commit whole files to a branch (content null deletes one). Asks every time for the default branch and for deletions.',
  input: z.object({
    ...base, branch: z.string().min(1), message: z.string().trim().min(1),
    files: z.array(z.object({ path: z.string().min(1), content: z.string().nullable() }).strict()).min(1).max(50),
  }).strict(),
  always: (i, env) => isDefault(i.branch, env) || i.files.some(f => f.content === null),
  preview: (i, env) => ({
    title: `Commit ${i.files.length} file${i.files.length === 1 ? '' : 's'} to ${i.branch}${isDefault(i.branch, env) ? ' (the default branch)' : ''}`,
    details: [{ label: 'Message', text: i.message }, ...i.files.map(f => ({ label: f.content === null ? `Delete ${f.path}` : f.path, text: f.content ?? 'This file is deleted.', code: f.content !== null }))],
  }),
  async run(i, env) {
    const ref = splitRepo(env.repo)
    const head = await env.gh.getHead(ref, i.branch)
    if (!head) throw new ActionError(`There is no branch “${i.branch}”. Create it first.`, 'not_found')
    const next = await env.gh.commit(ref, i.branch, head, i.files, i.message)
    return { result: { sha: next.commitSha, branch: i.branch }, summary: `Committed “${i.message.split('\n')[0]}” to ${i.branch}` }
  },
})
define({
  name: 'pr.open', title: 'Open a pull request', description: 'Open a pull request. Mention the task’s key in the title, or pass taskId to link it.',
  input: z.object({ ...base, title: z.string().trim().min(1), body: z.string().default(''), head: z.string().min(1).describe('Branch with the changes'), base: z.string().optional(), draft: z.boolean().default(false), taskId: z.string().optional() }).strict(),
  async preview(i, env) {
    await ownTask(i.taskId, env)
    return { title: `Open a ${i.draft ? 'draft ' : ''}pull request: ${i.title}`, details: [{ label: 'Branches', text: `${i.head} → ${i.base ?? await defaultBranch(env)}` }, ...text('Text', i.body)] }
  },
  async run(i, env) {
    const r = (await env.gh.call('POST', `${path(env)}/pulls`, { title: i.title, body: i.body, head: i.head, base: i.base ?? await defaultBranch(env), draft: i.draft }))!
    await linkTask(env, i.taskId, 'pr', String(r.number))
    return { result: { number: r.number, url: r.html_url }, summary: `Opened PR #${r.number} “${i.title}”` }
  },
})
define({
  name: 'pr.merge', title: 'Merge a pull request', description: 'Merge a pull request. Always asks, and only merges the commit that was shown.',
  input: z.object({ ...base, number: num, method: z.enum(['merge', 'squash', 'rebase']).default('squash'), sha: z.string().optional().describe('Head commit you reviewed; filled in for you') }).strict(),
  always: () => true,
  async preview(i, env) {
    const p = (await env.gh.call('GET', `${path(env)}/pulls/${i.number}`))!
    if (p.state !== 'open') throw new ActionError(`PR #${i.number} is ${p.merged ? 'already merged' : 'closed'}.`, 'conflict')
    if (i.sha && i.sha !== p.head.sha) throw new ActionError(`PR #${i.number} has new commits since you reviewed it.`, 'conflict')
    const checks = env.snap?.pulls.find(x => x.number === i.number && x.headSha === p.head.sha)?.checks
    return {
      title: `Merge PR #${i.number} “${p.title}” into ${p.base.ref}`,
      details: [
        { label: 'How', text: { merge: 'Merge commit', squash: 'Squash into one commit', rebase: 'Rebase' }[i.method] },
        { label: 'Changes', text: `${p.changed_files} files, +${p.additions} −${p.deletions}, up to commit ${p.head.sha.slice(0, 7)}` },
        ...text('Checks', checks), ...(p.mergeable === false ? [{ label: 'Conflicts', text: 'GitHub says this can’t be merged without resolving conflicts.' }] : []),
      ],
      input: { ...i, sha: p.head.sha },
    }
  },
  async run(i, env) {
    const r = (await env.gh.call('PUT', `${path(env)}/pulls/${i.number}/merge`, { merge_method: i.method, sha: i.sha }))!
    return { result: { merged: r.merged, sha: r.sha }, summary: `Merged PR #${i.number}` }
  },
})
define({
  name: 'doc.publish', title: 'Publish a doc to the repo', description: 'Put a DevFlow doc into the project’s repo as a file, through a new branch and a pull request.',
  input: z.object({ ...base, docId: z.string(), path: z.string().optional().describe('Where in the repo, e.g. docs/plan.md') }).strict(),
  async preview(i, env) {
    const { file, doc } = await docFile(i.docId, i.path, env)
    return {
      title: `Open a pull request that adds “${doc.title}”`, input: { ...i, path: file.path },
      details: [{ label: 'File', text: file.path }, { label: 'Contents', text: file.binary ? `${doc.file?.mime}, ${doc.file?.size} bytes` : file.content, code: true }],
    }
  },
  async run(i, env) {
    const { file, doc } = await docFile(i.docId, i.path, env)
    const branch = `docs/${file.path.split('/').pop()!.replace(/\.\w+$/, '')}-${Date.now().toString(36)}`
    const head = await makeBranch(env, branch)
    await env.gh.commit(splitRepo(env.repo), branch, head, [file], `docs: ${doc.title}`)
    const r = (await env.gh.call('POST', `${path(env)}/pulls`, { title: `docs: ${doc.title}`, body: `Adds \`${file.path}\`.`, head: branch, base: await defaultBranch(env) }))!
    return { result: { number: r.number, url: r.html_url, path: file.path }, summary: `Opened PR #${r.number} with “${doc.title}”` }
  },
})

async function docFile(docId: string, wanted: string | undefined, env: Env) {
  const doc = await db.docs.get(docId)
  if (!doc || doc.deletedAt || doc.projectId !== env.project.id) throw new ActionError('That doc isn’t in this project.')
  const slug = doc.title.toLowerCase().normalize('NFKD').replace(/\.\w+$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'doc'
  const ext = doc.format === 'file' ? /\.(\w+)$/.exec(doc.file?.name ?? '')?.[1] ?? 'bin' : doc.format === 'page' ? 'html' : doc.format
  const target = (wanted ?? `docs/${slug}.${ext}`).replace(/^\/+/, '')
  if (target.split('/').includes('..')) throw new ActionError('The path has to stay inside the repo.')
  const content = doc.format === 'file' ? (await db.files.get(docId))?.data ?? ''
    : doc.format === 'page' ? withKit(doc.body) : `# ${doc.title}\n\n${doc.description ? `${doc.description}\n\n` : ''}${doc.body}\n`
  return { doc, file: { path: target, content, binary: doc.format === 'file' } }
}

define({
  name: 'repo.create', title: 'Create a repo for a project', description: 'Create a GitHub repo for a project that has none, and connect it. Always asks.',
  input: z.object({ ...base, name: z.string().regex(/^[\w.-]+$/, 'Letters, digits, - _ and . only'), private: z.boolean().default(true), description: z.string().default('') }).strict(),
  always: () => true,
  preview: i => ({ title: `Create the ${i.private ? 'private' : 'public'} repo ${i.name}`, details: text('Description', i.description) }),
  async run(i, env) {
    const r = await env.gh.createRepo(i.name, { private: i.private, description: i.description, init: true })
    await execute('project.update', { id: env.project.id, repo: r.fullName }, { via: env.via, actor: env.actor })
    return { result: { repo: r.fullName }, summary: `Created ${r.fullName}` }
  },
})

/* ─────────────── The gate ─────────────── */

export const GRANT_MS = 3_600_000
export const APPROVAL_MS = 30 * 60_000
export interface Grant { projectId: string; repo: string; action: string; until: number }

/** Permissions live in session storage: they end with the hour, or when the browser closes. */
const memory: { grants: Grant[] } = { grants: [] }
const session = () => (typeof chrome !== 'undefined' ? chrome.storage?.session : undefined)
export async function listGrants(): Promise<Grant[]> {
  const all = session() ? ((await session()!.get('grants')).grants as Grant[] | undefined) ?? [] : memory.grants
  return all.filter(g => g.until > Date.now())
}
export async function setGrants(grants: Grant[]) {
  if (session()) await session()!.set({ grants })
  else memory.grants = grants
}

async function prepare(name: string, raw: unknown, via: 'ui' | 'agent', actor: string | null) {
  const def = defs.get(name)
  if (!def) throw new ActionError(`There is no repo action called "${name}". Use one of: ${[...defs.keys()].join(', ')}.`, 'unknown_action')
  const parsed = def.input.safeParse(raw ?? {})
  if (!parsed.success) throw new ActionError(`${name}: ${formatIssues(parsed.error)}`)
  const project = await db.projects.get((parsed.data as any).projectId)
  if (!project || project.deletedAt) throw new ActionError('There is no such project.', 'not_found')
  const creating = name === 'repo.create'
  if (creating && project.repo) throw new ActionError(`This project is already connected to ${project.repo}.`, 'conflict')
  if (!creating && !project.repo) throw new ActionError('This project has no GitHub repo yet. Connect one, or use repo.create.', 'conflict')
  const repo = project.repo ?? `new/${(parsed.data as any).name}`
  if (!REPO_NAME.test(repo)) throw new ActionError('That isn’t a repo name.')
  const env: Env = { project, repo, gh: await github(), snap: await cachedSnapshot(project.repo), via, actor }
  const preview = await def.preview(parsed.data, env)
  const input = preview.input ?? parsed.data
  const item = { def, env, input, title: preview.title, details: preview.details, always: def.always(input, env) }
  return { ...item, name: def.name, projectId: project.id as string | null, scope: repo, perform: () => perform(item) }
}

/**
 * A change outside DevFlow that goes through the same gate: a repo change above, or one from another source
 * (a connected Google service). `scope` is what it changes, shown to the person and kept with a grant.
 */
export interface GateItem {
  name: string; input: unknown; title: string; details: Detail[]; always: boolean
  projectId: string | null; scope: string
  perform(): Promise<{ result: unknown; summary: string }>
}
type GateSource = { owns(name: string): boolean; names(): string[]; prepare(name: string, raw: unknown, via: 'ui' | 'agent', actor: string | null): Promise<GateItem> }
const sources: GateSource[] = []
export const addGateSource = (s: GateSource) => { sources.push(s) }
async function prepareAny(name: string, raw: unknown, via: 'ui' | 'agent', actor: string | null): Promise<GateItem> {
  const other = sources.find(s => s.owns(name))
  return other ? other.prepare(name, raw, via, actor) : prepare(name, raw, via, actor)
}
type Prepared = GateItem

async function perform({ def, env, input }: { def: RepoActionDef; env: Env; input: unknown }) {
  const out = await def.run(input, env)
  const now = nowIso()
  await db.activity.put({ id: newId(), at: now, actor: env.actor, via: env.via, action: `repo:${def.name}`, summary: `${out.summary} on GitHub`, projectId: env.project.id, targets: [{ type: 'project', id: env.project.id }] })
  emitChange('activity')
  const project = await db.projects.get(env.project.id)
  if (project?.repo) refreshRepo(project).catch(() => {}) // show the change soon; never fail because of it
  return out
}

/** A person did this in DevFlow: their click is the permission. */
export async function runRepoAction(name: string, input: unknown, actor: string | null) {
  return (await prepareAny(name, input, 'ui', actor)).perform()
}
/** What an action would do, for a confirmation. */
export async function previewRepoAction(name: string, input: unknown) {
  const { title, details } = await prepareAny(name, input, 'ui', null)
  return { title, details }
}

export type Outcome = { state: 'done'; results: unknown[]; summary: string } | { state: 'waiting'; approvalId: string; expiresAt: string }

/** An agent asks for one or more repo changes. Runs them if a person already allowed this; otherwise waits for one. */
export async function requestRepoActions(items: { action: string; input: unknown }[], who: { agent: string; session: string | null }): Promise<Outcome> {
  if (!items.length) throw new ActionError('There is nothing to do.')
  if (items.length > 20) throw new ActionError('Ask for at most 20 changes at once.')
  const prepared: Prepared[] = []
  for (const i of items) prepared.push(await prepareAny(i.action, i.input, 'agent', who.agent))
  const repos = new Set(prepared.map(p => p.scope))
  if (repos.size > 1) throw new ActionError('One request can only change one repo or one service.')

  const grants = await listGrants()
  const allowed = prepared.every(p => !p.always && grants.some(g => g.projectId === (p.projectId ?? '') && g.repo === p.scope && g.action === p.name))
  if (allowed) {
    const outs = []
    for (const p of prepared) outs.push(await p.perform())
    return { state: 'done', results: outs.map(o => o.result), summary: outs.map(o => o.summary).join('; ') }
  }
  const now = Date.now()
  const approval: Approval = {
    id: newId(), at: new Date(now).toISOString(), expiresAt: new Date(now + APPROVAL_MS).toISOString(), agent: who.agent, session: who.session,
    projectId: prepared[0].projectId, repo: [...repos][0], always: prepared.some(p => p.always), status: 'waiting',
    items: prepared.map(p => ({ action: p.name, input: p.input, title: p.title, details: p.details })),
  }
  await db.approvals.put(approval)
  emitChange('approvals')
  return { state: 'waiting', approvalId: approval.id, expiresAt: approval.expiresAt }
}

/** A person's answer. "hour" also allows these kinds of change in this project for an hour. */
export async function decideApproval(id: string, decision: 'once' | 'hour' | 'deny'): Promise<Approval> {
  const approval = await db.transaction('rw', db.approvals, async () => {
    const a = await db.approvals.get(id)
    if (!a) throw new ActionError('That request is gone.', 'not_found')
    if (a.status !== 'waiting') throw new ActionError('That request was already answered.', 'conflict')
    const status = Date.parse(a.expiresAt) < Date.now() ? 'expired' as const : decision === 'deny' ? 'denied' as const : 'running' as const
    const next = { ...a, status }
    await db.approvals.put(next)
    return next
  })
  emitChange('approvals')
  if (approval.status !== 'running') return approval
  if (decision === 'hour' && !approval.always) {
    const until = Date.now() + GRANT_MS
    const mine = [...new Set(approval.items.map(i => i.action))].map(action => ({ projectId: approval.projectId ?? '', repo: approval.repo, action, until }))
    await setGrants([...(await listGrants()).filter(g => !mine.some(m => m.projectId === g.projectId && m.repo === g.repo && m.action === g.action)), ...mine])
  }
  const results: unknown[] = []
  const summaries: string[] = []
  try {
    for (const item of approval.items) {
      const p = await prepareAny(item.action, item.input, 'agent', approval.agent)
      // The project may have been pointed at another repo since this was shown.
      if (p.scope !== approval.repo) throw new ActionError('The project’s repo changed after this was asked. Nothing more was done.', 'conflict')
      // What happens must be what was shown, word for word.
      if (p.title !== item.title || JSON.stringify(p.details.filter(d => d.label !== 'Checks')) !== JSON.stringify(item.details.filter(d => d.label !== 'Checks'))) {
        throw new ActionError('What this would do has changed since it was shown. Ask again.', 'conflict')
      }
      const out = await p.perform()
      results.push(out.result)
      summaries.push(out.summary)
    }
    Object.assign(approval, { status: 'done', result: { results, summary: summaries.join('; ') } })
  } catch (error) {
    const before = summaries.length ? ` Already done: ${summaries.join('; ')}.` : ''
    Object.assign(approval, { status: 'failed', error: `${(error as Error).message}${before}`, result: { results } })
  }
  // An uploaded file's contents were needed only to run it; the request is kept for a week.
  approval.items = approval.items.map(i => (isUpload(i.input) ? { ...i, input: { ...i.input, data: '' } } : i))
  await db.approvals.put(approval)
  emitChange('approvals')
  return approval
}

const isUpload = (input: unknown): input is { data: string } => typeof (input as { data?: unknown })?.data === 'string' && (input as { data: string }).data.length > 4096

/** Wait for an answer, up to `ms`. */
export async function waitForApproval(id: string, ms: number): Promise<Approval> {
  const end = Date.now() + ms
  for (;;) {
    const a = await db.approvals.get(id)
    if (!a) throw new ActionError('There is no such request.', 'not_found')
    if (a.status === 'waiting' && Date.parse(a.expiresAt) < Date.now()) {
      await db.approvals.update(id, { status: 'expired' })
      emitChange('approvals')
      return { ...a, status: 'expired' }
    }
    if ((a.status !== 'waiting' && a.status !== 'running') || Date.now() >= end) return a
    await new Promise(r => setTimeout(r, Math.min(400, Math.max(1, end - Date.now()))))
  }
}

/** Old requests: expire the unanswered, forget the rest after a week. A run cut off by a restart is reported as failed. */
export async function tidyApprovals(startup = false) {
  const now = Date.now()
  for (const a of await db.approvals.toArray()) {
    if (a.status === 'waiting' && Date.parse(a.expiresAt) < now) await db.approvals.update(a.id, { status: 'expired' })
    else if (startup && a.status === 'running') await db.approvals.update(a.id, { status: 'failed', error: 'DevFlow was restarted while this ran. Check the repo before asking again.' })
    else if (now - Date.parse(a.at) > 7 * 86_400_000 && a.status !== 'running') await db.approvals.delete(a.id)
  }
}
