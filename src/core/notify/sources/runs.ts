import { db, getKV, setKV, type Run } from '../../../database/db'
import type { NotifyInput } from '../notify'
import { taskRoute } from './due'

/*
 * What agents and GitHub did in DevFlow on this computer, read from the undo log: handoffs, other changes by
 * agents, and tasks GitHub moved. Changes that came in from the backup made no run here, so another computer's
 * work isn't told twice.
 */

const CURSOR = 'notify:runs:at'
const MANY = 5

const taskOf = (r: Run) => {
  const c = r.changes.find(x => x.table === 'tasks')
  return (c?.after ?? c?.before) as { id: string; projectId: string | null } | null
}
const route = (r: Run) => { const t = taskOf(r); return t ? taskRoute(t) : r.projectId ? `projects/${r.projectId}` : 'activity' }

export function runNotices(runs: Run[]): NotifyInput[] {
  const out: NotifyInput[] = []
  const agent = runs.filter(r => r.via === 'agent' && r.action !== 'task.handoff' && r.status === 'done')
  for (const r of runs) {
    if (r.status !== 'done') continue
    if (r.via === 'agent' && r.action === 'task.handoff') out.push({ kind: 'app.handoff', dedupeKey: `run:${r.id}`, projectId: r.projectId, route: route(r), title: `${r.actor ?? 'An agent'}: ${r.summary}`, body: 'Open the task to see what is done and what is next.' })
    else if (r.via === 'github' && r.action === 'github.apply' && r.summary.startsWith('Moved')) out.push({ kind: 'app.automation_moved', dedupeKey: `run:${r.id}`, projectId: r.projectId, route: route(r), title: r.summary })
  }
  // A busy agent makes one notification, not fifty.
  if (agent.length > MANY) {
    const last = agent.at(-1)!
    const projects = new Set(agent.map(r => r.projectId))
    out.push({ kind: 'app.agent_change', dedupeKey: `runs:${agent[0].id}:${last.id}`, projectId: projects.size === 1 ? last.projectId : null, route: 'activity', title: `${last.actor ?? 'An agent'} made ${agent.length} changes`, body: agent.slice(-3).map(r => r.summary).join(' · ') })
  } else for (const r of agent) out.push({ kind: 'app.agent_change', dedupeKey: `run:${r.id}`, projectId: r.projectId, route: route(r), title: `${r.actor ?? 'An agent'}: ${r.summary}` })
  return out
}

export async function runsSource(): Promise<NotifyInput[]> {
  const since = await getKV<string | null>(CURSOR, null)
  const latest = await db.runs.orderBy('at').last()
  if (!since) { await setKV(CURSOR, latest?.at ?? new Date().toISOString()); return [] }
  const runs = await db.runs.where('at').above(since).sortBy('at')
  if (runs.length) await setKV(CURSOR, runs.at(-1)!.at)
  return runNotices(runs)
}
