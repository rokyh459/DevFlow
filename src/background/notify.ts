import { collectNotifications, notificationHref } from '../core/notifications'
import type { AppNotification } from '../database/db'

/** After a sync: record notifications for things that arrived from others, and show them on the desktop. */
export async function checkNotifications(workspaceId: string) {
  const fresh = await collectNotifications(workspaceId)
  for (const n of fresh.slice(0, 5)) showDesktop(n)
}

export function showDesktop(n: AppNotification) {
  chrome.notifications?.create(`devflow|${notificationHref(n)}|${n.id}`, {
    type: 'basic', iconUrl: 'images/logo-128.png', title: n.title, message: n.body, priority: 0,
  })
}

/** Clicking a desktop notification opens DevFlow on the thing it's about. */
export function handleNotificationClicks() {
  chrome.notifications?.onClicked.addListener(id => {
    if (!id.startsWith('devflow|')) return
    const route = id.split('|')[1]
    chrome.tabs.create({ url: chrome.runtime.getURL(`index.html${route}`) })
    chrome.notifications.clear(id)
  })
}
