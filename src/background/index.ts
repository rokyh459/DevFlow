import { bootstrap } from '../core/bootstrap'
import { execute } from '../core/actions/registry'
import { decideApproval, tidyApprovals } from '../core/actions/repoActions'
import '../core/actions/account' // and changes to the person's own GitHub account
import '../core/actions/skillsRepo' // and to the connected skills repos
import '../core/google/actions' // Google changes go through the same gate as repo changes
import { BACKED_UP, onChange } from '../core/events'
import { refreshDue } from '../core/github/automation'
import { syncDeadlines } from '../core/google/deadlines'
import { syncRoutines } from '../core/google/routines'
import { fillHabits } from '../core/actions/autoHabits'
import { followProjectNames } from '../core/google/links'
import { getGoogle } from '../core/google/auth'
import { parseGitHubUrl } from '../core/github/repo'
import { AUTH_KEY, getAuth, getLocal, setLocal } from '../core/session'
import { ACTIVE_KEY, activeWorkspaceId, LIST_KEY, listWorkspaces } from '../core/workspace/registry'
import { currentWorkspace, forgetDatabase, homeWorkspace, keyWorkspace, setHomeWorkspace, withWorkspace } from '../core/workspace/scope'
import { REOPEN_KEY } from '../core/reopen'
import { isBackingUp, runBackup } from '../core/sync/backup'
import { getSyncMinutes, nextSyncAt, noteChange, SYNC_KEY, syncState } from '../core/sync/schedule'
import { db } from '../database/db'
import { clearOldTrash } from '../core/storage/trash'
import { captureParts } from '../core/model/capture'
import { armTimer, finishTimer, isTimerAlarm } from '../core/notify/sources/routine'
import { announceApprovals } from './approvals'
import { checkNotifications, checkRunsSoon, handleNotificationClicks } from './notifications'
import { DbFailure, connectBridge, dbRequest, reconnectBridge } from './mcpBridge'
import { connectLink, whenTaken } from './link'
import { openPage } from './pages'
import { askPeer } from '../core/link/ask'

const TICK = 'devflow-tick'

// The desktop app's sign-ins first, if it is installed: it may have renewed a token this side still has the old one of.
const ready = bootstrap().then(connectLink)
handleNotificationClicks(ready)
ready.then(() => inEach(async () => { await tidyApprovals(true); await announceApprovals() }))
ready.then(() => connectBridge())
// DevFlow restarted itself after an update, and Chrome closed its page: open it where it was.
void getLocal<string | null>(REOPEN_KEY, null).then(async page => { if (page !== null) { await setLocal(REOPEN_KEY, null); await openPage(page) } })

/*
 * Every workspace works here, the ones not open too: each backs up on its own timer, keeps its calendar in step and
 * checks its repos. `withWorkspace` runs a piece of work in one workspace; `inEach` in each of them in turn.
 */
const inHome = <T>(fn: () => Promise<T>) => withWorkspace(homeWorkspace(), fn)
async function inEach(fn: () => Promise<unknown>) {
  for (const w of await listWorkspaces()) await withWorkspace(w.id, fn).catch(e => console.warn(`[DevFlow] ${w.name}:`, (e as Error).message))
}
/** A timer that, when it goes off, works in the workspace it was set in. */
const timers = new Map<string, ReturnType<typeof setTimeout>>()
function later(name: string, delay: number | null, fn: () => Promise<unknown>) {
  const ws = currentWorkspace()
  const key = `${name}:${ws}`
  const old = timers.get(key)
  if (old) clearTimeout(old)
  timers.delete(key)
  if (delay === null) return
  timers.set(key, setTimeout(async () => {
    timers.delete(key)
    if (!(await listWorkspaces()).some(w => w.id === ws)) return // deleted meanwhile
    void withWorkspace(ws, fn).catch(e => console.warn(`[DevFlow] ${name}:`, (e as Error).message)) }, delay))
}

/* ── Backup: when schedule.ts says. The tick below starts what a stopped worker's timer didn't. ── */

const canBackUp = async () => !!(await getAuth()) && !!(await db.backup.get('backup'))
/** While the desktop app runs it backs up for both, what is made here too: null when it doesn't. */
const appsBackup = () => askPeer('backupState', {}, currentWorkspace())
const backupState = async () => ({ running: isBackingUp(), waiting: !!(await syncState()).waiting, nextAt: (await canBackUp()) ? await nextBackup() : null })
async function backUp() {
  if (isBackingUp() || !(await canBackUp()) || await appsBackup()) return
  await runBackup().catch(e => console.warn('[DevFlow] backup:', (e as Error).message))
  await planBackup()
}
/** For when DevFlow or Chrome closes: what waits goes now, whatever the period says. */
const backUpWaiting = async () => { await ready; await inEach(async () => { if ((await syncState()).waiting) await backUp() }) }
async function nextBackup() {
  const [state, minutes, config] = await Promise.all([syncState(), getSyncMinutes(), db.backup.get('backup')])
  const time = (iso?: string | null) => (iso ? Date.parse(iso) : null)
  return nextSyncAt({ ...state, minutes, pushedAt: time(config?.lastPushedAt), syncedAt: time(config?.lastSyncAt) })
}
/** A timer for a backup due within the minute; a later one is the tick's. */
async function planBackup() {
  const wait = (await nextBackup()) - Date.now()
  later('backup', wait < 60_000 ? Math.max(0, wait) : null, backUpIfDue)
}
/** Looked at again: the period or the last change may be another by now. */
async function backUpIfDue() {
  if (isBackingUp() || !(await canBackUp())) return
  if ((await nextBackup()) <= Date.now()) await backUp()
  else await planBackup()
}
const changed = () => noteChange().then(planBackup)
/* ── The DevFlow calendar: shortly after a dated record changes, and every 5 minutes for moves made in Google. ── */
/** The backup first when dates have to change: computers share this calendar, so each needs the others' changes before it touches it. */
async function deadlinesInStep() {
  if (await appsBackup()) return void await askPeer('deadlines', {}, currentWorkspace())
  const before = async () => {
    if (!(await canBackUp())) return
    if (isBackingUp()) await runBackup().catch(() => {}) // may have started before the change that brought us here
    await runBackup().catch(() => {})
  }
  // Each on its own: one that fails doesn't keep the other from going.
  await syncRoutines(before).catch(e => console.warn('[DevFlow] routines in the calendar:', (e as Error).message))
  await syncDeadlines(before)
}
const DATED = ['tasks', 'milestones', 'projects', 'routines', 'habits']
const deadlinesAt = new Map<string, number>()
function syncDeadlinesSoon(delay = 4_000) {
  later('deadlines', delay, async () => { deadlinesAt.set(currentWorkspace(), Date.now()); await deadlinesInStep() })
}

/* ── Habits that check themselves: right after what they follow changes, and each minute for GitHub and a new day. ── */
const CHECKS = ['tasks', 'days', 'habits', 'routines']
const fillSoon = () => later('habits', 300, () => fillHabits())

function followNamesSoon() {
  later('names', 5_000, async () => { if ((await getGoogle())?.services.includes('gmail')) await followProjectNames().catch(() => {}) })
}

/*
 * Changes made here, by agents, automation or a backup's pull, in whichever workspace is being worked in. What they
 * start goes through a timer: work started here and not awaited would go on after that workspace is put away.
 */
onChange(tables => {
  if (tables.some(t => BACKED_UP.includes(t))) { void noteChange(); later('plan', 0, planBackup) }
  if (tables.some(t => DATED.includes(t))) syncDeadlinesSoon()
  if (tables.some(t => CHECKS.includes(t))) fillSoon()
  if (tables.includes('approvals')) later('approvals', 0, announceApprovals)
  if (tables.includes('activity')) checkRunsSoon(currentWorkspace())
})

/*
 * What the extension and the desktop app send each other. Only the app backs it up, when its next backup is due: what
 * came from it to the extension is its to send.
 */
const isApp = typeof window !== 'undefined'
whenTaken((ws, tables) => {
  if (!isApp || !tables.some(t => BACKED_UP.includes(t) || t === 'kv' || t === 'backup')) return
  void ready.then(() => withWorkspace(ws, async () => {
    await changed()
    if (tables.some(t => DATED.includes(t))) syncDeadlinesSoon()
    if (tables.some(t => CHECKS.includes(t))) fillSoon()
  }))
})
/** The app's answers to the extension. */
const forWorkspace = <T>(fn: () => Promise<T>) => async (_: unknown, ws: string) => {
  await ready
  if (!(await listWorkspaces()).some(w => w.id === ws)) return null
  return withWorkspace(ws, async () => ((await canBackUp()) ? fn() : null))
}
export const appAnswers = {
  backup: forWorkspace(runBackup),
  backupState: forWorkspace(backupState),
  deadlines: forWorkspace(async () => { deadlinesAt.set(currentWorkspace(), Date.now()); await deadlinesInStep(); return true as const }),
}

/** When each workspace's Trash was last looked through for what is older than its person wants. */
const trashAt = new Map<string, number>()
async function tick() {
  await ready
  connectBridge()
  void connectLink()
  await inEach(async () => {
    await tidyApprovals()
    await announceApprovals()
  })
  await inEach(finishTimer)
  // Before the reminders, so none comes for what is done.
  await inEach(() => fillHabits({ read: true }))
  await checkNotifications()
  await inEach(async () => {
    if (!(await getAuth())) return
    await backUpIfDue()
    await refreshDue(5)
    if (Date.now() - (deadlinesAt.get(currentWorkspace()) ?? 0) > 5 * 60_000) syncDeadlinesSoon(0)
    if (Date.now() - (trashAt.get(currentWorkspace()) ?? 0) > 6 * 3_600_000) { trashAt.set(currentWorkspace(), Date.now()); await clearOldTrash() }
  })
}
chrome.alarms.onAlarm.addListener(a => { if (a.name === TICK) tick(); else if (isTimerAlarm(a.name)) void ready.then(() => inEach(finishTimer)) })
chrome.alarms.create(TICK, { periodInMinutes: 1 })
// Chrome opened: send what its closing cut off, and take in what other computers did.
chrome.runtime.onStartup.addListener(async () => { await ready; await inEach(backUp); await tick() })
// Chrome closing. It may not leave the time; what isn't sent goes when it opens again.
chrome.windows.onRemoved.addListener(async () => { if (!(await chrome.windows.getAll()).length) await backUpWaiting() })
/** A DevFlow page went away. After a moment, so a page only reloading is back and a doc saved on the way out counts. */
function pageLeft() {
  setTimeout(async () => {
    const pages = await chrome.runtime.getContexts({ contextTypes: ['TAB', 'SIDE_PANEL'] as chrome.runtime.ContextType[] })
    if (!pages.some(p => p.documentUrl?.startsWith(chrome.runtime.getURL('index.html')))) await backUpWaiting()
  }, 2000)
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return
  // Signed in or out: agents connected to the helper should see it.
  if (Object.keys(changes).some(k => keyWorkspace(k, AUTH_KEY))) ready.then(reconnectBridge)
  for (const k of Object.keys(changes)) {
    const ws = keyWorkspace(k, SYNC_KEY)
    if (ws) ready.then(() => withWorkspace(ws, planBackup))
  }
  // A workspace was deleted: its database stays closed.
  if (LIST_KEY in changes) {
    const now = new Set(((changes[LIST_KEY].newValue ?? []) as { id: string }[]).map(w => w.id))
    for (const w of (changes[LIST_KEY].oldValue ?? []) as { id: string }[]) if (!now.has(w.id)) forgetDatabase(w.id)
  }
  // Another workspace is open now: agents work in it.
  if (ACTIVE_KEY in changes) ready.then(async () => { await setHomeWorkspace(await activeWorkspaceId()); await reconnectBridge() })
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

chrome.contextMenus.onClicked.addListener(async (info, tab) => { await ready; await inHome(() => addFromMenu(info, tab)) })
async function addFromMenu(info: chrome.contextMenus.OnClickData, tab?: chrome.tabs.Tab) {
  if (!(await getAuth())) return openPage('home')
  const url = info.menuItemId === 'link' ? info.linkUrl : info.pageUrl
  // Issues, PRs and repos have more to them than a title: ask where they go.
  if (url && info.menuItemId !== 'selection' && parseGitHubUrl(url)) return openPage(`add?url=${encodeURIComponent(url)}`)
  // A selection longer than a title keeps all of its text as the description.
  const { title, description } = info.menuItemId === 'selection' ? captureParts(info.selectionText ?? '')
    : { title: ((info.menuItemId === 'link' ? info.linkUrl : tab?.title || info.pageUrl) ?? '').trim().replace(/\s+/g, ' '), description: undefined }
  if (!title) return
  await execute('task.capture', { title, ...(description ? { description } : {}), sourceUrl: url ?? null })
  chrome.action.setBadgeText({ text: '✓' })
  setTimeout(() => void inHome(announceApprovals), 2000)
}

chrome.commands.onCommand.addListener(command => {
  if (command === 'quick-capture') chrome.action.openPopup().catch(() => {})
})

/* ── Messages from DevFlow's own pages ── */

const handlers: Record<string, (m: any) => Promise<unknown>> = {
  'devflow:backup-now': async () => ({ result: await askPeer('backup', {}, currentWorkspace()) ?? await runBackup() }),
  'devflow:backup-state': async () => (await appsBackup()) ?? backupState(),
  'devflow:link-ask': async m => ({ answer: await askPeer(m.method, m.params, currentWorkspace()) }),
  'devflow:mcp-connect': async () => { await connectBridge() },
  // The Databases page. A failure comes back as an answer, so its code survives the trip.
  'devflow:db': async m => {
    if (m.request?.op === 'ping' && m.fresh) await reconnectBridge()
    try { return { result: await dbRequest(m.request) } } catch (e) { return { failure: { message: (e as Error).message, code: e instanceof DbFailure ? e.code : 'failed' } } }
  },
  'devflow:decide': async m => ({ approval: await decideApproval(m.id, m.decision) }),
  // The popup's changes: it may close before a write is done, so the worker makes it (src/app/hooks.ts run).
  'devflow:act': async m => {
    const res = await execute(m.name, m.input, { via: 'ui', actor: m.actor ?? null })
    if (String(m.name).startsWith('timer.')) await armTimer()
    return { res }
  },
  'devflow:deadlines-now': async () => { deadlinesAt.set(currentWorkspace(), Date.now()); await deadlinesInStep() },
}
/** Pages say which workspace they work in; one from before workspaces works in the active one. */
const pageWorkspace = (message: { workspace?: unknown }) => (typeof message?.workspace === 'string' ? message.workspace : homeWorkspace())
// What is stored here is for DevFlow's own pages, never for a script in a web page.
for (const area of [chrome.storage?.local, chrome.storage?.session]) void area?.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' })?.catch(() => {})
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return false
  const ws = pageWorkspace(message)
  const inPage = (fn: () => Promise<unknown>) => ready.then(() => withWorkspace(ws, fn))
  if (message?.type === 'devflow:changed') {
    void inPage(async () => {
      if (message.tables?.includes('projects')) followNamesSoon()
      if (message.tables?.includes('activity')) checkRunsSoon(currentWorkspace())
      await changed()
      if (!message.tables || message.tables.some((t: string) => DATED.includes(t))) syncDeadlinesSoon()
      if (!message.tables || message.tables.some((t: string) => CHECKS.includes(t))) fillSoon()
    })
    return false
  }
  if (message?.type === 'devflow:leaving') { pageLeft(); return false }
  if (message?.type === 'devflow:deadlines') { void inPage(async () => syncDeadlinesSoon(0)); return false }
  const handler = handlers[message?.type]
  if (!handler) return false
  inPage(() => handler(message)).then(r => reply({ ok: true, ...(r as object) }), e => reply({ ok: false, error: (e as Error).message, code: (e as { code?: string }).code }))
  return true
})
