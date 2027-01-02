import { cleanUrl } from '../../bug/report'
import { time } from '../calls'
import type { Place, Problem, Weight } from '../found'
import { CATEGORY, type Category, type LighthouseCheck, type LighthousePlace, type LighthouseResult } from './schema'

export type Tone = 'green' | 'amber' | 'red'
/** Lighthouse's own limits. */
export const toneOf = (score: number | null): Tone | undefined => (score === null ? undefined : score >= 90 ? 'green' : score >= 50 ? 'amber' : 'red')

/** By the ids Lighthouse has for them. */
export const METRIC: Record<string, { label: string; about: string }> = {
  'first-contentful-paint': { label: 'First paint', about: 'When the first text or picture shows. Good: under 1.8 s.' },
  'largest-contentful-paint': { label: 'Largest paint', about: 'When the biggest text or picture shows. Good: under 2.5 s.' },
  'total-blocking-time': { label: 'Blocked', about: 'How long scripts kept the page from answering a click. Good: under 200 ms.' },
  'cumulative-layout-shift': { label: 'Layout jumps', about: 'How much moved while the page loaded. Good: under 0.1.' },
  'speed-index': { label: 'Speed index', about: 'How soon the page looks finished. Good: under 3.4 s.' },
}
export interface Metric { id: string; label: string; about: string; value: string; tone: Tone | undefined }
export const metricText = (id: string, value: number | null) =>
  (value === null ? '—' : id === 'cumulative-layout-shift' ? String(Math.round(value * 100) / 100) : time(Math.round(value)))
export const metricsOf = (r: LighthouseResult): Metric[] => r.metrics.filter(m => METRIC[m.id]).map(m => ({
  id: m.id, ...METRIC[m.id], value: metricText(m.id, m.value), tone: toneOf(m.score === null ? null : m.score * 100),
}))

const LINK = /\[([^\]]+)\]\((https?:[^)\s]+)\)/g
/** Lighthouse explains in Markdown, and ends with where to read on: that becomes a link of its own. */
function explained(about: string): { fix: string; more?: string } {
  const more = [...about.matchAll(LINK)].map(m => m[2]).at(-1)
  const fix = about.replace(/\s*\[Learn[^\]]*\]\([^)]*\)\.?/g, '').replace(LINK, '$1').trim()
  return { fix, ...(more ? { more } : {}) }
}
const size = (n: number) => (n >= 1024 ** 2 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`)
const placeOf = (p: LighthousePlace): Place => {
  const facts = [p.ms !== null && p.ms >= 1 && time(Math.round(p.ms)), p.bytes !== null && p.bytes >= 1024 && size(p.bytes)].filter(Boolean).join(', ')
  // An element is known by its HTML; its picture's address only says it twice.
  const what = p.html && !facts ? p.text : [p.text, p.url && `${cleanUrl(p.url)}${p.line ? `:${p.line}` : ''}`].filter(Boolean).join(' ')
  return { at: p.at ? [p.at] : [], ...(p.html ? { html: p.html } : {}), ...(what || facts ? { note: [facts, what].filter(Boolean).join(': ') } : {}) }
}

/** By what it costs: seconds for speed, and for the others how much of the score Lighthouse gives it. */
function weightOf(c: LighthouseCheck): Weight {
  if (c.categories.includes('performance')) {
    const ms = c.ms ?? 0, shift = c.shift ?? 0
    return ms >= 1000 || shift >= 0.25 ? 3 : ms >= 200 || shift >= 0.1 ? 2 : 1
  }
  if (c.categories.includes('accessibility')) return c.weight >= 7 ? 3 : c.weight >= 3 ? 2 : 1
  return c.weight >= 4 ? 3 : c.weight >= 1 ? 2 : 1
}
export interface LighthouseProblem extends Problem { categories: Category[]; /** What fixing it saves. */ saves: string | null; /** How many more places there are than are kept. */ left: number }
const problemOf = (c: LighthouseCheck): LighthouseProblem => ({
  id: c.id, title: c.title.replace(/`/g, '').replace(/\.$/, ''), ...explained(c.about), weight: weightOf(c), places: c.places.map(placeOf), categories: c.categories,
  saves: c.ms ? `Saves ${time(c.ms)}` : /^Est savings of/.test(c.value ?? '') ? c.value!.replace(/^Est savings of/, 'Saves') : null, left: c.more,
})
/** What didn't pass, the worst first: by weight, then by the time it costs, then by how often it is there. */
export function problemsOf(r: LighthouseResult, only?: Category): LighthouseProblem[] {
  const own = r.checks.filter(c => c.state === 'failed' && (!only || c.categories.includes(only))), ms = new Map(own.map(c => [c.id, c.ms ?? 0]))
  return own.map(problemOf).sort((a, b) => b.weight - a.weight || ms.get(b.id)! - ms.get(a.id)! || b.places.length + b.left - a.places.length - a.left || a.title.localeCompare(b.title))
}
export const othersOf = (r: LighthouseResult, state: 'passed' | 'manual', only?: Category) => r.checks.filter(c => c.state === state && (!only || c.categories.includes(only)))
export const groupOf = (p: LighthouseProblem) => p.categories.map(c => CATEGORY[c]).join(', ')

/** Where it was sent instead, as when it has to sign in first. null: the page itself was looked at. */
export function sentTo(r: Pick<LighthouseResult, 'url' | 'final'>): string | null {
  const from = new URL(r.url), to = new URL(r.final), plain = (p: string) => p.replace(/\/+$/, '')
  if (from.host === to.host && plain(from.pathname) === plain(to.pathname)) return null
  return from.host === to.host ? to.pathname : `${to.host}${to.pathname}`
}
