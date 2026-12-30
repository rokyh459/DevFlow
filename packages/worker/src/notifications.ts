import { databaseOf, withWorkspace, homeWorkspace } from '@devflow/core/workspace/scope'
import { listWorkspaces, switchWorkspace, type Workspace } from '@devflow/core/workspace/registry'
import { markRead, moveOldNotifications, notifyAll, POPUP_PREFIX, prune, updateBadge, type NotifyInput } from '@devflow/core/notify/notify'
import { getPrefs, prefsOf, sourceOn } from '@devflow/core/notify/prefs'
import { worker } from '@devflow/backend'
import { dueSource } from '@devflow/core/notify/sources/due'
import { githubInboxSource } from '@devflow/core/notify/sources/github'
import { googleSource } from '@devflow/core/notify/sources/google'
import { isOn, loadFlags } from '@devflow/core/modules/flags'
import { buttonOfModule, noticesOfModules } from '@devflow/modules/system/worker'
import { runsSource } from '@devflow/core/notify/sources/runs'
import { getGoogle } from '@devflow/core/google/auth'
import { getAuth, setLocal } from '@devflow/core/session'
import { shared } from '@devflow/core/database/shared'
import { db, type NotificationRow } from '@devflow/core/database/db'
import { decideApproval } from '@devflow/core/actions/repoActions'
import { wholeChange } from './approvals'
import { openPage } from '@devflow/core/pages'

/*
 * Every source, once a minute from the worker's tick, for every workspace, open or not. Each keeps its own pace and
 * its own place. What is about a workspace (its runs, due dates, backup) is checked in it; what comes from an
 * account (the GitHub inbox, Google) is checked once per account, and told to every workspace that uses it.
 */

const step = async (name: string, fn: () => Promise<unknown[]>) => {
  try { await notifyAll(await fn() as never) } catch (e) { console.warn(`[DevFlow] ${name} notifications:`, (e as Error).message) }
}

let running = false
let prunedAt = 0
/** `planned`: what has a time was given to Android beforehand (apps/mobile/web/reminders.ts), so it isn't looked for here. */
export async function checkNotifications({ planned = false } = {}) {
  if (running) return
  running = true
  try {
    await moveOldNotifications()
    const list = await listWorkspaces()
    for (const w of list) {
      await withWorkspace(w.id, async () => {
        const prefs = await getPrefs()
        // The runs' place moves on even while DevFlow's own are off, so turning them on doesn't bring up the past.
        await step('activity', runsSource)
        if (sourceOn(prefs, 'app')) {
          if (!planned) {
            await step('due dates', () => dueSource(prefs))
            for (const n of noticesOfModules()) await step(n.name, n.now)
          }
          await step('backup', worker.notices)
        }
      }).catch(e => console.warn(`[DevFlow] ${w.name} notifications:`, (e as Error).message))
    }
    await accountSources(list)
    if (Date.now() - prunedAt > 3_600_000) { prunedAt = Date.now(); await prune() }
  } finally { running = false }
}

/** The workspaces that use each account, in the list's order, among those that want its notifications. */
async function byAccount(list: Workspace[], account: (w: Workspace) => Promise<string | null>, source: 'github' | 'google') {
  const groups = new Map<string, string[]>()
  for (const w of list) {
    const a = await account(w)
    if (!a || !sourceOn(await prefsOf(w.id), source)) continue
    groups.set(a, [...(groups.get(a) ?? []), w.id])
  }
  return [...groups.values()]
}

/** The project a repo is in, in each workspace: the one that has it is told first, with its own project. */
async function withProject(input: NotifyInput, users: string[]): Promise<NotifyInput> {
  const repo = input.ref?.split('#')[0]
  if (!repo || users.length < 2) return { ...input, workspaceIds: users }
  for (const ws of users) {
    const p = await databaseOf(ws).projects.filter(x => !x.deletedAt && x.repo?.toLowerCase() === repo).first().catch(() => undefined)
    if (!p) continue
    const route = input.route ? input.route.replace(/^projects\/[^?]+/, `projects/${p.id}`) : `projects/${p.id}`
    return { ...input, projectId: p.id, route, workspaceIds: [ws, ...users.filter(x => x !== ws)] }
  }
  return { ...input, workspaceIds: users }
}

async function accountSources(list: Workspace[]) {
  // GitHub: read in the first workspace that uses the account; its project, if another has the repo, is that one's.
  for (const users of await byAccount(list, async w => (isOn('github.account', w.id) ? (await getAuth(w.id))?.login.toLowerCase() ?? null : null), 'github')) {
    await step('GitHub', async () => {
      const found = await withWorkspace(users[0], () => githubInboxSource())
      return Promise.all(found.map(i => withProject(i, users)))
    })
  }
  // Google: each workspace's own settings decide below; what is read follows the first one's (calendar lead, which mail).
  for (const users of await byAccount(list, async w => (await getGoogle(w.id))?.email.trim().toLowerCase() ?? null, 'google')) {
    await step('Google', async () => {
      const found = await withWorkspace(users[0], async () => googleSource(await getPrefs()))
      return found.map(i => ({ ...i, workspaceIds: users }))
    })
  }
}

/** Soon after a change in DevFlow: a handoff or an agent's work shouldn't wait for the minute. Called in a workspace. */
const soon = new Map<string, ReturnType<typeof setTimeout>>()
export function checkRunsSoon(ws: string) {
  const old = soon.get(ws)
  if (old) clearTimeout(old)
  soon.set(ws, setTimeout(() => {
    soon.delete(ws)
    void withWorkspace(ws, async () => notifyAll(await runsSource().catch(() => [])))
  }, 1_500))
}

/** Where the page that opens next goes, set before switching to another workspace (`app/workspace.ts`). */
export const SWITCH_ROUTE_KEY = 'devflow_switch_route'

export function handleNotificationClicks(ready: Promise<unknown>) {
  const rowOf = async (id: string) => (id.startsWith(POPUP_PREFIX) ? shared.notifications.get(id.slice(POPUP_PREFIX.length)) : undefined)
  chrome.notifications.onButtonClicked.addListener(async (id, button) => {
    await ready
    const row = await rowOf(id)
    if (row && await pressed(id, row, button)) return
    const approval = row?.kind === 'app.approval' ? new URLSearchParams(row.route?.split('?')[1]).get('id') : null
    if (!row || !approval) return
    // The first button says Allow only when the popup showed all of the change; otherwise it is Review.
    const allowed = button === 1 || await withWorkspace(row.workspaceIds[0], async () => { const a = await db.approvals.get(approval); return !!a && wholeChange(a) !== null })
    if (!allowed) return open(id, row)
    chrome.notifications.clear(id)
    const done = await withWorkspace(row.workspaceIds[0], () => decideApproval(approval, button === 1 ? 'deny' : 'once')).catch(() => null)
    // It failed, had run out or was answered elsewhere: the page says so.
    if (button === 0 && done?.status !== 'done') await open(id, row)
    else await markRead([row.id])
  })
  chrome.notifications.onClicked.addListener(async id => {
    const row = await rowOf(id)
    if (row) await open(id, row)
    else if (id.startsWith(POPUP_PREFIX)) chrome.notifications.clear(id)
  })
  /** A button on a module's own, in the workspace it is from. False when it is none's. */
  function pressed(id: string, row: NotificationRow, button: number) {
    return withWorkspace(row.workspaceIds[0], async () => {
      await loadFlags()
      const its = buttonOfModule(row.kind)
      if (!its) return false
      let opened = false
      await its.press(row, button, () => { opened = true; return open(id, row) }).catch(e => console.warn('[DevFlow] notification button:', (e as Error).message))
      if (!opened) { chrome.notifications.clear(id); await markRead([row.id]) }
      return true
    })
  }
  async function open(id: string, row: NotificationRow) {
    chrome.notifications.clear(id)
    await markRead([row.id])
    if (row.route) {
      // About another workspace: DevFlow switches to it, and the page opens there.
      if (!row.workspaceIds.includes(homeWorkspace())) {
        await setLocal(SWITCH_ROUTE_KEY, row.route)
        await switchWorkspace(row.workspaceIds[0])
        setTimeout(() => void setLocal(SWITCH_ROUTE_KEY, null), 10_000)
      }
      await openPage(row.route)
    } else if (row.url) await chrome.tabs.create({ url: row.url })
  }
  chrome.notifications.onClosed.addListener((_id, byUser) => { if (byUser) updateBadge() })
}
