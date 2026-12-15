import { db } from '../database/db'
import { openPage } from './pages'

/** Tells the person that an agent is waiting. Allowing only happens in DevFlow, where the whole change is shown. */

const ID = 'devflow-approval:'
const told = new Set<string>()

export async function announceApprovals() {
  const waiting = (await db.approvals.where('status').equals('waiting').toArray()).filter(a => Date.parse(a.expiresAt) > Date.now())
  await chrome.action.setBadgeBackgroundColor({ color: '#6d5ce7' })
  await chrome.action.setBadgeText({ text: waiting.length ? String(waiting.length) : '' })
  for (const a of waiting) {
    if (told.has(a.id)) continue
    told.add(a.id)
    chrome.notifications.create(ID + a.id, {
      type: 'basic', iconUrl: chrome.runtime.getURL('images/logo-128.png'), requireInteraction: true,
      title: `${a.agent} wants to change ${a.repo}`,
      message: a.items.length === 1 ? a.items[0].title : `${a.items.length} changes: ${a.items.map(i => i.title).join(' · ')}`,
      contextMessage: 'Click to review',
    })
  }
  const open = await chrome.notifications.getAll() as Record<string, boolean>
  for (const id of Object.keys(open)) if (id.startsWith(ID) && !waiting.some(a => ID + a.id === id)) chrome.notifications.clear(id)
}

export function handleApprovalClicks() {
  chrome.notifications.onClicked.addListener(id => {
    if (!id.startsWith(ID)) return
    chrome.notifications.clear(id)
    openPage(`approvals?id=${id.slice(ID.length)}`)
  })
}
