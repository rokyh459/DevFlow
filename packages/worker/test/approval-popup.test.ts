import 'fake-indexeddb/auto'
import { beforeEach, expect, it, vi } from 'vitest'
import { shared } from '@devflow/core/database/shared'
import { db } from '@devflow/core/database/db'

const decide = vi.hoisted(() => vi.fn(async (_id: string, d: string) => ({ status: d === 'deny' ? 'denied' : 'done' })))
const openPage = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('@devflow/core/actions/repoActions', async real => ({ ...(await real<object>()), decideApproval: decide }))
vi.mock('@devflow/core/pages', () => ({ openPage }))
import { handleNotificationClicks } from '@devflow/worker/notifications'
import { POPUP_PREFIX } from '@devflow/core/notify/notify'

/** What the buttons on an approval's popup do. */
let press: (id: string, button: number) => Promise<void>
const item = { action: 'issue.close', input: {}, title: 'Close issue #4', details: [{ label: 'Issue', text: 'Crash on start' }] }
async function ask(more: object = {}) {
  await db.approvals.put({ id: 'a1', at: '2026-01-01', expiresAt: '2099-01-01', agent: 'Claude', session: null, projectId: 'p', repo: 'o/r', always: false, status: 'waiting', items: [item], ...more } as never)
  await shared.notifications.put({ id: 'n1', workspaceIds: ['default'], source: 'app', kind: 'app.approval', projectId: null, title: 't', body: '', route: 'approvals?id=a1', url: null, at: '2026-01-01', dedupeKey: 'k', ref: null, read: 0, priority: 'high', popup: true } as never)
}
beforeEach(async () => {
  decide.mockClear(); openPage.mockClear()
  await db.approvals.clear(); await shared.notifications.clear()
  const event = () => ({ addListener: () => {} })
  vi.stubGlobal('chrome', { notifications: { onClicked: event(), onClosed: event(), onButtonClicked: { addListener: (f: typeof press) => { press = f } }, clear: async () => true } })
  handleNotificationClicks(Promise.resolve())
})

it('allows one short change that was shown whole', async () => {
  await ask()
  await press(`${POPUP_PREFIX}n1`, 0)
  expect(decide).toHaveBeenCalledWith('a1', 'once')
  expect(openPage).not.toHaveBeenCalled()
})
it('opens what is longer, or always asked about, instead of allowing it', async () => {
  for (const more of [{ items: [item, item] }, { always: true }]) {
    await ask(more)
    await press(`${POPUP_PREFIX}n1`, 0)
  }
  expect(decide).not.toHaveBeenCalled()
  expect(openPage).toHaveBeenCalledTimes(2)
})
it('denies any of them, and ignores other popups', async () => {
  await ask({ always: true })
  await press('something-else', 1)
  expect(decide).not.toHaveBeenCalled()
  await press(`${POPUP_PREFIX}n1`, 1)
  expect(decide).toHaveBeenCalledWith('a1', 'deny')
})
