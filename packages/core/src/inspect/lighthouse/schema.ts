import { z } from 'zod'
import { DbError } from '../../databases/client'

/** What the helper says of Lighthouse (packages/devflow-chrome-mcp/src/local/lighthouse.js), checked once, where it comes in. */
export const CATEGORY = { performance: 'Performance', accessibility: 'Accessibility', 'best-practices': 'Best practices', seo: 'SEO' } as const
export type Category = keyof typeof CATEGORY
export const CATEGORIES = Object.keys(CATEGORY) as [Category, ...Category[]]
export type Device = 'phone' | 'computer'

const category = z.enum(CATEGORIES), device = z.enum(['phone', 'computer']), web = z.string().regex(/^https?:\/\//), score = z.number().nullable()
const done = z.object({ url: web, id: z.string().nullable(), error: z.string().nullable() })
const base = { id: z.string(), startedAt: z.string(), running: z.boolean(), stopped: z.boolean(), error: z.string().nullable() }
const job = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('install'), ...base }),
  z.object({ kind: z.literal('run'), ...base, device, urls: z.array(web), times: z.number(), turn: z.number(), done: z.array(done) }),
])
const state = z.object({ installed: z.boolean(), version: z.string(), /** This computer's version of Node.js, when it is too old. */ node: z.string().nullable(), job: job.nullable() })
export type LighthouseState = z.output<typeof state>
export type Job = z.output<typeof job>
export type RunJob = Extract<Job, { kind: 'run' }>
export type Done = z.output<typeof done>

const text = z.string().nullable(), number = z.number().nullable()
const place = z.object({ at: text, html: text, url: text, line: number, ms: number, bytes: number, text })
const check = z.object({
  id: z.string(), categories: z.array(category), state: z.enum(['failed', 'passed', 'manual']), title: z.string(), about: z.string(), value: z.string().nullable(), weight: z.number(),
  /** What the page would gain, by Lighthouse's own reckoning. */ ms: z.number().nullable(), shift: z.number().nullable(), places: z.array(place), more: z.number(),
})
const result = z.object({
  id: z.string(), url: web, /** Where it ended up. */ final: web, device, times: z.number(), at: z.string(), version: z.string(),
  scores: z.object({ performance: score, accessibility: score, 'best-practices': score, seo: score }),
  metrics: z.array(z.object({ id: z.string(), value: z.number().nullable(), score })), checks: z.array(check),
  film: z.array(z.object({ ms: z.number(), data: z.string().startsWith('data:image/') })),
})
export type LighthouseResult = z.output<typeof result>
export type LighthouseCheck = z.output<typeof check>
export type LighthousePlace = z.output<typeof place>
export type Scores = LighthouseResult['scores']

const read = <T>(schema: z.ZodType<T>, raw: unknown): T => {
  const r = schema.safeParse(raw)
  if (r.success) return r.data
  throw new DbError('The helper gave an answer DevFlow can’t read. Reload DevFlow, then try again.', 'failed')
}
export const stateOf = (raw: unknown) => read(state, raw)
/** null: the helper doesn't keep it any more. */
export const resultOf = (raw: unknown) => read(z.object({ result: result.nullable() }), raw).result
export const reportOf = (raw: unknown) => read(z.object({ html: z.string() }), raw).html
