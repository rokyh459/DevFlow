import type { LocalCompose, LocalScript, ScriptRef } from './client'

/** What Start work does with a project, told from its scripts and containers. */

/** Scripts that stay running, by the names they usually have. */
export const SERVES = /^(dev|start|serve|watch|preview|storybook)([:.-]|$)/
const ORDER = ['dev', 'start', 'serve']
export const scriptKey = (s: ScriptRef) => `${s.dir}:${s.name}`
/** The ones to choose from, the likeliest first: the project's own before a package's, `dev` before `start`. */
export function workScripts<T extends ScriptRef>(scripts: T[]): T[] {
  const rank = (s: ScriptRef) => { const i = ORDER.indexOf(s.name); return i < 0 ? ORDER.length : i }, deep = (s: ScriptRef) => (s.dir ? s.dir.split('/').length : 0)
  return scripts.filter(s => SERVES.test(s.name)).sort((a, b) => Number(rank(a) === ORDER.length) - Number(rank(b) === ORDER.length) || deep(a) - deep(b) || rank(a) - rank(b))
}
/** The one to run: the one chosen, while it is there. */
export const workScript = (scripts: LocalScript[], chosen: string | null) => scripts.find(s => scriptKey(s) === chosen) ?? workScripts(scripts)[0] ?? null

/** Every container runs, or did its work and ended well (a migration does), and at least one still runs. */
export const allUp = ({ services }: Pick<LocalCompose, 'services'>) => services.some(s => s.running) && services.every(s => s.running || !!s.container && s.code === 0)
/** Why the containers aren't ready: `wait` for one that is still starting, or what went wrong with one. */
export function notReady({ services }: Pick<LocalCompose, 'services'>): { wait: string[] } | { error: string } | null {
  const name = (s: LocalCompose['services'][number]) => s.service ?? s.container ?? 'A container'
  const ended = services.find(s => !s.running && s.container && s.code), ill = services.find(s => s.running && s.health === 'unhealthy')
  if (ended) return { error: `${name(ended)} stopped (${ended.code}).` }
  if (ill) return { error: `${name(ill)} runs, but its health check fails.` }
  const wait = services.filter(s => s.running && s.health === 'starting').map(name)
  return wait.length ? { wait } : null
}
