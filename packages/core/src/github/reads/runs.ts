import type { GitHub } from '../client'
import type { RestArtifact, RestJob, RestRun, RestWorkflow } from '../wire/runs'
import { gh } from './cache'
import { file } from './code'

/* ── Actions ── */

export interface Workflow { id: number; name: string; path: string; state: 'active' | 'disabled_manually' | 'disabled_inactivity' | string; url: string }
export interface Run {
  id: number; name: string; title: string; workflowId: number; branch: string | null; sha: string; event: string; actor: string | null
  status: 'queued' | 'in_progress' | 'completed' | 'waiting' | 'requested' | 'pending' | string
  conclusion: 'success' | 'failure' | 'cancelled' | 'skipped' | 'timed_out' | 'action_required' | 'neutral' | 'startup_failure' | null | string
  number: number; attempt: number; at: string; updated: string; url: string; pr: number | null
}
export interface Job { id: number; name: string; status: string; conclusion: string | null; started: string | null; completed: string | null; url: string; steps: { number: number; name: string; status: string; conclusion: string | null; started: string | null; completed: string | null }[] }
export interface Artifact { id: number; name: string; size: number; expired: boolean; at: string }

export async function workflows(repo: string, client?: GitHub): Promise<Workflow[]> {
  const r = await (await gh(client)).page<RestWorkflow>(`/repos/${repo}/actions/workflows`, 1, 100)
  return r.items.map(w => ({ id: w.id, name: w.name, path: w.path, state: w.state, url: w.html_url }))
}
const toRun = (r: RestRun): Run => ({
  id: r.id, name: r.name ?? '', title: r.display_title ?? r.head_commit?.message?.split('\n')[0] ?? '', workflowId: r.workflow_id, branch: r.head_branch ?? null, sha: r.head_sha,
  event: r.event, actor: r.triggering_actor?.login ?? r.actor?.login ?? null, status: r.status, conclusion: r.conclusion, number: r.run_number, attempt: r.run_attempt ?? 1,
  at: r.run_started_at ?? r.created_at, updated: r.updated_at, url: r.html_url, pr: r.pull_requests?.[0]?.number ?? null,
})
export async function runs(repo: string, page = 1, filter: { workflow?: number; branch?: string; status?: string } = {}, client?: GitHub) {
  const q = new URLSearchParams()
  if (filter.branch) q.set('branch', filter.branch)
  if (filter.status) q.set('status', filter.status)
  const base = filter.workflow ? `/repos/${repo}/actions/workflows/${filter.workflow}/runs` : `/repos/${repo}/actions/runs`
  const r = await (await gh(client)).page<RestRun>(`${base}${q.size ? `?${q}` : ''}`, page, 30)
  return { items: r.items.map(toRun), more: r.more }
}
export async function run(repo: string, id: number, client?: GitHub): Promise<Run> {
  return toRun((await (await gh(client)).call<RestRun>('GET', `/repos/${repo}/actions/runs/${id}`))!)
}
export async function jobs(repo: string, id: number, client?: GitHub): Promise<Job[]> {
  const r = await (await gh(client)).page<RestJob>(`/repos/${repo}/actions/runs/${id}/jobs`, 1, 100)
  return r.items.map(j => ({
    id: j.id, name: j.name, status: j.status, conclusion: j.conclusion, started: j.started_at, completed: j.completed_at, url: j.html_url,
    steps: (j.steps ?? []).map(s => ({ number: s.number, name: s.name, status: s.status, conclusion: s.conclusion, started: s.started_at, completed: s.completed_at })),
  }))
}
/** A job's log as text (GitHub sends a link to it, which fetch follows). */
export async function jobLog(repo: string, jobId: number, client?: GitHub): Promise<string> {
  const res = await (await gh(client)).fetchAs(`/repos/${repo}/actions/jobs/${jobId}/logs`, 'application/vnd.github+json')
  return res ? await res.text() : ''
}
export async function artifacts(repo: string, runId: number, client?: GitHub): Promise<Artifact[]> {
  const r = await (await gh(client)).page<RestArtifact>(`/repos/${repo}/actions/runs/${runId}/artifacts`, 1, 100)
  return r.items.map(a => ({ id: a.id, name: a.name, size: a.size_in_bytes, expired: !!a.expired, at: a.created_at }))
}
/** An artifact's zip, to save. */
export async function artifactZip(repo: string, id: number, client?: GitHub): Promise<Blob | null> {
  const res = await (await gh(client)).fetchAs(`/repos/${repo}/actions/artifacts/${id}/zip`, 'application/vnd.github+json')
  return res ? await res.blob() : null
}
/** What a manual run asks for: the `workflow_dispatch` inputs of a workflow file. */
export interface DispatchInput { key: string; description: string; required: boolean; default: string; type: string; options: string[] }
/** What the file may say for one input; nobody has checked it. */
interface RawInput { description?: string; required?: boolean; default?: unknown; type?: string; options?: unknown[] }
export async function dispatchInputs(repo: string, path: string, ref: string, client?: GitHub): Promise<DispatchInput[] | null> {
  const f = await file(repo, path, ref, client)
  if (!f?.text) return null
  const { parse } = await import('yaml')
  const doc = parse(f.text) ?? {}
  const on = doc.on ?? doc.true // YAML 1.1 reads a bare `on:` as true
  const wd = typeof on === 'string' ? (on === 'workflow_dispatch' ? {} : null) : Array.isArray(on) ? (on.includes('workflow_dispatch') ? {} : null) : on && 'workflow_dispatch' in on ? (on.workflow_dispatch ?? {}) : null
  if (!wd) return null
  return Object.entries<RawInput | null>(wd.inputs ?? {}).map(([key, v]) => ({
    key, description: v?.description ?? '', required: !!v?.required, default: v?.default === undefined ? '' : String(v.default), type: v?.type ?? 'string', options: (v?.options ?? []).map(String),
  }))
}
/** A step's part of a job log: lines between ##[group] and ##[endgroup] fold under their title. */
export function logSections(text: string): { title: string | null; lines: string[] }[] {
  const out: { title: string | null; lines: string[] }[] = [{ title: null, lines: [] }]
  for (const raw of text.split('\n')) {
    const line = raw.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z /, '').replace(/\r$/, '')
    const g = /^##\[group\](.*)$/.exec(line)
    if (g) { out.push({ title: g[1], lines: [] }); continue }
    if (/^##\[endgroup\]/.test(line)) { out.push({ title: null, lines: [] }); continue }
    out[out.length - 1].lines.push(line)
  }
  return out.filter(s => s.title !== null || s.lines.some(l => l.trim()))
}
