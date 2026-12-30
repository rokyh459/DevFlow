import { useLiveQuery } from 'dexie-react-hooks'
import { Trash2 } from 'lucide-react'
import { getTrashDays } from '@devflow/core/storage/trash'
import { Page } from '@devflow/kit/layout/Page'
import { href } from '@devflow/kit/routing/router'
import { EmptyTrash, TrashList, useTrashed } from '@devflow/kit/trash/TrashList'

export function Trash() {
  const items = useTrashed(), days = useLiveQuery(getTrashDays, [])
  return (
    <Page title="Trash" icon={Trash2} count={items?.length} actions={!!items?.length && <EmptyTrash count={items.length} />}>
      <TrashList items={items} note={<p className="muted trash-note">{days ? `Deleted for good after ${days} days. ` : 'Kept until you delete them. '}<a href={href('settings/trash')}>Change</a></p>} />
    </Page>
  )
}
