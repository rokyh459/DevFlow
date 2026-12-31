import { db, type Approval } from '../database/db'
import { github } from '../github/token'
import { cachedSnapshot } from '../github/repo'
import { refreshRepo } from '../github/automation'
import { forgetRepo } from '../github/reads'
import { emitChange } from '../events'
import { newId, nowIso } from '../model/ids'
import { REPO_NAME } from '../model/schemas'
import { ActionError, formatIssues, logActivity } from './registry'
import { defs, type Detail, type Env, type RepoActionDef } from './github/kit'
import './github'
import './repo/issues'
import './repo/branches'
import './repo/pulls'
import './repo/docs'
import { listGrants, APPROVAL_MS, GRANT_MS, setGrants } from './repo/grants'

export { getRepoAction, listRepoActions, type RepoActionDef } from './github/kit'

async function prepare(name: string, raw: unknown, via: 'ui' | 'agent', actor: string | null) {
  const def = defs.get(name)
  if (!def) throw new ActionError(`There is no repo action called "${name}". Use one of: ${[...defs.keys()].join(', ')}.`, 'unknown_action')
  const parsed = def.input.safeParse(raw ?? {})
  if (!parsed.success) throw new ActionError(`${name}: ${formatIssues(parsed.error)}`)
  // Every repo action takes the project; only the one that makes a repo has a name.
  const given = parsed.data as { projectId: string; name?: string }
  const project = await db.projects.get(given.projectId)
  if (!project || project.deletedAt) throw new ActionError('There is no such project.', 'not_found')
  const creating = name === 'repo.create'
  // A person can give a project a new repo in place of the one it has; an agent only its first.
  if (creating && project.repo && via === 'agent') throw new ActionError(`This project is already connected to ${project.repo}.`, 'conflict')
  if (!creating && !project.repo) throw new ActionError('This project has no GitHub repo yet. Connect one, or use repo.create.', 'conflict')
  const repo = project.repo ?? `new/${given.name}`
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
  await logActivity({ id: newId(), at: now, actor: env.actor, via: env.via, action: `repo:${def.name}`, summary: `${out.summary} on GitHub`, projectId: env.project.id, targets: [{ type: 'project', id: env.project.id }] })
  emitChange('activity')
  forgetRepo(env.repo)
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
