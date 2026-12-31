import { z } from 'zod'
import { db } from '../database/db'
import { quoted } from '../actions/entities/shared'
import { sameLink } from '../actions/entities/links'
import { defineAction, execute } from '../actions/registry'
import { isLive } from '../model/plan'
import { linkSchema, TASK_STATUS, type Project, type Task, type TaskLink, type TaskStatus } from '../model/schemas'
import { nowIso } from '../model/ids'
import type { GitHub } from './client'
import { isOn } from '../modules/flags'
import { notifyAll } from '../notify/notify'
import { repoNotices } from '../notify/sources/repoDiff'
import { cachedSnapshot, fetchSnapshot, type Pull, type RepoSnapshot } from './repo'

/**
 * Tasks follow GitHub. Branches, PRs and commits that mention a task's key (DF-12) are linked to it, and what
 * happens to them moves the task. Each event counts once, and only if it happened after the repo was connected
 * and the task was made, so the past never rewrites the plan and a manual change is never fought.
 */

export interface Move { taskId: string; links: TaskLink[]; applied: string[]; status: TaskStatus | null; reason: string }

/** "df-12-fix" and "DF-12" mention DF-12; "PDF-12" and "DF-123" don't. */
export function mentions(text: string, keys: string[]) {
  return keys.some(k => new RegExp(`(^|[^a-z0-9])${k.replace('-', '[-_ ]?')}(?![0-9])`, 'i').test(text))
}
const closes = (text: string, keys: string[]) =>
  keys.some(k => new RegExp(`\\b(close[sd]?|fix(e[sd])?|resolve[sd]?|implement(s|ed)?)\\s*:?\\s+${k}(?![0-9])`, 'i').test(text))

/** A text with the ends of its numbers. A key is only in it when the key's number is one, and that is quick to ask: most tasks are in none of a repo's texts. */
interface Text { text: string; ends: Set<string> }
function textOf(text: string): Text {
  const ends = new Set<string>()
  for (const [run] of text.matchAll(/[0-9]+/g)) for (let i = Math.max(0, run.length - 12); i < run.length; i++) ends.add(run.slice(i))
  return { text, ends }
}
const near = ({ ends }: Text, keys: string[]) => keys.filter(k => ends.has(k.slice(k.lastIndexOf('-') + 1)))
const has = (t: Text, keys: string[], test: (text: string, keys: string[]) => boolean = mentions) => { const some = near(t, keys); return some.length > 0 && test(t.text, some) }

export function planMoves(project: Pick<Project, 'key' | 'repo' | 'repoSince' | 'automation'>, tasks: Task[], snap: RepoSnapshot, previous: RepoSnapshot | null): Move[] {
  const moves: Move[] = []
  const known = previous && new Set(previous.branches.map(b => b.name))
  const branchTexts = snap.branches.filter(b => b.name !== snap.defaultBranch).map(b => ({ b, name: textOf(b.name) }))
  const commitTexts = snap.commits.map(c => ({ c, title: textOf(c.message.split('\n')[0]) }))
  const pullTexts = snap.pulls.map(p => ({ p, head: textOf(`${p.title}\n${p.head}`), body: textOf(p.body) }))
  for (const task of tasks) {
    if (!isLive(task) || !task.number) continue
    const keys = [`${project.key}-${task.number}`, ...task.aliases]
    const links: TaskLink[] = []
    const link = (kind: TaskLink['kind'], ref: string) => {
      const l = { kind, repo: snap.repo, ref }
      if (![...task.links, ...links].some(x => sameLink(x, l))) links.push(l)
    }
    const linked = (kind: TaskLink['kind'], ref: string) => task.links.some(l => sameLink(l, { kind, repo: snap.repo, ref }))
    const since = [project.repoSince ?? '', task.createdAt].sort().at(-1)!
    const fresh = (event: string, at: string | null) => !!at && at > since && !task.applied.includes(event)

    const branches = branchTexts.filter(({ b, name }) => has(name, keys) || linked('branch', b.name)).map(({ b }) => b)
    branches.forEach(b => link('branch', b.name))
    for (const { c, title } of commitTexts) if (has(title, keys)) link('commit', c.sha)

    // A PR that only talks about the task in passing is linked but doesn't move it.
    const drives: Pull[] = []
    for (const { p, head, body } of pullTexts) {
      const strong = has(head, keys) || has(body, keys, closes)
      const passing = !strong && has(body, keys)
      if (strong || passing) link('pr', String(p.number))
      if (strong || (linked('pr', String(p.number)) && !passing)) drives.push(p)
    }
    const issues = snap.issues.filter(i => linked('issue', String(i.number)))

    const events: string[] = []
    const take = (event: string, at: string | null) => { if (fresh(event, at)) { events.push(event); return true } return false }
    const branchNew = branches.filter(b => take(`branch:${b.name}`, known && !known.has(b.name) ? snap.at : b.date)).length > 0
    let prNew = false
    for (const p of drives) {
      if (p.state === 'open') prNew = take(`pr:${p.number}:${p.draft ? 'draft' : 'open'}`, p.draft ? p.createdAt : (p.updatedAt > p.createdAt && task.applied.includes(`pr:${p.number}:draft`) ? p.updatedAt : p.createdAt)) || prNew
      else prNew = take(`pr:${p.number}:${p.state}`, p.mergedAt ?? p.closedAt) || prNew
    }
    const issueDone = issues.filter(i => i.state === 'closed' && i.reason === 'completed' && take(`issue:${i.number}:closed`, i.closedAt))

    let status: TaskStatus | null = null
    let reason = ''
    if (project.automation && task.status !== 'Cancelled' && task.status !== 'Done') {
      const open = drives.filter(p => p.state === 'open')
      const ready = open.find(p => !p.draft)
      const merged = drives.find(p => p.state === 'merged' && p.mergedAt! > since)
      if (prNew && ready) { status = 'In Review'; reason = `PR #${ready.number} is open` }
      else if (prNew && open.length) { status = 'In Progress'; reason = `draft PR #${open[0].number} is open` }
      else if (prNew && merged) { status = 'Done'; reason = `PR #${merged.number} was merged` }
      else if (issueDone.length && !open.length) { status = 'Done'; reason = `issue #${issueDone[0].number} was closed` }
      else if (prNew && task.status === 'In Review') { status = 'In Progress'; reason = `PR #${drives[0].number} was closed without merging` }
      else if (branchNew && (task.status === 'Todo' || task.status === 'Backlog')) { status = 'In Progress'; reason = `branch ${branches[0].name} was created` }
      if (status === task.status) status = null
    }
    if (links.length || events.length) moves.push({ taskId: task.id, links, applied: events, status, reason })
  }
  return moves
}

defineAction({
  name: 'github.apply',
  title: 'Follow GitHub',
  description: 'Link a task to what mentions it on GitHub, and move it.',
  internal: true,
  input: z.object({
    id: z.string(), links: z.array(linkSchema), applied: z.array(z.string()), status: z.enum(TASK_STATUS).nullable(), reason: z.string(),
  }),
  async run(ctx, { id, links, applied, status, reason }) {
    const task = await ctx.need('task', id)
    const add = links.filter(l => !task.links.some(x => sameLink(x, l)))
    const record = await ctx.update('task', id, {
      links: [...task.links, ...add], applied: [...new Set([...task.applied, ...applied])],
      ...(status ? { status, completedAt: status === 'Done' ? ctx.now : null, ...(status === 'Done' ? { claim: null } : {}) } : {}),
    })
    return { result: record, summary: status ? `Moved${quoted(task.title)} to ${status}: ${reason}` : `Linked${quoted(task.title)} to GitHub` }
  },
})

/** Whether a read repo moves its tasks. Not on the phone: a computer does that, and the phone gets it with the backup. */
let follows = true
export const setFollowsGitHub = (on: boolean) => { follows = on }

const inFlight = new Map<string, Promise<RepoSnapshot>>()

/** Read a project's repo, remember it, and let its tasks follow. A failed read keeps what was known. */
export function refreshRepo(project: Project, client?: GitHub): Promise<RepoSnapshot> {
  const repo = project.repo!
  const key = repo.toLowerCase()
  const existing = inFlight.get(key)
  if (existing) return existing
  const job = (async () => {
    const previous = await cachedSnapshot(repo)
    let snap: RepoSnapshot
    try {
      snap = await fetchSnapshot(repo, client)
    } catch (error) {
      if (previous) await db.repoCache.update(previous.repo, { error: (error as Error).message })
      throw error
    }
    // The details are read separately (details.ts): the ones already here stay until newer ones arrive.
    await db.transaction('rw', db.repoCache, async () => {
      const kept = await db.repoCache.get(snap.repo)
      await db.repoCache.put({ ...snap, details: kept?.details ?? null })
    })
    const tasks = follows && isOn('github.automation') ? await db.tasks.where('projectId').equals(project.id).toArray() : []
    for (const move of planMoves(project, tasks, snap, previous)) {
      const { taskId, ...rest } = move
      await execute('github.apply', { id: taskId, ...rest }, { via: 'github', actor: 'GitHub' })
    }
    await notifyAll(repoNotices(project.id, previous, snap))
    return snap
  })().finally(() => inFlight.delete(key))
  inFlight.set(key, job)
  return job
}

/** Refresh every active project whose snapshot is older than `minutes`. */
export async function refreshDue(minutes: number) {
  const limit = new Date(Date.parse(nowIso()) - minutes * 60_000).toISOString()
  for (const p of await db.projects.toArray()) {
    if (!isLive(p) || !p.repo || p.status !== 'Active') continue
    const snap = await cachedSnapshot(p.repo)
    if (snap && snap.at > limit) continue
    await refreshRepo(p).catch(e => console.warn('[DevFlow] could not read', p.repo, (e as Error).message))
  }
}
