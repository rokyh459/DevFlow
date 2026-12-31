import { useMemo } from 'react'
import type { Activity } from '@devflow/core/model/schemas'
import { Paged } from '@devflow/ui'
import { ActorMark, newestFirst } from './Feed'
import { ago, useAccount } from '../data/format'
import { useRows } from '../data/hooks'

/** What happened to one record, newest first. */
export function HistoryList({ targetId }: { targetId: string }) {
  const me = useAccount()
  // All of it at once, and shared: going through it one by one from the database took seconds once there were thousands.
  const all = useRows<Activity>('activity', false)
  const list = useMemo(() => all?.filter(a => a.targets.some(t => t.id === targetId)).sort(newestFirst), [all, targetId])
  if (!list?.length) return null
  return (
    <section className="section">
      <div className="section-head"><h2>History</h2></div>
      <Paged items={list} size={10} noun={['change', 'changes']} label="Pages of History">{page => <ol className="history">
        {page.map(h => (
          <li key={h.id}><ActorMark via={h.via} actor={h.actor} me={me} /><span>{h.summary}</span><time className="faint" dateTime={h.at} title={new Date(h.at).toLocaleString()}>{ago(h.at)}</time></li>
        ))}
      </ol>}</Paged>
    </section>
  )
}
