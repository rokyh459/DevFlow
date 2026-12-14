import { bootstrap } from '../core/bootstrap'
import { execute } from '../core/actions/registry'
import { onChange } from '../core/events'
import { isSyncing, runSync, syncDue } from '../core/sync/runner'
import { db } from '../database/db'
import { getActiveWorkspaceId } from '../core/session'
import { checkNotifications, handleNotificationClicks } from './notify'
import { FOCUS_ALARM, clearDoneBadge, continueFocus, finishDueFocus, handleFocusNotifications, scheduleFocusAlarm, testReminder } from './focus'
import { connectBridge } from './mcpBridge'

const SYNC_ALARM = 'devflow-sync'
const DEBOUNCE_MS = 10_000
const debounce = new Map<string, ReturnType<typeof setTimeout>>()

const ready = bootstrap()
handleNotificationClicks()
handleFocusNotifications()
// Agents over MCP: connect to the helper as soon as the worker starts, and keep trying (see the alarm).
ready.then(connectBridge)

function scheduleSync(workspaceId: string) {
  clearTimeout(debounce.get(workspaceId))
  debounce.set(workspaceId, setTimeout(async () => {
    debounce.delete(workspaceId)
    if (!(await db.syncConfig.get(workspaceId))?.enabled) return
    runSync(workspaceId).then(() => checkNotifications(workspaceId)).catch(e => console.warn('[DevFlow] sync failed', e))
  }, DEBOUNCE_MS))
}

// Edits made in the worker itself (quick capture) schedule a sync too.
onChange((workspaceId, tables) => {
  if (workspaceId && tables.some(t => !['syncConfig', 'syncBase', 'agentRuns', 'conflicts', 'rejected', 'kv', 'notifications'].includes(t))) scheduleSync(workspaceId)
  if (tables.includes('timeEntries')) scheduleFocusAlarm()
})

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {})
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'capture-selection', title: 'Add “%s” to DevFlow Inbox', contexts: ['selection'] })
    chrome.contextMenus.create({ id: 'capture-page', title: 'Add this page to DevFlow Inbox', contexts: ['page'] })
    chrome.contextMenus.create({ id: 'capture-link', title: 'Add link to DevFlow Inbox', contexts: ['link'] })
  })
  chrome.alarms.create(SYNC_ALARM, { periodInMinutes: 1 })
})

chrome.runtime.onStartup.addListener(async () => {
  await ready
  chrome.alarms.create(SYNC_ALARM, { periodInMinutes: 1 })
  syncDue(true)
})

chrome.alarms.onAlarm.addListener(async alarm => {
  await ready
  if (alarm.name === FOCUS_ALARM) return finishDueFocus()
  if (alarm.name !== SYNC_ALARM) return
  connectBridge()
  await finishDueFocus() // backstop in case the focus alarm was lost with the worker
  await syncDue()
  for (const c of await db.syncConfig.toArray()) await checkNotifications(c.workspaceId)
})

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  await ready
  const title = info.menuItemId === 'capture-selection' ? info.selectionText
    : info.menuItemId === 'capture-link' ? info.linkUrl
    : tab?.title || info.pageUrl
  if (!title) return
  await execute('task.capture', {
    title: title.trim().replace(/\s+/g, ' '),
    sourceUrl: info.menuItemId === 'capture-link' ? info.linkUrl : info.pageUrl ?? null,
  })
  chrome.action.setBadgeText({ text: '+1' })
  setTimeout(() => chrome.action.setBadgeText({ text: '' }), 2000)
})

chrome.commands.onCommand.addListener(command => {
  if (command === 'quick-capture') chrome.action.openPopup().catch(() => {})
})

chrome.runtime.onMessage.addListener((message, _sender, reply) => {
  if (message?.type === 'devflow:changed') {
    scheduleSync(message.workspaceId)
    ready.then(scheduleFocusAlarm)
    return false
  }
  if (message?.type === 'devflow:sync-now') {
    ready
      .then(async () => runSync(message.workspaceId ?? (await getActiveWorkspaceId())))
      .then(result => { reply({ ok: true, result }); return checkNotifications(message.workspaceId) })
      .catch(error => reply({ ok: false, error: (error as Error).message }))
    return true // async reply
  }
  if (message?.type === 'devflow:mcp-connect') {
    ready.then(connectBridge).then(() => reply({ ok: true }))
    return true
  }
  // Focus: the popup checks for a due session whenever it opens (a backstop to the alarm), can test the
  // reminder, and continues from the "focus done" banner.
  if (message?.type === 'devflow:focus-check') {
    ready.then(finishDueFocus).then(() => reply({ ok: true }), e => reply({ ok: false, error: (e as Error).message }))
    return true
  }
  if (message?.type === 'devflow:focus-seen') {
    ready.then(clearDoneBadge).then(() => reply({ ok: true }))
    return true
  }
  if (message?.type === 'devflow:focus-test') {
    ready.then(() => testReminder(message.workspaceId)).then(r => reply({ ok: true, ...r }), e => reply({ ok: false, error: (e as Error).message }))
    return true
  }
  if (message?.type === 'devflow:focus-continue') {
    ready.then(() => continueFocus(message.workspaceId, message.choice, message.taskId ?? null, message.nextId ?? null, message.minutes))
      .then(() => reply({ ok: true }), e => reply({ ok: false, error: (e as Error).message }))
    return true
  }
  if (message?.type === 'devflow:sync-state') {
    reply({ syncing: isSyncing(message.workspaceId) })
    return false
  }
  return false
})
