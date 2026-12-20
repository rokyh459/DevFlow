import { db } from '../database/db'
import { keyIn, notify, markRead, updateBadge } from '../core/notify/notify'
import { shared } from '../database/shared'
import { currentWorkspace } from '../core/workspace/scope'

/**
 * Tells the person that an agent is waiting. Allowing only happens in DevFlow, where the whole change is shown.
 * The popup stays until the request is decided or runs out, then goes away by itself.
 */
export async function announceApprovals() {
  const waiting = (await db.approvals.where('status').equals('waiting').toArray()).filter(a => Date.parse(a.expiresAt) > Date.now())
  for (const a of waiting) {
    await notify({
      kind: 'app.approval', dedupeKey: `approval:${a.id}`, projectId: a.projectId, route: `approvals?id=${a.id}`, sticky: true,
      title: `${a.agent} wants to change ${a.repo}`,
      body: a.items.length === 1 ? a.items[0].title : `${a.items.length} changes: ${a.items.map(i => i.title).join(' · ')}`,
    }).catch(e => console.warn('[DevFlow] notify:', (e as Error).message))
  }
  // Decided or run out: its notification is done with.
  const ws = currentWorkspace()
  const ids = new Set(waiting.map(a => keyIn(ws, `approval:${a.id}`)))
  const done = (await shared.notifications.where('kind').equals('app.approval').filter(n => !n.read && n.workspaceIds.includes(ws) && !ids.has(n.dedupeKey)).toArray()).map(n => n.id)
  if (done.length) await markRead(done)
  else await updateBadge()
}
