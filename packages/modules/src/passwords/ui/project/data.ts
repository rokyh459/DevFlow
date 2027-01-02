import type { Env } from '@devflow/core/model/environments'
import { envsOf, placesOf } from '@devflow/core/secrets/envs'
import type { Item, PasswordData } from '../data'

export interface Credentials {
  envs: readonly Env[]; all: Item[]; services: Item[]; keys: Item[]; byId: Map<string, Item>
  /** The environments each is for, by its id. */
  where: Map<string, readonly Env[]>
}
/** What one project has. A login that stands for one in Passwords has that one's values. */
export function ofProject(data: PasswordData, projectId: string): Credentials {
  const mine = data.items.filter(i => i.projectId === projectId), all = mine.filter(i => i.entry.type === 'entry').map(i => linked(data, i))
  const envs = envsOf(data.projects.get(projectId), mine)
  return {
    envs, all, services: all.filter(i => i.entry.kind === 'service'), keys: all.filter(i => i.entry.kind === 'key'), byId: data.byId, where: placesOf(all, envs),
  }
}
export function linked(data: PasswordData, item: Item): Item {
  const from = item.entry.login ? data.byId.get(item.entry.login) : undefined, there = from?.entry
  // Which environments it is for is this project's own.
  const fields = there && { ...there.fields, environment: item.entry.fields.environment ?? '' }
  return there && fields ? { ...item, from, entry: { ...item.entry, fields, sites: there.sites, factors: there.factors, own: there.own } } : item
}
