import { CATEGORIES, type Category, type LighthouseResult, type Scores } from './schema'

/** What is kept of a run for good: its scores, its numbers, and the ids of what failed. Never what is on the page. */
export interface Run { id: string; at: string; times: number; scores: Scores; metrics: Record<string, number | null>; failed: string[] }
/** By device and page, the newest first. */
export type Runs = Record<string, Run[]>
const EACH = 30, PAGES = 100

export const runOf = (r: LighthouseResult): Run => ({
  id: r.id, at: r.at, times: r.times, scores: r.scores, metrics: Object.fromEntries(r.metrics.map(m => [m.id, m.value])), failed: r.checks.filter(c => c.state === 'failed').map(c => c.id),
})
const newest = (runs: readonly Run[]) => runs[0]?.at ?? ''
/** The pages that were run last stay. The same run twice is one. */
export function addRun(all: Runs, key: string, run: Run): Runs {
  const own = [run, ...(all[key] ?? []).filter(r => r.id !== run.id)].sort((a, b) => b.at.localeCompare(a.at)).slice(0, EACH)
  return Object.fromEntries(Object.entries({ ...all, [key]: own }).sort(([, a], [, b]) => newest(b).localeCompare(newest(a))).slice(0, PAGES))
}

/** `scores`: by how much each went up, 0 when it didn't change or isn't known. */
export interface Since { scores: Record<Category, number>; fixed: string[]; fresh: string[] }
export function since(run: Run, before: Run): Since {
  const up = (c: Category) => { const now = run.scores[c], was = before.scores[c]; return now === null || was === null ? 0 : now - was }
  return {
    scores: Object.fromEntries(CATEGORIES.map(c => [c, up(c)])) as Since['scores'],
    fixed: before.failed.filter(id => !run.failed.includes(id)), fresh: run.failed.filter(id => !before.failed.includes(id)),
  }
}
