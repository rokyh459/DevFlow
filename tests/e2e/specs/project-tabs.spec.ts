import type { Page } from '@playwright/test'
import { expect, test } from '../support/fixtures'

const START = ['Overview', 'Roadmap', 'Tasks', 'Handoff', 'Notes', 'Docs', 'Folder', 'Deployments', 'Expenses', 'Data', 'GitHub', 'Activity']
const add = async (app: Page, name: string) => {
  await app.getByRole('button', { name: 'New project' }).first().click()
  const form = app.getByRole('dialog', { name: 'New project' })
  await form.getByRole('radio', { name: /No repo yet/ }).check()
  await form.getByLabel('Name').fill(name)
  await form.getByRole('button', { name: 'Create project' }).click()
  await expect(app.getByRole('heading', { level: 1 })).toContainText(name)
}
const nav = (app: Page) => app.locator('#root').getByRole('navigation', { name: 'Project' })
const order = (app: Page) => nav(app).locator('a:not([data-away]) .tab-label').allTextContents()
const sliding = (app: Page) => nav(app).evaluate(el => el.getAnimations({ subtree: true })
  .filter(a => a.playState === 'running' && (a.id === 'tab-flip' || a instanceof CSSTransition)).length)
const still = (app: Page) => expect.poll(() => sliding(app)).toBe(0)
/** Takes a tab by its middle and moves it so that it starts where another one does. Still holding. */
async function hold(app: Page, name: string, over: string) {
  const at = async (label: string) => (await nav(app).getByRole('link', { name: label }).boundingBox())!
  const from = await at(name), to = await at(over), y = from.y + from.height / 2, x = from.x + from.width / 2
  await app.mouse.move(x, y)
  await app.mouse.down()
  await app.mouse.move(x + to.x - from.x, y, { steps: 8 })
}
/** How far the underline is from the name of the open tab, as drawn. */
const astray = (app: Page) => nav(app).evaluate(el => {
  const left = (part: string) => el.querySelector(part)!.getBoundingClientRect().left
  return Math.abs(left('.tab-bar') - left('[aria-current] .tab-label'))
})

test('the tabs of a project are put in order by dragging, for every project and after a reload', async ({ app }, info) => {
  await add(app, 'Shop')
  const hash = () => new URL(app.url()).hash, start = hash()
  await expect.poll(() => order(app)).toEqual(START)
  await still(app)

  // Still holding: the others made room. Esc puts it back.
  await hold(app, 'Deployments', 'Roadmap')
  const moved = ['Overview', 'Deployments', ...START.slice(1).filter(t => t !== 'Deployments')]
  await expect.poll(() => order(app)).toEqual(moved)
  await expect(nav(app).locator('[data-lifted]')).toHaveText('Deployments')
  await app.screenshot({ path: info.outputPath('held.png') })
  await app.keyboard.press('Escape')
  await app.mouse.up()
  await expect.poll(() => order(app)).toEqual(START)
  await still(app)

  // Let go: it stays there, and isn't opened.
  await hold(app, 'Deployments', 'Roadmap')
  await app.mouse.up()
  await expect(nav(app).locator('[data-lifted]')).toHaveCount(0)
  await still(app)
  expect(await order(app)).toEqual(moved)
  expect(hash()).toBe(start)
  expect(await astray(app)).toBeLessThan(1)

  // The open one takes its underline along, also to the other end and no further.
  await hold(app, 'Overview', 'Activity')
  await app.mouse.move(1270, (await nav(app).boundingBox())!.y + 10, { steps: 4 })
  expect(await astray(app)).toBeLessThan(1)
  await app.screenshot({ path: info.outputPath('held-open.png') })
  await app.mouse.up()
  await still(app)
  const last = [...moved.slice(1), 'Overview']
  expect(await order(app)).toEqual(last)
  expect(await astray(app)).toBeLessThan(1)

  // A click still opens one.
  await nav(app).getByRole('link', { name: 'Notes' }).click()
  await expect.poll(hash).toBe(`${start}/notes`)
  await app.reload()
  await expect(app.locator('#snapshot')).toHaveCount(0)
  await expect.poll(() => order(app)).toEqual(last)
  await add(app, 'Blog')
  await expect.poll(() => order(app)).toEqual(last)
})

test('Shift and an arrow move the tab that has the focus', async ({ app }) => {
  await add(app, 'Shop')
  const tasks = nav(app).getByRole('link', { name: 'Tasks' })
  await tasks.focus()
  await app.keyboard.press('Shift+ArrowLeft')
  await expect.poll(async () => (await order(app)).slice(0, 3)).toEqual(['Overview', 'Tasks', 'Roadmap'])
  await expect(tasks).toBeFocused()
  await app.keyboard.press('Shift+ArrowLeft')
  await expect(tasks).toBeFocused()
  await app.keyboard.press('Shift+ArrowLeft')
  await expect.poll(async () => (await order(app)).slice(0, 3)).toEqual(['Tasks', 'Overview', 'Roadmap'])
})

test('where not all tabs fit, a dragged one never ends up out of sight, and one from More is opened and dragged to the front', async ({ app }) => {
  await add(app, 'Shop')
  await app.setViewportSize({ width: 700, height: 860 })
  const more = nav(app).getByRole('button', { name: 'More' })
  await expect(more).toBeVisible()
  await more.click()
  await app.getByRole('menuitem', { name: 'Activity' }).click()
  await expect(nav(app).getByRole('link', { name: 'Activity' })).toHaveAttribute('aria-current', 'page')
  await still(app)
  const before = await order(app)
  expect(before.at(-1)).toBe('Activity')
  await hold(app, 'Roadmap', 'Activity')
  await app.mouse.up()
  await still(app)
  expect(await order(app)).toEqual(['Overview', ...before.slice(2, -1), 'Roadmap', 'Activity'])
  await hold(app, 'Activity', 'Overview')
  await app.mouse.up()
  await still(app)
  await nav(app).getByRole('link', { name: 'Overview' }).click()
  expect((await order(app)).slice(0, 2)).toEqual(['Activity', 'Overview'])
})
