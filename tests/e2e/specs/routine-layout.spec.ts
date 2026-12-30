import type { Page } from '@playwright/test'
import { expect, test } from '../support/fixtures'

const PARTS = [['Morning', '07:00', 'morning', '🌅'], ['Start of work', '09:00', 'morning', '💻'], ['Home reset', '11:00', 'morning', '🧺']]

/** Starts over with this many routines, all in the morning. */
async function withRoutines(page: Page, count: number) {
  await page.evaluate(async list => {
    const done = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
    const base = await done(indexedDB.open('devflow-v3')), stores = base.transaction(['routines', 'habits'], 'readwrite')
    const at = new Date().toISOString()
    const common = {
      createdAt: at, updatedAt: at, deletedAt: null, minutes: null, weekend: null, remind: null, projectId: null, pauses: [], archivedOn: null, past: [],
    }
    await done(stores.objectStore('routines').clear()); await done(stores.objectStore('habits').clear())
    for (const [i, [title, time, part, icon]] of list.entries()) {
      await done(stores.objectStore('routines').put({ ...common, id: `r${i}`, title, icon, color: '#c9822b', schedule: { kind: 'daily' }, time, part, inCalendar: false, order: i }))
      const habits = [['Drink a glass of water', 'check', null], ['Stretch', 'timer', 10], ['Pick the three things that matter today', 'check', null]] as const
      for (const [n, [name, measure, target]] of habits.entries()) {
        await done(stores.objectStore('habits').put({
          ...common, id: `h${i}${n}`, title: name, icon: '💧', routineId: `r${i}`, measure, target, unit: '', schedule: null, time: null,
          part: 'any', minutes: 5, checkedBy: 'me', checkedFrom: null, startDate: '2026-01-01', endDate: null, order: n,
        }))
      }
    }
    base.close()
  }, PARTS.slice(0, count))
  await page.reload()
  // The picture of the page as it was left has all of this too.
  await expect(page.locator('#snapshot')).toHaveCount(0)
  await expect(page.locator('.routine-card')).toHaveCount(count)
}

const boxes = (page: Page) => page.evaluate(() => {
  const box = (el: Element) => { const { left, right, top, width } = el.getBoundingClientRect(); return { left, right, top, width } }
  const main = document.querySelector('.day-main')!, plan = document.querySelector('.plan')!
  const scroller = document.getElementById('main') ?? document.documentElement
  const cards = [...document.querySelectorAll('.routine-card')].map(box)
  return { main: box(main), plan: box(plan), cards, over: Math.max(scroller.scrollWidth - scroller.clientWidth, document.documentElement.scrollWidth - innerWidth) }
})

test('Today: the routines fill the room beside the plan, however many there are and however wide the window is', async ({ app, extensionId }) => {
  test.setTimeout(120_000)
  await app.goto(`chrome-extension://${extensionId}/index.html#/routine`)
  for (const count of [1, 2, 3]) {
    await withRoutines(app, count)
    for (const width of [1920, 1440, 1280, 1024, 768, 390]) {
      await app.setViewportSize({ width, height: 900 })
      const both = width >= 1280
      await expect(app.locator('.day-view')).toBeVisible({ visible: !both })
      // The sidebar slides away on a narrow window.
      await expect.poll(() => app.evaluate(() => document.getAnimations().filter(a => a instanceof CSSTransition && a.playState === 'running').length)).toBe(0)
      if (process.env.SHOTS_DIR) await app.screenshot({ path: `${process.env.SHOTS_DIR}/routine-${count}-${width}.png` })
      const { main, plan, cards, over } = await boxes(app), where = `${count} at ${width}px`
      expect.soft(over, `${where}: nothing sticks out sideways`).toBeLessThanOrEqual(0)
      // Every row of cards ends where the column does.
      const ends = new Map<number, number>()
      for (const c of cards) ends.set(Math.round(c.top), Math.max(ends.get(Math.round(c.top)) ?? 0, c.right))
      for (const end of ends.values()) expect.soft(Math.abs(end - main.right), `${where}: no hole beside the last card`).toBeLessThanOrEqual(1)
      if (width === 390) expect.soft(await app.locator('.routine-card h3').first().evaluate(h => h.getBoundingClientRect().height), `${where}: the name and Now are on one line`).toBeLessThan(32)
      if (both) {
        expect.soft(plan.left - main.right, `${where}: the plan is next to them`).toBeLessThanOrEqual(24)
        expect.soft(plan.width, `${where}: the plan has room`).toBeGreaterThanOrEqual(384)
      }
    }
  }
})

test('A routine for one day: added where today’s list ends, and from the card of a day to come', async ({ app, extensionId }) => {
  await app.goto(`chrome-extension://${extensionId}/index.html#/routine`)
  await withRoutines(app, 2)
  await app.setViewportSize({ width: 1280, height: 1000 })
  const shot = async (name: string) => { if (process.env.SHOTS_DIR) await app.screenshot({ path: `${process.env.SHOTS_DIR}/one-day-${name}.png`, animations: 'disabled' }) }
  const add = app.getByRole('button', { name: 'Add a routine for today only' }), form = app.getByRole('dialog')
  const last = (await app.locator('.routine-card').last().boundingBox())!, own = (await add.boundingBox())!
  expect(own.y).toBeGreaterThanOrEqual(last.y + last.height)
  for (const colorScheme of ['light', 'dark'] as const) { await app.emulateMedia({ colorScheme }); await add.scrollIntoViewIfNeeded(); await shot(`today-${colorScheme}`) }
  await add.click()
  await expect(form).toBeVisible()
  await app.keyboard.press('Escape')
  await expect(form).toHaveCount(0)

  await app.getByRole('button', { name: 'The day after' }).click()
  await expect(add).toHaveCount(0)
  const ahead = app.locator('.day-ahead')
  await expect(ahead.locator('.day-ahead-row')).toHaveCount(2)
  await shot('ahead')
  await app.setViewportSize({ width: 390, height: 844 })
  await shot('ahead-390')
  await ahead.getByRole('button', { name: 'Add for this day only' }).click()
  await expect(form).toBeVisible()
})

test('On a phone the controls of a habit are on the line of its time, and every menu is in one column', async ({ app, extensionId }) => {
  await app.goto(`chrome-extension://${extensionId}/index.html#/routine`)
  await withRoutines(app, 1)
  for (const width of [390, 360, 320]) {
    await app.setViewportSize({ width, height: 844 })
    const row = app.locator('.habit-row', { hasText: 'Stretch' }), box = async (inside: string) => (await row.locator(inside).boundingBox())!
    await expect.poll(async () => { const [time, steps] = [await box('.routine-meta'), await box('.habit-steps')]; return Math.abs(time.y + time.height / 2 - steps.y - steps.height / 2) }).toBeLessThanOrEqual(2)
    const [time, steps] = [await box('.routine-meta'), await box('.habit-steps')]
    expect(time.x + time.width).toBeLessThanOrEqual(steps.x)
    const menus = await app.locator('.habit-row').getByRole('button', { name: /^Actions for/ }).evaluateAll(all => all.map(b => Math.round(b.getBoundingClientRect().right)))
    expect(new Set(menus).size, `${width}px: menus in one column`).toBe(1)
    const names = await app.locator('.routine-habit-title').evaluateAll(all => all.map(n => Math.round(n.getBoundingClientRect().left)))
    expect(new Set(names).size, `${width}px: names in one column`).toBe(1)
    expect((await box('.routine-habit-title')).height, `${width}px: a short name is on one line`).toBeLessThan(32)
    for (const colorScheme of ['light', 'dark'] as const) {
      await app.emulateMedia({ colorScheme })
      if (process.env.SHOTS_DIR) await app.screenshot({ path: `${process.env.SHOTS_DIR}/habit-${width}-${colorScheme}.png`, animations: 'disabled' })
    }
  }
  const row = app.locator('.habit-row', { hasText: 'Stretch' })
  await row.getByRole('button', { name: 'More Stretch' }).click()
  await expect(row.locator('.habit-amount')).toHaveText('5 / 10 min')
  await row.getByRole('button', { name: 'Actions for Stretch' }).click()
  await expect(app.getByRole('menuitem', { name: 'History' })).toBeVisible()
})
