import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'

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
