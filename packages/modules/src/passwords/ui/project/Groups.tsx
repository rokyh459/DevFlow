import { useMemo } from 'react'
import { CircleCheck } from 'lucide-react'
import type { Env } from '@devflow/core/model/environments'
import type { Item } from '../data'
import { underName } from '../kinds'
import { Row } from '../List'
import type { Credentials } from './data'
import { columnsOf, groupsOf, type Group } from './grouping'
import { KeyRow } from './Keys'
import { aboutService } from './Service'

/** How many of the keys have a value here. */
export function SetCount({ items, env }: { items: readonly Item[]; env: Env }) {
  const keys = items.filter(i => i.entry.kind === 'key'), set = keys.filter(i => i.entry.envs[env.id]?.value).length
  return keys.length > 0 && <span className="row-meta pw-count">
    {set === keys.length && <CircleCheck size={13} aria-hidden="true" />}{set} of {keys.length} set</span>
}

export function Groups({ items, env, all }: { items: readonly Item[]; env: Env; all: Credentials }) {
  const { columns, lone } = useMemo(() => {
    const groups = groupsOf(items, all.byId)
    return { columns: columnsOf(groups.filter(g => g.id !== 'service')), lone: groups.find(g => g.id === 'service') }
  }, [items, all])
  const row = (i: Item) => (i.entry.kind === 'key' ? <KeyRow key={i.id} item={i} env={env} />
    : <Row key={i.id} item={i} note={i.entry.kind === 'service' ? aboutService(i) : undefined} />)
  const box = ({ id, title, service, of }: Group) => (
    <section key={id} className="pw-group" aria-label={title}>
      <div className="pw-head">{service ? <Row item={service} note={aboutService(service) ?? underName(service.entry)}
        end={<SetCount items={of} env={env} />} />
        : <div className="pw-kind"><h3 className="label">{title}</h3><SetCount items={of} env={env} /></div>}</div>
      <div className="rows">{of.map(row)}</div>
    </section>
  )
  return <>
    {columns.length > 0 && <div className="pw-columns">{columns.map((groups, n) => <div key={n} className="pw-column">{groups.map(box)}</div>)}</div>}
    {/* Over the whole width: they are only names, and would make one column much longer. */}
    {lone && <div className="pw-wide">{box(lone)}</div>}
  </>
}
