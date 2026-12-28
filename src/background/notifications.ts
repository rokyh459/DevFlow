import { databaseOf, withWorkspace, homeWorkspace } from '../core/workspace/scope'
import { listWorkspaces, switchWorkspace, type Workspace } from '../core/workspace/registry'
import { markRead, moveOldNotifications, notifyAll, POPUP_PREFIX, prune, updateBadge, type NotifyInput } from '../core/notify/notify'
import { getPrefs, prefsOf, sourceOn } from '../core/notify/prefs'
import { backupSource } from '../core/notify/sources/backup'
import { dueSource } from '../core/notify/sources/due'
import { githubInboxSource } from '../core/notify/sources/github'
import { googleSource } from '../core/notify/sources/google'
import { remindLater, routineSource } from '../core/notify/sources/routine'
import { runsSource } from '../core/notify/sources/runs'
import { sourcesSource } from '../features/docs/sources/notices'
import { getGoogle } from '../core/google/auth'
import { getAuth, setLocal } from '../core/session'
import { shared } from '../database/shared'
import { db, type NotificationRow } from '../database/db'
import { execute } from '../core/actions/registry'
import { ruleOn } from '../core/routine/schedule'
import { decideApproval } from '../core/actions/repoActions'
import { wholeChange } from './approvals'
import { openPage } from './pages'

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
/** `planned`: what has a time was given to Android beforehand (mobile/web/reminders.ts), so it isn't looked for here. */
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
            await step('routine', routineSource)
          }
          await step('files docs listen to', sourcesSource)
          await step('backup', backupSource)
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
  for (const users of await byAccount(list, async w => (await getAuth(w.id))?.login.toLowerCase() ?? null, 'github')) {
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
    if (row?.kind === 'app.routine' || row?.kind === 'app.habit') return routineButton(id, row, button)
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
  /** Start, Done or Later on the routine's, in the workspace it is from. Which buttons there are: sources/routine.ts. */
  async function routineButton(id: string, row: NotificationRow, button: number) {
    const [path, query] = (row.route ?? '').split('?'), params = new URLSearchParams(query), date = params.get('day')!
    const run = path.startsWith('routine/run/') ? path.slice('routine/run/'.length) : null, habitId = params.get('habit')
    if (run && button === 0) return open(id, row)
    chrome.notifications.clear(id)
    await withWorkspace(row.workspaceIds[0], async () => {
      const habit = habitId ? await db.habits.get(habitId) : undefined
      if (!habit) return remindLater('routine', run ?? params.get('free')!, date)
      const { measure, target } = ruleOn(habit, null, date)
      if (button === 1 || measure === 'number') return remindLater('habit', habit.id, date)
      await execute('day.log', { habitId: habit.id, date, value: measure === 'check' ? 1 : target ?? 1 })
    }).catch(e => console.warn('[DevFlow] routine button:', (e as Error).message))
    await markRead([row.id])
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
