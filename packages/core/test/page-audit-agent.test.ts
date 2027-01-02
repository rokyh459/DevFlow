import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { auditPage, pageAuditInput } from '@devflow/core/agent/lighthouse'
import { shorten } from '../../devflow-chrome-mcp/src/local/lighthouseShort.js'
import { lhr } from '../../devflow-chrome-mcp/test/fakes/lighthouse.js'

const URL_ = 'http://localhost:3000/?token=s3cret'
const input = (more = {}) => pageAuditInput.parse({ url: URL_, ...more })
/** A helper that is done after being asked `after` times. */
function helper({ after = 1, installed = true, error = null as string | null, busy = false } = {}) {
  let job: Record<string, unknown> | null = busy ? { kind: 'run', id: 'other', running: true, error: null } : null, n = 0
  const asked: string[] = [], common = { startedAt: '2026-01-01T00:00:00Z', stopped: false, device: 'phone', urls: [URL_], times: 1, turn: 1 }
  const state = () => ({ installed, version: '13.9.1', node: null, job: job && { ...common, done: [], ...job } })
  const ask = async (r: { op: string } & Record<string, unknown>) => {
    asked.push(r.op)
    if (r.op === 'local.lhRun') { job = { kind: 'run', id: 'mine', running: true, error: null }; return state() }
    if (r.op === 'local.lhRead') return { result: { id: 'result-1', url: URL_, device: 'phone', times: 1, ...shorten(lhr()), final: 'http://localhost:3000/login' } }
    if (job?.id === 'mine' && ++n >= after) job = { ...job, running: false, error, done: error ? [] : [{ url: URL_, id: 'result-1', error: null }] }
    return state()
  }
  return { ask, asked }
}
beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })
/** The answer of one that is done. */
const told = async (i: object) => { const r = await settle(auditPage(helper().ask, input(i))); if (!('worst' in r)) throw new Error('still running'); return r }
const settle = async <T,>(work: Promise<T>) => { work.catch(() => {}); await vi.advanceTimersByTimeAsync(60_000); return work }

it('gives the scores and the worst problems with where they are, and says when it was sent to sign in', async () => {
  const r = await told({ limit: 3 })
  expect(r).toMatchObject({ sentTo: '/login', scores: { performance: 91 }, metrics: { 'Largest paint': '2.5 s' }, worst: [{ title: 'Render-blocking requests', saves: 'Saves 1.8 s' }, {}, {}] })
  expect(r.problems).toBeGreaterThan(3); expect(JSON.stringify(r)).not.toContain('s3cret')
  const seo = await told({ category: 'seo' })
  expect(seo.worst.every(p => p.category.includes('SEO'))).toBe(true)
})
it('says it is running when a page takes long, and goes on with that run', async () => {
  const h = helper({ after: 70 }), first = await settle(auditPage(h.ask, input()))
  expect(first).toMatchObject({ status: 'running', run: 'mine' })
  expect(await settle(auditPage(h.ask, input({ run: 'mine' })))).toMatchObject({ scores: { seo: 73 } })
  expect(h.asked.filter(op => op === 'local.lhRun')).toHaveLength(1)
  await expect(settle(auditPage(h.ask, input({ run: 'older' })))).rejects.toThrow(/without `run`/)
})
it('leaves getting Lighthouse to the person, waits its turn, and tells what went wrong', async () => {
  const none = helper({ installed: false })
  await expect(settle(auditPage(none.ask, input()))).rejects.toThrow(/isn’t on this computer yet/)
  expect(none.asked).toEqual(['local.lhState'])
  await expect(settle(auditPage(helper({ busy: true }).ask, input()))).rejects.toThrow(/busy/)
  await expect(settle(auditPage(helper({ error: 'The page didn’t open.' }).ask, input()))).rejects.toThrow(/didn’t open/)
  for (const url of ['file:///etc/passwd', 'chrome://settings', 'localhost:3000']) expect(() => pageAuditInput.parse({ url })).toThrow()
})
