import { db } from '../../database/db'
import { execute } from '../actions/registry'
import { ENTITY_TYPES } from '../model/schemas'
import { getLocal, setLocal } from '../session'
import { wsKey } from '../workspace/scope'

/** How long deleted things stay in Trash, in days; 0: until it is emptied by hand, as it always was. */
export const TRASH_CHOICES = [0, 30, 90] as const
export const TRASH_KEY = 'devflow_trash_days'
export const getTrashDays = async () => {
  const d = await getLocal<number>(wsKey(TRASH_KEY), 0)
  return (TRASH_CHOICES as readonly number[]).includes(d) ? d : 0
}
export const setTrashDays = (days: number) => setLocal(wsKey(TRASH_KEY), days)

/** Deletes for good what has been in Trash longer than the person chose. Does nothing unless they did. */
export async function clearOldTrash(now = Date.now()): Promise<number> {
  const days = await getTrashDays()
  if (!days) return 0
  const before = new Date(now - days * 86_400_000).toISOString()
  const ids = (await Promise.all(ENTITY_TYPES.map(t => db.entityTable(t).filter(r => !!r.deletedAt && r.deletedAt < before).primaryKeys()))).flat() as string[]
  if (!ids.length) return 0
  await execute('trash.empty', { ids }, { via: 'system', actor: null })
  return ids.length
}
