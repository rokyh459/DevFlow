import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { CalendarClock } from 'lucide-react'
import { getTrashDays, setTrashDays, TRASH_CHOICES } from '../../core/storage/trash'
import { Select } from '../../ui'
import { SetGroup, SetRow, SetSection } from './parts'
import { EmptyTrash, TrashList, useTrashed } from '../trash/TrashList'

const OPTIONS = TRASH_CHOICES.map(d => ({ value: String(d), label: d ? `For ${d} days` : 'Until emptied' }))

/** Settings → Trash: how long deleted things are kept, and the things themselves. */
export function TrashPanel() {
  const items = useTrashed(), kept = useLiveQuery(getTrashDays, []), [picked, setPicked] = useState<number | null>(null), days = picked ?? kept ?? 0
  const keep = (d: number) => { setPicked(d); return setTrashDays(d) }
  return (
    <SetSection id="trash" title="Trash">
      <SetGroup>
        <SetRow icon={<CalendarClock size={16} />} title="Keep deleted things">
          <Select size="s" className="toolbar-pick" label="Keep deleted things" value={String(days)} options={OPTIONS} onChange={v => void keep(Number(v ?? 0))} />
        </SetRow>
      </SetGroup>
      <TrashList items={items} note={!!items?.length && <EmptyTrash small count={items.length} />} />
    </SetSection>
  )
}
