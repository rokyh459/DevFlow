import type { Command } from '@devflow/core/shortcuts/commands'
import { Keys } from '@devflow/kit/shortcuts/shortcuts'

/** Every place in the list starts the same way ("In a project"), so only what differs is said. */
const place = (c: Command) => {
  if (c.scope === 'app') return 'Everywhere'
  const name = c.group.replace(/^(In|On) ((an?|the) )?/, '')
  return name[0].toUpperCase() + name.slice(1)
}

/** What a key of the keyboard does: a part for each way to press it, and in it the page, then what it does there. */
export function KeyTip({ keys, start, uses, kept }: { keys: string; /** Other keys follow it. */ start?: string; uses: { keys: string; c: Command }[]; kept: boolean }) {
  const ways = [...new Set(uses.map(u => u.keys))]
  if (!start && !ways.length) return <span className="kb-tip-one"><Keys keys={keys} />{kept ? 'Kept by the browser' : 'Free'}</span>
  return (
    <span className="kb-tip">
      {start && <span className="kb-tip-one"><Keys keys={start} />Then another key</span>}
      {ways.map(way => (
        <span key={way} className="kb-tip-way">
          <Keys keys={way} />
          {uses.filter(u => u.keys === way).map(({ c }) => <span key={c.id} className="kb-tip-use"><small>{place(c)}</small><span>{c.label}</span></span>)}
        </span>
      ))}
    </span>
  )
}
