import { db, getKV, setKV, type AppNotification } from '../database/db'
import { newId, nowIso } from './model/ids'
import { currentLogin } from './session'
import { emitChange } from './events'

/**
 * Turn what arrived from other people since the last check into notifications:
 * tasks and bugs newly assigned to you, comments that @mention you, and repo edits waiting for an admin.
 * Returns the new ones (the service worker also shows them as desktop notifications).
 */
export async function collectNotifications(workspaceId: string): Promise<AppNotification[]> {
  const me = await currentLogin()
  if (!me) return []
  const sinceKey = `notified:${workspaceId}`
  const seenKey = `assignedSeen:${workspaceId}`
  const now = nowIso()
  const since = await getKV<string | null>(sinceKey, null)
  const seen = new Set(await getKV<string[]>(seenKey, []))
  const out: AppNotification[] = []
  const add = (n: Omit<AppNotification, 'id' | 'workspaceId' | 'at' | 'readAt'>) =>
    out.push({ id: newId(), workspaceId, at: now, readAt: null, ...n })

  // Assignments: anything that now lists me, that I haven't been told about, and that someone else assigned.
  const nowAssigned = new Set<string>()
  for (const [table, targetType] of [['tasks', 'task'], ['bugs', 'bug']] as const) {
    const rows: any[] = await db.table(table).where('workspaceId').equals(workspaceId)
      .filter((r: any) => !r.deletedAt && (r.assignees ?? []).includes(me)).toArray()
    for (const r of rows) {
      const key = `${targetType}:${r.id}`
      nowAssigned.add(key)
      // First run (no `since`): remember current assignments silently.
      if (since && !seen.has(key) && r.updatedBy && r.updatedBy !== me) {
        add({ kind: 'assigned', title: 'Assigned to you', body: r.title, actor: r.updatedBy, targetType, targetId: r.id })
      }
    }
  }

  if (since) {
    const mentions = await db.comments.where('workspaceId').equals(workspaceId)
      .filter(c => c.createdAt > since && c.createdBy !== me && !c.deletedAt && c.mentions.includes(me)).toArray()
    for (const c of mentions) {
      add({
        kind: 'mentioned', title: `@${c.createdBy ?? 'someone'} mentioned you`, body: c.body.slice(0, 200), actor: c.createdBy,
        targetType: c.targetType as 'task' | 'bug', targetId: c.targetId,
      })
    }
    const myRole = (await db.members.get([workspaceId, me]))?.role
    if (myRole === 'admin') {
      const waiting = await db.rejected.where('workspaceId').equals(workspaceId).filter(r => r.kind === 'permission' && r.at > since).toArray()
      if (waiting.length) {
        add({
          kind: 'review', title: 'Repo changes need your review',
          body: `${waiting.length} change${waiting.length === 1 ? '' : 's'} from people without permission ${waiting.length === 1 ? 'was' : 'were'} held back.`,
          actor: waiting[0].author ?? null, targetType: 'sync', targetId: null,
        })
      }
    }
  }

  if (out.length) await db.notifications.bulkPut(out)
  await setKV(seenKey, [...nowAssigned])
  await setKV(sinceKey, now)
  if (out.length) emitChange(workspaceId, ['notifications'])
  return out
}

/** A notification the app raises itself (focus session over, …). */
export async function addNotification(workspaceId: string, n: Omit<AppNotification, 'id' | 'workspaceId' | 'at' | 'readAt'>) {
  const row: AppNotification = { id: newId(), workspaceId, at: nowIso(), readAt: null, ...n }
  await db.notifications.put(row)
  emitChange(workspaceId, ['notifications'])
  return row
}

export async function markRead(workspaceId: string, ids?: string[]) {
  const now = nowIso()
  const rows = ids
    ? await db.notifications.bulkGet(ids)
    : await db.notifications.where('workspaceId').equals(workspaceId).filter(n => !n.readAt).toArray()
  await db.notifications.bulkPut(rows.filter(Boolean).map(n => ({ ...n!, readAt: n!.readAt ?? now })))
}

/** Where a notification leads, as a hash route. */
export const notificationHref = (n: Pick<AppNotification, 'targetType' | 'targetId'>) =>
  n.targetType === 'task' ? `#/today?task=${n.targetId}`
    : n.targetType === 'bug' ? `#/bugs?bug=${n.targetId}`
      : n.targetType === 'sync' ? '#/sync'
        : n.targetType === 'time' ? '#/time'
          : '#/notifications'
