import { db } from '@devflow/core/database/db'
import { isOn } from '@devflow/core/modules/flags'
import { isLive } from '@devflow/core/model/plan'
import type { Entry } from '@devflow/kit/registry/search'
import { openRecords } from '../store/entries'
import { join, keysNow } from '../store/lock'
import { openDetail } from './Detail'
import { KIND_ICON, underName } from './kinds'

/** Only while it is open: locked, the search doesn't say that there is anything. */
export async function passwordEntries(): Promise<Entry[]> {
  await join()
  const keys = keysNow()
  if (!keys) return []
  const { items } = await openRecords(keys, (await db.secrets.toArray()).filter(isLive))
  return items.filter(i => i.entry.type === 'entry' && (!i.projectId || isOn('passwords.projects'))).map(({ id, entry: e, updatedAt }) => {
    const Icon = KIND_ICON[e.kind]
    return { id, label: e.title, keys: ['password', 'login', ...e.tags, ...e.sites], hint: underName(e), icon: <Icon size={15} />, group: 'Passwords', at: updatedAt, open: () => { openDetail(id) } }
  })
}
