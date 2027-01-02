import { z } from 'zod'
import { ActionError } from '../actions/registry'
import { cleanUrl } from '../bug/report'
import { WEIGHT } from '../inspect/found'
import { groupOf, metricsOf, problemsOf, sentTo } from '../inspect/lighthouse/results'
import { CATEGORIES, resultOf, stateOf, type RunJob } from '../inspect/lighthouse/schema'
import type { ToolKit } from './kit'

/*
 * Lighthouse for agents: the scores of a page and what to fix, as the person has them in Inspect. It looks at a page the way a
 * stranger would, in a browser of its own without the person's sign-ins. Getting Lighthouse stays the person's to do.
 */
export const pageAuditInput = z.object({
  url: z.string().max(4000).regex(/^https?:\/\//, 'Start with http:// or https://').describe('localhost works too'),
  device: z.enum(['phone', 'computer']).default('phone'),
  category: z.enum(CATEGORIES).optional(),
  limit: z.number().int().min(1).max(50).default(12),
  run: z.string().optional().describe('From a “running” answer, to go on with it'),
}).strict()
export type PageAuditInput = z.output<typeof pageAuditInput>

type Ask = (request: { op: string } & Record<string, unknown>) => Promise<unknown>
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
/** An agent's call ends after a minute. */
const WAIT = 40_000, PLACES = 5

export async function auditPage(ask: Ask, i: PageAuditInput) {
  const look = async () => stateOf(await ask({ op: 'local.lhState' }))
  let s = await look()
  if (!s.installed) throw new ActionError('Lighthouse isn’t on this computer yet. The person gets it in DevFlow: Inspect on any page, then its Lighthouse tab.', 'not_found')
  if (!i.run) {
    if (s.job?.running) throw new ActionError('Lighthouse is busy with another page. Try again in half a minute.')
    s = stateOf(await ask({ op: 'local.lhRun', urls: [i.url], device: i.device, times: 1 }))
  }
  const id = i.run ?? s.job?.id, own = () => (s.job?.kind === 'run' && s.job.id === id ? s.job : null)
  for (const end = Date.now() + WAIT; own()?.running && Date.now() < end;) { await wait(700); s = await look() }
  const job: RunJob | null = own()
  if (!job) throw new ActionError('That run is gone: another one was started after it. Ask again without `run`.', 'not_found')
  if (job.running) return { status: 'running', run: id, note: 'The page takes long. Ask again with this `run` in half a minute.' }
  if (job.stopped) throw new ActionError('The person stopped it.')
  const done = job.done.find(d => d.id)
  const r = done?.id ? resultOf(await ask({ op: 'local.lhRead', id: done.id })) : null
  if (!r) throw new ActionError(`The page couldn’t be looked at. ${job.error ?? job.done[0]?.error ?? 'Its result isn’t kept any more.'}`)
  const all = problemsOf(r, i.category), moved = sentTo(r)
  return {
    url: cleanUrl(r.url), ...(moved ? { sentTo: moved, note: 'It was sent on, probably to sign in. All of this is about that page.' } : {}), at: r.at, device: r.device, scores: r.scores,
    metrics: Object.fromEntries(metricsOf(r).map(m => [m.label, m.value])), problems: all.length,
    worst: all.slice(0, i.limit).map(p => ({
      title: p.title, category: groupOf(p), weight: WEIGHT[p.weight], ...(p.saves ? { saves: p.saves } : {}), fix: p.fix,
      ...(p.places.length ? { places: p.places.slice(0, PLACES).map(x => [x.at[0], x.html, x.note].filter(Boolean).join(' | ')), of: p.places.length + p.left } : {}),
    })),
  }
}

export function addLighthouseTools({ add, db }: ToolKit) {
  add('page_audit', 'How good a page is', 'Google’s Lighthouse: a page’s scores for speed, accessibility, best practices and SEO, and what to fix, the worst first, with the elements and files. It isn’t signed in.',
  pageAuditInput, { openWorldHint: true }, async i => {
    if (!db) throw new ActionError('Lighthouse can’t be reached from here.')
    return auditPage(db, i)
  })
}
