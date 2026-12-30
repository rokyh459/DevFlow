import { File, Folder, X } from 'lucide-react'
import { choose, coveredBy, type Pick } from '@devflow/core/local/pick'
import { Button, Checkbox, Tooltip } from '@devflow/ui'
import type { PathRow } from './Rows'

/** Over the list: ticks all that is listed, or none of it. */
export function TickAll({ rows, picks, onPicks }: { rows: PathRow[]; picks: Pick[]; onPicks: (picks: Pick[]) => void }) {
  const free = rows.filter(r => !coveredBy(r.path, picks)), taken = new Set(picks.map(p => p.path)), on = free.filter(r => taken.has(r.path)).length
  const all = rows.length > 0 && on === free.length
  return <Checkbox className="folder-all" label="Select all" checked={all} indeterminate={on > 0 && !all} disabled={!free.length} onChange={() => onPicks(choose(picks, free, !all))} />
}

/** What was chosen so far, also in other folders. Always as tall, so the list stays where it is. */
export function Chosen({ picks, onPicks }: { picks: Pick[]; onPicks: (picks: Pick[]) => void }) {
  return (
    <section className="folder-chosen" aria-label="Chosen">
      <header><span role="status">{picks.length ? `${picks.length} chosen` : 'Nothing chosen yet'}</span>
        {picks.length > 0 && <Button size="s" variant="ghost" onClick={() => onPicks([])}>Clear</Button>}</header>
      {picks.length ? <ul className="edge-y">{picks.map(p => {
        const Icon = p.folder ? Folder : File
        return (
          <li key={p.path}><Icon size={13} aria-hidden="true" /><Tooltip content={p.path}><span tabIndex={0}>{p.name}</span></Tooltip>
            <button type="button" aria-label={`Leave out ${p.name}`} onClick={() => onPicks(choose(picks, [p], false))}><X size={13} /></button></li>
        )
      })}</ul> : <p>Tick files and folders. They stay chosen while you open other folders.</p>}
    </section>
  )
}
