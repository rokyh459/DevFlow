import '@devflow/modules/system/actions' // a service worker can't load code later
import { bootstrap } from '@devflow/backend/bootstrap'
import { execute } from '@devflow/core/actions/registry'
import { decideApproval, tidyApprovals } from '@devflow/core/actions/repoActions'
import '@devflow/core/actions/account' // and changes to the person's own GitHub account
import '@devflow/core/actions/skillsRepo' // and to the connected skills repos
import '@devflow/core/google/actions' // Google changes go through the same gate as repo changes
import { BACKED_UP, onChange } from '@devflow/core/events'
import { ASKED } from '@devflow/core/shortcuts/outside'
import { refreshDue } from '@devflow/core/github/automation'
import { syncDeadlines } from '@devflow/core/google/deadlines'
import { followProjectNames } from '@devflow/core/google/links'
import { getGoogle } from '@devflow/core/google/auth'
import { getAuth, getLocal, setLocal } from '@devflow/core/session'
import { ACTIVE_KEY, activeWorkspaceId, LIST_KEY, listWorkspaces } from '@devflow/core/workspace/registry'
import { currentWorkspace, forgetDatabase, homeWorkspace, setHomeWorkspace, withWorkspace } from '@devflow/core/workspace/scope'
import { REOPEN_KEY } from '@devflow/core/reopen'
import { backend, worker } from '@devflow/backend'
import { clearOldTrash } from '@devflow/core/storage/trash'
import { announceApprovals } from './approvals'
import { checkNotifications, checkRunsSoon, handleNotificationClicks } from './notifications'
import { DbFailure, connectBridge, dbRequest, reconnectBridge } from './mcpBridge'
import { isOn, loadFlags } from '@devflow/core/modules/flags'
import { fromRecordedPage, recordedTabClosed, startRecording, stopRecording, tidyRecording, actedModules, alarmModules, calendarModules, calendarTables, followModules, isModuleAlarm, makeMenus, menuOfModule, menusInStep, tickModules } from '@devflow/modules/system/worker'
import { inEach, later } from '@devflow/core/each'
import { logVersion, watchProblems } from '@devflow/core/log/log'
import { getSharedKV, setSharedKV } from '@devflow/core/database/shared'
import { openPage } from '@devflow/core/pages'
import { askPeer, type Asks } from '@devflow/core/link/ask'

watchProblems()
const TICK = 'devflow-tick', VERSION_KEY = 'log:version'
const sendWaiting = async () => { await ready; await worker.leaving() }

// The desktop app's sign-ins first, if it is installed: it may have renewed a token this side still has the old one of.
const ready = bootstrap().then(worker.link.connect)
handleNotificationClicks(ready)
ready.then(() => inEach(async () => { await tidyApprovals(true); await announceApprovals() }))
ready.then(() => connectBridge())
ready.then(() => inHome(() => logVersion(chrome.runtime.getManifest().version, { get: () => getSharedKV<string | null>(VERSION_KEY, null), set: v => setSharedKV(VERSION_KEY, v) })))
ready.then(() => inEach(followFlags))
// DevFlow restarted itself after an update, and Chrome closed its page: open it where it was.
void getLocal<string | null>(REOPEN_KEY, null).then(async page => { if (page !== null) { await setLocal(REOPEN_KEY, null); await openPage(page) } })

/*
 * Every workspace works here, the ones not open too: each backs up on its own timer, keeps its calendar in step and
 * checks its repos. `withWorkspace` runs a piece of work in one workspace; `inEach` in each of them in turn.
 */
const inHome = <T>(fn: () => Promise<T>) => withWorkspace(homeWorkspace(), fn)

/* ── The DevFlow calendar: shortly after a dated record changes, and every 5 minutes for moves made in Google. ── */
/** The backup first when dates have to change: computers share this calendar, so each needs the others' changes before it touches it. */
async function deadlinesInStep() {
  if (await worker.elsewhere()) return void await askPeer('deadlines', {}, currentWorkspace())
  // Each on its own: one that fails doesn't keep the other from going.
  await calendarModules(worker.catchUp)
  await syncDeadlines(worker.catchUp)
}
const DATED = ['tasks', 'milestones', 'projects', ...calendarTables]
const deadlinesAt = new Map<string, number>()
function syncDeadlinesSoon(delay = 4_000) {
  later('deadlines', delay, async () => { deadlinesAt.set(currentWorkspace(), Date.now()); await deadlinesInStep() })
}

/** A module may have been turned on or off: agents get the tools there are now, and the calendar what belongs in it. */
const flagsSoon = () => later('modules', 0, followFlags)
const told = new Map<string, number>()
async function followFlags() {
  const ws = currentWorkspace(), before = told.get(ws), now = await loadFlags()
  told.set(ws, now)
  // Chrome keeps the menu while the worker sleeps, so what changed is only known here.
  if (ws === homeWorkspace() && now !== before) menusInStep()
  if (before === undefined || now === before) return
  syncDeadlinesSoon()
  if (ws === homeWorkspace()) await reconnectBridge()
}

function followNamesSoon() {
  later('names', 5_000, async () => { if ((await getGoogle())?.services.includes('gmail')) await followProjectNames().catch(() => {}) })
}

/*
 * Changes made here, by agents, automation or a backup's pull, in whichever workspace is being worked in. What they
 * start goes through a timer: work started here and not awaited would go on after that workspace is put away.
 */
onChange(tables => {
  if (tables.some(t => BACKED_UP.includes(t))) void worker.changed(true)
  if (tables.some(t => DATED.includes(t))) syncDeadlinesSoon()
  followModules(tables)
  if (tables.includes('kv')) flagsSoon()
  if (tables.includes('approvals')) later('approvals', 0, announceApprovals)
  if (tables.includes('activity')) checkRunsSoon(currentWorkspace())
})

/*
 * What the extension and the desktop app send each other. Only the app backs it up, when its next backup is due: what
 * came from it to the extension is its to send.
 */
const isApp = typeof window !== 'undefined'
worker.link.start((ws, tables) => {
  if (!isApp || !tables.some(t => BACKED_UP.includes(t) || t === 'kv' || t === 'backup')) return
  void ready.then(() => withWorkspace(ws, async () => {
    await worker.changed()
    if (tables.some(t => DATED.includes(t))) syncDeadlinesSoon()
    followModules(tables)
    if (tables.includes('kv')) flagsSoon()
  }))
})
/** The app's answers to the extension. */
const forWorkspace = <T>(fn: () => Promise<T>) => async (_: unknown, ws: string) => {
  await ready
  if (!(await listWorkspaces()).some(w => w.id === ws)) return null
  return withWorkspace(ws, async () => ((await worker.canSync()) ? fn() : null))
}
export const appAnswers = {
  backup: forWorkspace(worker.sync),
  backupState: forWorkspace(worker.state),
  deadlines: forWorkspace(async () => { deadlinesAt.set(currentWorkspace(), Date.now()); await deadlinesInStep(); return true as const }),
}

/** When each workspace's Trash was last looked through for what is older than its person wants. */
const trashAt = new Map<string, number>()
async function tick() {
  await ready
  connectBridge()
  void worker.link.connect()
  await inEach(async () => {
    await followFlags()
    await tidyApprovals()
    await announceApprovals()
  })
  // Before the reminders, so none comes for what is done.
  await inEach(() => tickModules({ read: true }))
  await checkNotifications()
  await inEach(async () => {
    if (!(await backend.account())) return
    await worker.syncIfDue()
    if (isOn('github.repos') && await getAuth()) await refreshDue(5)
    if (Date.now() - (deadlinesAt.get(currentWorkspace()) ?? 0) > 5 * 60_000) syncDeadlinesSoon(0)
    if (Date.now() - (trashAt.get(currentWorkspace()) ?? 0) > 6 * 3_600_000) { trashAt.set(currentWorkspace(), Date.now()); await clearOldTrash() }
  })
}
chrome.alarms.onAlarm.addListener(a => { if (a.name === TICK) tick(); else if (isModuleAlarm(a.name)) void ready.then(() => inEach(async () => { await loadFlags(); await alarmModules(a.name) })) })
chrome.alarms.create(TICK, { periodInMinutes: 1 })
// Chrome opened: send what its closing cut off, and take in what other computers did.
chrome.runtime.onStartup.addListener(async () => { await ready; await inEach(worker.opened); await tick() })
// Chrome closing. It may not leave the time; what isn't sent goes when it opens again.
chrome.windows.onRemoved.addListener(async () => { if (!(await chrome.windows.getAll()).length) await sendWaiting() })
/** A DevFlow page went away. After a moment, so a page only reloading is back and a doc saved on the way out counts. */
function pageLeft() {
  setTimeout(async () => {
    const pages = await chrome.runtime.getContexts({ contextTypes: ['TAB', 'SIDE_PANEL'] as chrome.runtime.ContextType[] })
    if (!pages.some(p => p.documentUrl?.startsWith(chrome.runtime.getURL('index.html')))) await sendWaiting()
  }, 2000)
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return
  // Signed in or out: agents connected to the helper should see it.
  if (Object.keys(changes).some(backend.isAccountKey)) ready.then(reconnectBridge)
  for (const k of Object.keys(changes)) void ready.then(() => worker.storageChanged(k))
  // A workspace was deleted: its database stays closed.
  if (LIST_KEY in changes) {
    const now = new Set(((changes[LIST_KEY].newValue ?? []) as { id: string }[]).map(w => w.id))
    for (const w of (changes[LIST_KEY].oldValue ?? []) as { id: string }[]) if (!now.has(w.id)) forgetDatabase(w.id)
  }
  // Another workspace is open now: agents work in it.
  if (ACTIVE_KEY in changes) ready.then(async () => { await setHomeWorkspace(await activeWorkspaceId()); await inHome(async () => { await loadFlags(); menusInStep() }); await reconnectBridge() })
})

/* ── The right-click menu: what modules put there ── */

chrome.runtime.onInstalled.addListener(({ reason }) => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {})
  chrome.contextMenus.removeAll(() => {
    void ready.then(() => inHome(async () => { await loadFlags(); makeMenus() }))
  })
  if (reason === 'install') openPage('home')
})

chrome.contextMenus.onClicked.addListener(async (info, tab) => { if (tab) menuOfModule(info.menuItemId)?.first?.(tab); await ready; await inHome(() => fromMenu(info, tab)) })
async function fromMenu(info: chrome.contextMenus.OnClickData, tab?: chrome.tabs.Tab) {
  if (!(await backend.account())) return openPage('home')
  await loadFlags()
  if ((await menuOfModule(info.menuItemId)?.chosen?.(info, tab)) !== 'added') return
  chrome.action.setBadgeText({ text: '✓' })
  setTimeout(() => void inHome(announceApprovals), 2000)
}

// The desktop app has no tabs of web pages, and nothing to record in.
chrome.tabs.onRemoved?.addListener(id => { void recordedTabClosed(id) })
void tidyRecording()

chrome.commands.onCommand.addListener(command => {
  if (command === 'quick-capture') chrome.action.openPopup().catch(() => {})
  if (command === 'new-task') { // while tasks are off, running it says so
    const ask = (on: string) => chrome.storage.session.set({ [ASKED]: { on, run: 'new.task', at: Date.now() } })
    // Asked first: Chrome only opens the popup while it still counts as pressing the keys.
    void ask('popup')
    chrome.action.openPopup().catch(async () => { await ask('tab'); await openPage('home') })
  }
})

/* ── Messages from DevFlow's own pages ── */

interface Sent {
  'devflow:backup-now': unknown; 'devflow:backup-state': unknown; 'devflow:mcp-connect': unknown
  'devflow:record-stop': unknown; 'devflow:deadlines-now': unknown
  'devflow:link-ask': { method: keyof Asks; params: Asks[keyof Asks]['params'] }
  'devflow:db': { request: Parameters<typeof dbRequest>[0]; fresh?: boolean }
  'devflow:decide': { id: string; decision: Parameters<typeof decideApproval>[1] }
  'devflow:act': { name: string; input: unknown; actor?: string | null }
  'devflow:record-start': { had?: boolean }
}
const handlers: { [K in keyof Sent]: (m: Sent[K]) => Promise<unknown> } = {
  'devflow:backup-now': async () => ({ result: await worker.syncForBoth() }),
  'devflow:backup-state': async () => (await worker.elsewhere()) ?? worker.state(),
  'devflow:link-ask': async m => ({ answer: await askPeer(m.method, m.params, currentWorkspace()) }),
  'devflow:mcp-connect': async () => { await connectBridge() },
  // The Databases page. A failure comes back as an answer, so its code survives the trip.
  'devflow:db': async m => {
    if (m.request?.op === 'ping' && m.fresh) await reconnectBridge()
    try { return { result: await dbRequest(m.request) } } catch (e) { return { failure: { message: (e as Error).message, code: e instanceof DbFailure ? e.code : 'failed' } } }
  },
  'devflow:decide': async m => ({ approval: await decideApproval(m.id, m.decision) }),
  // The popup's changes: it may close before a write is done, so the worker makes it (packages/kit/src/data/hooks.ts run).
  'devflow:act': async m => {
    const res = await execute(m.name, m.input, { via: 'ui', actor: m.actor ?? null })
    await actedModules(String(m.name))
    return { res }
  },
  'devflow:record-start': async m => { await startRecording(m.had === true) },
  'devflow:record-stop': async () => { await stopRecording() },
  'devflow:deadlines-now': async () => { deadlinesAt.set(currentWorkspace(), Date.now()); await deadlinesInStep() },
}
/** One of DevFlow's own pages, and not a script of ours inside somebody's. */
const isOurPage = (sender: chrome.runtime.MessageSender) => { try { const { protocol, host } = new URL(sender.url!); return protocol === self.location.protocol && host === self.location.host } catch { return false } }
/** Pages say which workspace they work in; one from before workspaces works in the active one. */
const pageWorkspace = (message: { workspace?: unknown }) => (typeof message?.workspace === 'string' ? message.workspace : homeWorkspace())
// What is stored here is for DevFlow's own pages, never for a script in a web page.
for (const area of [chrome.storage?.local, chrome.storage?.session]) void area?.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' })?.catch(() => {})
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return false
  // Our own script in a page that is recorded has our id too, and the page around it isn't ours: it gets one door only.
  if (!isOurPage(sender)) {
    if (message?.type !== 'devflow:record') return false
    fromRecordedPage(message, sender).then(reply, () => reply({ on: false, count: 0 }))
    return true
  }
  const ws = pageWorkspace(message)
  const inPage = (fn: () => Promise<unknown>) => ready.then(() => withWorkspace(ws, fn))
  if (message?.type === 'devflow:changed') {
    void inPage(async () => {
      if (message.tables?.includes('kv')) flagsSoon()
      if (message.tables?.includes('projects')) followNamesSoon()
      if (message.tables?.includes('activity')) checkRunsSoon(currentWorkspace())
      await worker.changed()
      if (!message.tables || message.tables.some((t: string) => DATED.includes(t))) syncDeadlinesSoon()
      followModules(message.tables)
    })
    return false
  }
  if (message?.type === 'devflow:leaving') { pageLeft(); return false }
  if (message?.type === 'devflow:deadlines') { void inPage(async () => syncDeadlinesSoon(0)); return false }
  const handler = handlers[message?.type as keyof Sent] as ((m: unknown) => Promise<unknown>) | undefined
  if (!handler) return false
  inPage(() => handler(message)).then(r => reply({ ok: true, ...(r as object) }), e => reply({ ok: false, error: (e as Error).message, code: (e as { code?: string }).code }))
  return true
})
