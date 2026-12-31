import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { CalendarClock } from 'lucide-react'
import { getTrashDays, setTrashDays, TRASH_CHOICES } from '@devflow/core/storage/trash'
import { resetSetting } from '@devflow/kit/settings/reset'
import { Select } from '@devflow/ui'
import { SetGroup, SetRow, SetSection } from '@devflow/ui/SettingRows'
import { EmptyTrash, TrashList, useTrashed } from '@devflow/kit/trash/TrashList'

const OPTIONS = TRASH_CHOICES.map(d => ({ value: String(d), label: d ? `For ${d} days` : 'Until emptied' }))

/** Settings → Trash: how long deleted things are kept, and the things themselves. */
export function TrashPanel() {
  const items = useTrashed(), kept = useLiveQuery(getTrashDays, []), [picked, setPicked] = useState<number | null>(null), days = picked ?? kept ?? 0
  const keep = (d: number) => { setPicked(d); return setTrashDays(d) }
  return (
    <SetSection id="trash" title="Trash" views={!!items?.length && <EmptyTrash small count={items.length} />}>
      <SetGroup>
        <SetRow id="keep-deleted" icon={<CalendarClock size={16} />} title="Keep deleted things" onReset={days ? resetSetting('Keep deleted things', () => keep(0), () => keep(days)) : undefined}>
          <Select size="s" className="toolbar-pick" label="Keep deleted things" value={String(days)} options={OPTIONS} onChange={v => void keep(Number(v ?? 0))} />
        </SetRow>
      </SetGroup>
      <TrashList items={items} />
    </SetSection>
  )
}
