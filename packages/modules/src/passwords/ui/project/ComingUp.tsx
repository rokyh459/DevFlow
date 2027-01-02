import { soon, todayUtc, whenText } from '@devflow/core/secrets/dates'
import { day } from '@devflow/kit/data/format'
import { Card, CardHeader } from '@devflow/ui'
import type { Item } from '../data'
import { Row } from '../List'

/** What is over or comes within the month, the first one first. `env`: without what is only of another environment. */
export function ComingUp({ items, env }: { items: Item[]; env: string }) {
  const today = todayUtc(), list = items.flatMap(item => soon(item.entry, today).filter(d => !d.env || d.env === env).map(d => ({ item, d })))
    .sort((a, b) => a.d.day.localeCompare(b.d.day))
  return list.length > 0 && <Card><CardHeader title="Coming up" /><div className="rows">{list.map(({ item, d }) => (
    <Row key={`${item.id}.${d.what}.${d.env ?? ''}`} item={item} note={<span className={d.day <= today ? 'pw-warn' : undefined}>{whenText(d, day, today)}</span>} />))}</div></Card>
}
