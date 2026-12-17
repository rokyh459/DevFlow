import { bootstrap } from '../core/bootstrap'
import { execute } from '../core/actions/registry'
import { decideApproval, tidyApprovals } from '../core/actions/repoActions'
import '../core/actions/account' // and changes to the person's own GitHub account
import '../core/google/actions' // Google changes go through the same gate as repo changes
import { BACKED_UP, onChange } from '../core/events'
import { refreshDue } from '../core/github/automation'
import { deadlinesOn, syncDeadlines } from '../core/google/deadlines'
import { followProjectNames } from '../core/google/links'
import { getGoogle } from '../core/google/auth'
import { parseGitHubUrl } from '../core/github/repo'
import { AUTH_KEY, getAuth } from '../core/session'
import { isBackingUp, runBackup } from '../core/sync/backup'
import { db } from '../database/db'
import { announceApprovals, handleApprovalClicks } from './approvals'
import { connectBridge, reconnectBridge } from './mcpBridge'
import { openPage } from './pages'

const TICK = 'devflow-tick'
const BACKUP_DELAY_MS = 10_000
const PULL_EVERY_MIN = 15

const ready = bootstrap()
handleApprovalClicks()
ready.then(() => tidyApprovals(true)).then(announceApprovals)
ready.then(connectBridge)

/* ── Backup: about 10 seconds after a change; every 15 minutes to pick up changes from elsewhere. ── */

let timer: ReturnType<typeof setTimeout> | null = null
let again = false
async function backUp() {
  if (!(await getAuth()) || !(await db.backup.get('backup'))) return
  // A change that comes in while a backup runs may have missed it.
  if (isBackingUp()) { again = true; return }
  await runBackup().catch(e => console.warn('[DevFlow] backup:', (e as Error).message))
  if (again) { again = false; scheduleBackup() }
}
/* ── The DevFlow calendar: shortly after a dated record changes, and every 5 minutes for moves made in Google. ── */
/** The backup first: computers share this calendar, so each needs the others' changes before it touches it. */
async function deadlinesInStep() {
  if ((await deadlinesOn()) && (await getAuth()) && (await db.backup.get('backup'))) {
    if (isBackingUp()) await runBackup().catch(() => {}) // may have started before the change that brought us here
    await runBackup().catch(() => {})
  }
  await syncDeadlines()
}
let deadlineTimer: ReturnType<typeof setTimeout> | null = null
let deadlinesAt = 0
function syncDeadlinesSoon(delay = 4_000) {
  if (deadlineTimer) clearTimeout(deadlineTimer)
  deadlineTimer = setTimeout(() => { deadlineTimer = null; deadlinesAt = Date.now(); deadlinesInStep().catch(e => console.warn('[DevFlow] deadlines:', (e as Error).message)) }, delay)
}

let namesTimer: ReturnType<typeof setTimeout> | null = null
function followNamesSoon() {
  if (namesTimer) clearTimeout(namesTimer)
  namesTimer = setTimeout(async () => { namesTimer = null; if ((await getGoogle())?.services.includes('gmail')) await followProjectNames().catch(() => {}) }, 5_000)
}

function scheduleBackup() {
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => { timer = null; chrome.storage.session.remove('backupDue'); backUp() }, BACKUP_DELAY_MS)
  // The worker may be stopped before the timer fires; the next tick picks it up.
  chrome.storage.session.set({ backupDue: true })
}
onChange(tables => {
  if (tables.some(t => BACKED_UP.includes(t))) scheduleBackup()
  if (tables.includes('tasks') || tables.includes('milestones') || tables.includes('projects')) syncDeadlinesSoon()
  if (tables.includes('approvals')) announceApprovals()
})

async function tick() {
  await ready
  connectBridge()
  await tidyApprovals()
  await announceApprovals()
  if (!(await getAuth())) return
  const config = await db.backup.get('backup')
  const { backupDue } = await chrome.storage.session.get('backupDue')
  const stale = !config?.lastSyncAt || Date.now() - Date.parse(config.lastSyncAt) > PULL_EVERY_MIN * 60_000
  if (!timer && (backupDue || stale)) { await chrome.storage.session.remove('backupDue'); await backUp() }
  await refreshDue(5)
  if (Date.now() - deadlinesAt > 5 * 60_000) syncDeadlinesSoon(0)
}
chrome.alarms.onAlarm.addListener(a => { if (a.name === TICK) tick() })
chrome.alarms.create(TICK, { periodInMinutes: 1 })
chrome.runtime.onStartup.addListener(tick)

chrome.storage.onChanged.addListener((changes, area) => {
  // Signed in or out: agents connected to the helper should see it.
  if (area === 'local' && changes[AUTH_KEY]) ready.then(reconnectBridge)
})

/* ── Add to DevFlow: the right-click menu ── */

chrome.runtime.onInstalled.addListener(({ reason }) => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {})
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'selection', title: 'Add “%s” to DevFlow', contexts: ['selection'] })
    chrome.contextMenus.create({ id: 'link', title: 'Add link to DevFlow', contexts: ['link'] })
    chrome.contextMenus.create({ id: 'page', title: 'Add this page to DevFlow', contexts: ['page'] })
  })
  if (reason === 'install') openPage('home')
})

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  await ready
  if (!(await getAuth())) return openPage('home')
  const url = info.menuItemId === 'link' ? info.linkUrl : info.pageUrl
  // Issues, PRs and repos have more to them than a title: ask where they go.
  if (url && info.menuItemId !== 'selection' && parseGitHubUrl(url)) return openPage(`add?url=${encodeURIComponent(url)}`)
  const title = info.menuItemId === 'selection' ? info.selectionText : info.menuItemId === 'link' ? info.linkUrl : tab?.title || info.pageUrl
  if (!title) return
  await execute('task.capture', { title: title.trim().replace(/\s+/g, ' '), sourceUrl: url ?? null })
  chrome.action.setBadgeText({ text: '✓' })
  setTimeout(announceApprovals, 2000)
})

chrome.commands.onCommand.addListener(command => {
  if (command === 'quick-capture') chrome.action.openPopup().catch(() => {})
})

/* ── Messages from DevFlow's own pages ── */

const handlers: Record<string, (m: any) => Promise<unknown>> = {
  'devflow:backup-now': async () => ({ result: await runBackup() }),
  'devflow:backup-state': async () => ({ running: isBackingUp() }),
  'devflow:mcp-connect': async () => { await connectBridge() },
  'devflow:decide': async m => ({ approval: await decideApproval(m.id, m.decision) }),
  'devflow:deadlines-now': async () => { deadlinesAt = Date.now(); await deadlinesInStep() },
}
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return false
  if (message?.type === 'devflow:changed') { if (message.tables?.includes('projects')) followNamesSoon(); scheduleBackup(); if (!message.tables || message.tables.some((t: string) => ['tasks', 'milestones', 'projects'].includes(t))) syncDeadlinesSoon(); return false }
  if (message?.type === 'devflow:deadlines') { syncDeadlinesSoon(0); return false }
  const handler = handlers[message?.type]
  if (!handler) return false
  ready.then(() => handler(message)).then(r => reply({ ok: true, ...(r as object) }), e => reply({ ok: false, error: (e as Error).message }))
  return true
})
