import { ENVS, environmentsOf, type Env } from '../model/environments'
import type { Entry } from './entry'
import { KIND } from './kinds'

/** Before a project had its own list, its environments were in a sealed entry. That one still says what agents may do. Two devices may each have made one: the older is used by both. */
export const envsEntry = <T extends { id: string; entry: Entry }>(items: readonly T[]): T | undefined =>
  items.filter(i => i.entry.type === 'environments' && i.entry.names.length).sort((a, b) => a.id.localeCompare(b.id))[0]
export const envsOf = (project: { environments?: Env[] } | undefined, items: readonly { id: string; entry: Entry }[]): readonly Env[] =>
  (project?.environments?.length ? environmentsOf(project) : envsEntry(items)?.entry.names ?? ENVS)

/*
 * Which environments a credential is for. A key: where it has a value. Anything else: what was chosen, kept in its
 * `environment` field as ids with commas between, or EVERYWHERE, also in environments that are added later.
 */
export const EVERYWHERE = '*'
export const joinEnvs = (ids: readonly string[], envs: readonly Env[]) => (envs.every(e => ids.includes(e.id)) ? EVERYWHERE : ids.join(','))
/** The ids as they are written down, also of environments that are gone. */
export const envIdsOf = (e: Entry): string[] =>
  (KIND[e.kind].envs ? Object.keys(e.envs).filter(id => e.envs[id].value) : (e.fields.environment ?? '').split(',').filter(id => id && id !== EVERYWHERE))
/** What it says itself. Null when it says nothing, or only what is gone. */
function saidBy(e: Entry, envs: readonly Env[]): readonly Env[] | null {
  if (!KIND[e.kind].envs && e.fields.environment === EVERYWHERE) return envs
  const ids = envIdsOf(e), there = envs.filter(x => ids.includes(x.id))
  return there.length ? there : null
}
/**
 * For each of a project's credentials, by id. One that says nothing goes with its service, and a service that says nothing
 * with what belongs to it. Otherwise it is in all of them, or nobody would find it.
 */
export function placesOf(items: readonly { id: string; entry: Entry }[], envs: readonly Env[]): Map<string, readonly Env[]> {
  const said = new Map(items.map(i => [i.id, saidBy(i.entry, envs)])), within = new Map<string, Set<Env>>()
  for (const { id, entry: { service, kind } } of items) {
    // A key without a value says nothing of its service, another credential without a choice is everywhere.
    const own = said.get(id) ?? (KIND[kind].envs ? [] : envs)
    if (service) within.set(service, new Set([...within.get(service) ?? [], ...own]))
  }
  return new Map(items.map(({ id, entry: { service } }) => {
    const members = within.get(id), of = members?.size ? envs.filter(e => members.has(e)) : null
    return [id, said.get(id) ?? (service ? said.get(service) : null) ?? of ?? envs]
  }))
}
