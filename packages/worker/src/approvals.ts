import { db, type Approval } from '@devflow/core/database/db'
import { keyIn, notify, markRead, updateBadge } from '@devflow/core/notify/notify'
import { shared } from '@devflow/core/database/shared'
import { currentWorkspace } from '@devflow/core/workspace/scope'

/** Popups cut what is longer than a few short lines. */
const FITS = 140
/** All of what is asked for, when that is one change short enough to read in a popup; null when it isn't, or is of a kind that is always looked at. */
export function wholeChange(a: Pick<Approval, 'items' | 'always'>): string | null {
  if (a.always || a.items.length !== 1) return null
  const { title, details } = a.items[0]
  const text = [title, ...details.map(d => `${d.label}: ${d.text}`)].join('\n')
  return text.length <= FITS && text.split('\n').length <= 4 ? text : null
}

/**
 * Tells the person that an agent is waiting. It can be allowed right there only when the popup shows the whole change,
 * word for word; anything longer is allowed in DevFlow, where all of it is shown. Saying no is always one click.
 * The popup stays until the request is decided or runs out, then goes away by itself.
 */
export async function announceApprovals() {
  const waiting = (await db.approvals.where('status').equals('waiting').toArray()).filter(a => Date.parse(a.expiresAt) > Date.now())
  for (const a of waiting) {
    await notify({
      kind: 'app.approval', dedupeKey: `approval:${a.id}`, projectId: a.projectId, route: `approvals?id=${a.id}`, sticky: true,
      title: `${a.agent} wants to change ${a.repo}`,
      buttons: [wholeChange(a) ? 'Allow once' : 'Review', 'Deny'],
      body: wholeChange(a) ?? (a.items.length === 1 ? a.items[0].title : `${a.items.length} changes: ${a.items.map(i => i.title).join(' · ')}`),
    }).catch(e => console.warn('[DevFlow] notify:', (e as Error).message))
  }
  // Decided or run out: its notification is done with.
  const ws = currentWorkspace()
  const ids = new Set(waiting.map(a => keyIn(ws, `approval:${a.id}`)))
  const done = (await shared.notifications.where('kind').equals('app.approval').filter(n => !n.read && n.workspaceIds.includes(ws) && !ids.has(n.dedupeKey)).toArray()).map(n => n.id)
  if (done.length) await markRead(done)
  else await updateBadge()
}
