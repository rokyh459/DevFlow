import React from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../database/db'
import { Paged } from '../../ui'
import { ActorMark } from './Activity'
import { ago, useAuth } from '../../app/format'

/** What happened to one record, newest first. */
export function HistoryList({ targetId }: { targetId: string }) {
  const me = useAuth()
  const list = useLiveQuery(() => db.activity.orderBy('at').reverse().filter(a => a.targets.some(t => t.id === targetId)).toArray(), [targetId])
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
