import { KIND } from '@devflow/core/secrets/kinds'
import type { Item } from '../../store/entries'

export interface Group { id: string; title: string; /** Heads what is of it. */ service?: Item; of: Item[] }
const HEAD = 1.5

/** What is of a service under it, the rest by kind, and the services that have nothing in one group at the end. */
export function groupsOf(items: readonly Item[], byId: ReadonlyMap<string, Item>): Group[] {
  const by = new Map<string, Group>(), lone: Item[] = [], kinds: Group[] = []
  for (const i of items) {
    const { kind, service: id } = i.entry, service = id ? byId.get(id) : undefined, key = service ? service.id : kind
    if (kind === 'service') continue
    if (!by.has(key)) by.set(key, { id: key, title: service?.entry.title ?? KIND[kind].many, service, of: [] })
    by.get(key)!.of.push(i)
  }
  for (const i of items) if (i.entry.kind === 'service' && !by.has(i.id)) lone.push(i)
  const services = [...by.values()].filter(g => g.service || !kinds.push(g)).sort((a, b) => a.title.localeCompare(b.title))
  for (const g of services) g.of.sort((a, b) => Number(b.entry.kind === 'key') - Number(a.entry.kind === 'key'))
  return [...services, ...kinds, ...(lone.length ? [{ id: 'service', title: KIND.service.many, of: lone }] : [])]
}

/**
 * Two columns of about the same height: the largest are divided first, and in each column they keep their order.
 * By what is in them and not by how tall they are, so that showing a value moves nothing across.
 */
export function columnsOf(groups: readonly Group[]): Group[][] {
  const tall = [0, 0], at = new Map<string, number>()
  for (const g of [...groups].sort((a, b) => b.of.length - a.of.length)) {
    const column = tall[1] < tall[0] ? 1 : 0
    at.set(g.id, column)
    tall[column] += g.of.length + HEAD
  }
  return [0, 1].map(n => groups.filter(g => at.get(g.id) === n)).filter(c => c.length)
}
