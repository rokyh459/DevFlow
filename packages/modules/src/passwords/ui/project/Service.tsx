import type { Entry } from '@devflow/core/secrets/entry'
import { amountText, monthly, nextRenewal, todayUtc } from '@devflow/core/secrets/dates'
import { envIdsOf } from '@devflow/core/secrets/envs'
import { KIND } from '@devflow/core/secrets/kinds'
import { SERVICES } from '@devflow/core/secrets/services'
import { day } from '@devflow/kit/data/format'
import { Dropdown, Field } from '@devflow/ui'
import type { Item } from '../data'
import { Row } from '../List'
import type { Credentials } from './data'

const PER: Record<string, string> = { Monthly: ' a month', Yearly: ' a year', Once: ' once' }
export function priceOf({ fields: f }: Entry): string {
  const price = Number((f.price ?? '').replace(',', '.')), cycle = f.cycle ?? ''
  return price > 0 ? amountText(price, (f.currency ?? '').trim().toUpperCase()) + (PER[cycle] ?? '') : cycle === 'Free' ? 'Free' : f.price ?? ''
}
/** Under its name: the plan, the price and when it renews. */
export const aboutService = ({ entry: e }: Item) =>
  [e.fields.plan, priceOf(e), e.fields.renews && `renews ${day(nextRenewal(e, todayUtc()))}`].filter(Boolean).join(' · ') || undefined

/** What the project pays each month, a yearly price in twelfths. */
export function Costs({ services }: { services: Item[] }) {
  const all = monthly(services.map(s => s.entry))
  return all.length ? <span className="row-meta pw-cost">{all.map(c => amountText(c.amount, c.currency)).join(' + ')} a month</span> : null
}

/** On a service's page: the keys, logins and the rest that are of it, with where each is. */
export function OfService({ id, all }: { id: string; all: Credentials }) {
  const list = all.all.filter(i => i.entry.service === id), without = (i: Item) => KIND[i.entry.kind].envs && !envIdsOf(i.entry).length
  return list.length > 0 && <section><h3 className="label">Credentials</h3><div className="rows">{list.map(i =>
    <Row key={i.id} item={i} note={without(i) ? 'Not set' : all.where.get(i.id)!.map(e => e.name).join(', ')} />)}</div></section>
}

/** A well-known one fills in its name and links. What was typed already stays. */
export function StartFrom({ value: v, onChange }: { value: Entry; onChange: (p: Partial<Entry>) => void }) {
  return <Field label="Start from"><Dropdown label="Start from" allowEmpty="Another service" value={SERVICES.find(s => s.name === v.title)?.name ?? null}
    options={SERVICES.map(s => ({ value: s.name, label: s.name }))} onChange={name => {
      const s = SERVICES.find(x => x.name === name)
      if (s) onChange({ title: s.name, sites: v.sites.some(Boolean) ? v.sites : [s.site], fields: { ...s.fields, ...Object.fromEntries(Object.entries(v.fields).filter(([, x]) => x)) } })
    }} /></Field>
}
