import type { NotificationRow } from '@devflow/core/database/db'
import { markRead } from '@devflow/core/notify/notify'
import { currentWorkspace } from '@devflow/core/workspace/scope'
import { openWorkspace } from '../workspace/workspace'

/** Opens what a notification is about: a page of DevFlow, or the page on GitHub or Google. */
export function openNotification(n: NotificationRow) {
  if (!n.read) markRead([n.id])
  // About another workspace: DevFlow switches to it, and opens the page there.
  if (n.route && !n.workspaceIds.includes(currentWorkspace())) void openWorkspace(n.workspaceIds[0], n.route)
  else if (n.route) location.hash = `#/${n.route}`
  else if (n.url) window.open(n.url, '_blank', 'noopener')
}
