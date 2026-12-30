import { useLiveQuery } from 'dexie-react-hooks'
import { Trash2 } from 'lucide-react'
import { getTrashDays } from '../../core/storage/trash'
import { Page } from '../../app/Shell'
import { href } from '../../app/router'
import { EmptyTrash, TrashList, useTrashed } from './TrashList'

export function Trash() {
  const items = useTrashed(), days = useLiveQuery(getTrashDays, [])
  return (
    <Page title="Trash" icon={Trash2} count={items?.length} actions={!!items?.length && <EmptyTrash count={items.length} />}>
      <TrashList items={items} note={<p className="muted trash-note">{days ? `Deleted for good after ${days} days. ` : 'Kept until you delete them. '}<a href={href('settings/trash')}>Change</a></p>} />
    </Page>
  )
}
