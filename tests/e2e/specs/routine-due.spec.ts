import type { Page } from '@playwright/test'
import { expect, test } from '../support/fixtures'

/** Two routines of every day, one of them at the time a task is due. */
const withRoutines = (page: Page) => page.evaluate(async () => {
  const done = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
  const base = await done(indexedDB.open('devflow-v3')), stores = base.transaction(['routines', 'habits'], 'readwrite'), at = new Date().toISOString()
  const common = { createdAt: at, updatedAt: at, deletedAt: null, weekend: null, remind: null, projectId: null, pauses: [], archivedOn: null, past: [] }
  for (const [i, [title, time, minutes, color]] of ([['Start of work', '09:00', 120, '#4f6bed'], ['Afternoon', '15:00', 90, '#2f9e6e']] as const).entries()) {
    await done(stores.objectStore('routines').put({ ...common, id: `r${i}`, title, icon: '', color, schedule: { kind: 'daily' }, time, part: 'any', inCalendar: false, order: i, minutes }))
    await done(stores.objectStore('habits').put({ ...common, id: `h${i}`, title: 'Stretch', icon: '', routineId: `r${i}`, measure: 'check', target: null, unit: '', schedule: null, time: null,
      part: 'any', minutes, checkedBy: 'me', checkedFrom: null, startDate: '2026-01-01', endDate: null, order: 0 }))
  }
  base.close()
})

test('tasks are in the routine on the day they are due: in the week, the month and the day', async ({ app, extensionId }) => {
  await app.clock.install({ time: new Date(2026, 11, 28, 9, 0) })
  await withRoutines(app)
  await app.reload()
  await app.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Tasks/ }).click()
  const add = app.getByLabel(/^Write down anything/)
  const addTask = async (text: string) => {
    await app.goto(`chrome-extension://${extensionId}/index.html#/inbox`)
    await add.fill(text)
    await app.keyboard.press('Enter')
    await expect(add).toHaveValue('')
  }
  for (const text of ['Call the client due:tomorrow at:15:00', 'Write the report due:tomorrow in:morning', 'Some day']) await addTask(text)
  const shot = async (name: string) => { if (process.env.SHOTS_DIR) await app.screenshot({ path: `${process.env.SHOTS_DIR}/due-${name}.png`, animations: 'disabled' }) }
  const open = (query: string) => app.goto(`chrome-extension://${extensionId}/index.html#/routine?${query}`)
  await open('view=week')
  const timed = app.locator('.g-block').filter({ hasText: 'Call the client' })
  await expect(timed).toHaveCount(1)
  await expect(timed).toContainText('3:00')
  await expect(app.locator('.g-week-head .g-chip').filter({ hasText: 'Write the report' })).toHaveCount(1)
  await expect(app.locator('.g-week')).not.toContainText('Some day')
  // Seen as a task, and the routine at the same time steps back.
  await expect(timed.locator('.g-task')).toHaveCount(1)
  await expect(app.locator('.g-block[data-quiet]').filter({ hasText: 'Afternoon' })).toHaveCount(7)
  await shot('week')
  await app.emulateMedia({ colorScheme: 'dark' })
  await shot('week-dark')
  await timed.click()
  await expect(app.getByRole('complementary', { name: 'Task details' }).getByLabel('Title')).toHaveValue('Call the client')

  await open('view=month')
  await expect(app.locator('.g-chip').filter({ hasText: 'Call the client' })).toHaveCount(1)
  await expect(app.locator('.g-chip').filter({ hasText: 'Write the report' })).toHaveCount(1)

  await open('day=2026-12-29')
  const plan = app.locator('.plan'), tray = plan.getByRole('group', { name: 'To plan' })
  await expect(plan.locator('.plan-block').filter({ hasText: 'Call the client' })).toHaveCount(1)
  await expect(tray).toContainText('Write the report')
  await expect(tray).not.toContainText('Call the client')
  await shot('day')
  // The list is short until it is asked for, and stays inside its card.
  for (const n of [1, 2, 3, 4, 5]) await addTask(`A task with quite a long name that goes on ${n}`)
  await open('day=2026-12-29')
  await expect(tray.getByRole('listitem')).toHaveCount(5)
  await expect(tray.getByRole('listitem').first()).toContainText('Write the report')
  await tray.getByRole('button', { name: 'Show 2 more' }).click()
  await expect(tray.getByRole('listitem')).toHaveCount(7)
  expect(await tray.evaluate(el => [...el.querySelectorAll('li > :last-child')].every(b => b.getBoundingClientRect().right <= el.getBoundingClientRect().right))).toBe(true)
  await shot('tray')
  // Planned, it is there once, where it was put.
  await tray.getByRole('button', { name: 'Give Write the report a time' }).click()
  await expect(plan.locator('.plan-block').filter({ hasText: 'Write the report' })).toHaveCount(1)
  await open('view=week')
  await expect(app.locator('.g-week').getByText('Write the report')).toHaveCount(1)

  // With the day's hours over, it asks for a time instead of guessing.
  await app.clock.setFixedTime(new Date(2026, 11, 28, 22, 30))
  await open('day=2026-12-28')
  await tray.getByRole('button', { name: 'Give Some day a time' }).click()
  await expect(app.getByRole('button', { name: 'Plan it' })).toBeVisible()
})

test('a task on the plan without a time: its name opens the task, ⋯ its place in the plan', async ({ app, extensionId }) => {
  // The day's hours are over, so giving it a time asks for one, and it can be left out.
  await app.clock.install({ time: new Date(2026, 11, 28, 22, 30) })
  await app.goto(`chrome-extension://${extensionId}/index.html#/inbox`)
  const add = app.getByLabel(/^Write down anything/)
  for (const text of ['Some day', 'Another day']) {
    await add.fill(text)
    await app.keyboard.press('Enter')
    await expect(add).toHaveValue('')
  }
  await app.goto(`chrome-extension://${extensionId}/index.html#/routine`)
  const tray = app.getByRole('group', { name: 'To plan' }), more = tray.getByRole('button', { name: /^Change the plan for/ })
  const details = app.getByRole('complementary', { name: 'Task details' })
  await expect(more).toHaveCount(0)
  await tray.getByRole('button', { name: 'Give Some day a time' }).click()
  await app.getByRole('button', { name: 'Plan it' }).click()
  await expect(more).toHaveCount(1)
  await app.mouse.move(0, 0)
  if (process.env.SHOTS_DIR) await tray.screenshot({ path: `${process.env.SHOTS_DIR}/tray-more.png`, animations: 'disabled' })
  await more.click()
  await expect(app.getByRole('button', { name: 'Take off the plan' })).toBeVisible()
  await app.keyboard.press('Escape')
  await expect(app.getByRole('button', { name: 'Take off the plan' })).toHaveCount(0)
  await tray.getByRole('button', { name: 'Some day', exact: true }).click()
  await expect(details.getByLabel('Title')).toHaveValue('Some day')
  await expect(app.getByRole('button', { name: 'Take off the plan' })).toHaveCount(0)
})
