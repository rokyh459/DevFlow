/**
 * What the extension's service worker does (packages/worker/src/index.ts), as far as a phone needs it: backups, habits that
 * check themselves, notifications. Tasks following GitHub, calendars, agents and databases stay with the computer.
 *
 * It runs while the app is open, and for each background run with the app closed. Then Kotlin asks for one piece of work
 * (`run`) and puts this web view away when it is told it is done, so a run waits for all it starts.
 */
import { backgroundUp, beforeNotification } from './chrome'
import { call, hear } from './native'
import { listReminders, planReminders } from './reminders'
import '@devflow/modules/system/actions'
import { bootstrap } from '@devflow/backend/bootstrap'
import { execute } from '@devflow/core/actions/registry'
import { BACKED_UP, onChange } from '@devflow/core/events'
import { setFollowsGitHub } from '@devflow/core/github/automation'
import { setAsk } from '@devflow/core/link/ask'
import { setLocal } from '@devflow/core/session'
import { setPlaysSounds } from '@devflow/core/notify/notify'
import { worker } from '@devflow/backend'
import { ACTIVE_KEY, activeWorkspaceId, LIST_KEY } from '@devflow/core/workspace/registry'
import { currentWorkspace, forgetDatabase, homeWorkspace, setHomeWorkspace, withWorkspace } from '@devflow/core/workspace/scope'
import { inEach, later } from '@devflow/core/each'
import { loadFlags } from '@devflow/core/modules/flags'
import { actedModules, alarmModules, followModules, isModuleAlarm, tickModules } from '@devflow/modules/system/worker'
import { checkNotifications, handleNotificationClicks } from '@devflow/worker/notifications'

setFollowsGitHub(false)
setPlaysSounds(false)
// There is no other DevFlow on this device to ask.
setAsk(async () => null)

const TICK = 'devflow-tick'
/** When Android last let the background look with the app closed, for Settings. */
const CHECKED_KEY = 'devflow_phone_checked'
const ready = bootstrap()
// A tapped reminder that rang with the app closed is first put in the list, where the tap looks it up.
beforeNotification(() => ready.then(listReminders))
handleNotificationClicks(ready)
hear('reminded', () => void ready.then(listReminders))

/** Reminders depend on what is due and done, so they are planned again after a change, and now and then for the days to come. */
const REMINDED = ['tasks', 'milestones', 'projects', 'days', 'habits', 'routines', 'journals']
let planSoon: ReturnType<typeof setTimeout> | undefined, plannedAt = 0
const plan = () => { clearTimeout(planSoon); plannedAt = Date.now(); return ready.then(planReminders) }
const replan = () => { clearTimeout(planSoon); planSoon = setTimeout(() => void plan().catch(e => console.warn('[DevFlow] reminders:', (e as Error).message)), 700) }

/** What the modules do each minute, with what is on read first: another device may have changed it. */
const modules = () => inEach(async () => { await loadFlags(); await tickModules({ read: false }) })
/** One was turned on or off here: what reminds changes with it. */
const flagsSoon = () => later('modules', 0, async () => { await loadFlags(); replan() })

onChange(tables => {
  if (tables.some(t => BACKED_UP.includes(t))) void worker.changed(true)
  followModules(tables)
  if (tables.includes('kv')) flagsSoon()
  if (tables.some(t => REMINDED.includes(t))) replan()
})

async function tick() {
  await ready
  await modules()
  await listReminders()
  await checkNotifications({ planned: true })
  await inEach(worker.syncIfDue)
  // A backup may have brought changes.
  if (Date.now() - plannedAt > 3 * 60_000) await plan()
}
chrome.alarms.onAlarm.addListener(a => { if (a.name === TICK) void tick(); else if (isModuleAlarm(a.name)) void ready.then(() => inEach(async () => { await loadFlags(); await alarmModules(a.name) })) })
chrome.alarms.create(TICK, { periodInMinutes: 1 })

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return
  for (const k of Object.keys(changes)) void ready.then(() => worker.storageChanged(k))
  if (LIST_KEY in changes) {
    const now = new Set(((changes[LIST_KEY].newValue ?? []) as { id: string }[]).map(w => w.id))
    for (const w of (changes[LIST_KEY].oldValue ?? []) as { id: string }[]) if (!now.has(w.id)) forgetDatabase(w.id)
  }
  if (ACTIVE_KEY in changes) void ready.then(async () => setHomeWorkspace(await activeWorkspaceId()))
})

/* ── Messages from the page, as the service worker answers them ── */

const handlers: Record<string, (m: { name: string; input: unknown; actor?: string | null }) => Promise<object>> = {
  'devflow:backup-now': async () => ({ result: await worker.sync() }),
  'devflow:backup-state': worker.state,
  'devflow:act': async m => {
    const res = await execute(m.name, m.input, { via: 'ui', actor: m.actor ?? null })
    await actedModules(String(m.name))
    return { res }
  },
}
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return false
  const ws = typeof message?.workspace === 'string' ? message.workspace : homeWorkspace()
  const inPage = (fn: () => Promise<unknown>) => ready.then(() => withWorkspace(ws, fn))
  if (message?.type === 'devflow:changed') {
    void inPage(async () => {
      await worker.changed()
      followModules(message.tables)
      if (!message.tables || message.tables.includes('kv')) flagsSoon()
      if (!message.tables || message.tables.some((t: string) => REMINDED.includes(t))) replan()
    })
    return false
  }
  const handler = handlers[message?.type]
  if (!handler) return false
  inPage(() => handler(message)).then(r => reply({ ok: true, ...(r as object) }), e => reply({ ok: false, error: (e as Error).message, code: (e as { code?: string }).code }))
  return true
})

/* ── Runs Kotlin asks for ── */

const runs: Record<string, () => Promise<unknown>> = {
  /** The app was opened: what computers did since. */
  open: async () => { await inEach(worker.opened); await tick(); await plan() },
  /** The app was left: what waits is sent now. Android tries again later when it didn't get through. */
  leave: async () => {
    await worker.leaving()
    let left = false
    await inEach(async () => { if (await worker.canSync() && (await worker.state()).waiting) left = true })
    await plan()
    if (left) throw new Error('Some changes aren’t in the backup yet.')
  },
  /** The time to look has come, with the app closed. */
  check: async () => { await inEach(worker.opened); await modules(); await listReminders(); await checkNotifications({ planned: true }); await plan(); await setLocal(CHECKED_KEY, Date.now()) },
  /** Once a day, and after a restart or a changed clock: the coming days' reminders, from what is on the phone. Also with the background turned off. */
  plan: async () => { await listReminders(); await plan() },
  /** A button on a notification, with the app closed: Later and Done change what comes next. */
  button: async () => { await new Promise(r => setTimeout(r, 1_500)); await plan() },
}
hear<{ run: number; why: string }>('run', async ({ run, why }) => {
  let error: string | null = null
  try { await ready; await runs[why]?.() } catch (e) { error = (e as Error).message; console.warn(`[DevFlow] ${why}:`, error) }
  await call('run_done', { run, error, workspace: currentWorkspace() })
})

backgroundUp()
void call('background_up')
