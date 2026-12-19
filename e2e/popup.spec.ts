import { test, expect } from './fixtures'
import { seed } from './seed'

/* The toolbar popup is the app at 800×600: Home is the dashboard, the menu at the top left opens every page. */

test('the popup does the work itself: the dashboard, a task opened in place, and every page under the menu', async ({ app, github, context, extensionId }) => {
  await seed(github)
  await app.reload()
  await app.getByRole('link', { name: 'Relay', exact: true }).waitFor()
  const popup = await context.newPage()
  await popup.setViewportSize({ width: 800, height: 600 })
  await popup.goto(`chrome-extension://${extensionId}/popup-app.html`)

  // Home is the dashboard, across the whole stage.
  await expect(popup.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible()
  const page = await popup.locator('.page').boundingBox(), stage = await popup.locator('.stage').boundingBox()
  expect(page!.width).toBeGreaterThan(stage!.width - 2)

  // The menu is the sidebar: every page, and it closes when one is picked.
  const menu = popup.locator('.p-head').getByRole('button', { name: /Menu/ })
  await menu.click()
  const sidebar = popup.getByRole('complementary', { name: 'Sidebar' })
  await expect(sidebar).toBeVisible()
  await sidebar.getByRole('link', { name: 'Tasks' }).click()
  await expect(popup).toHaveURL(/#\/inbox/)
  await expect(sidebar).toBeHidden()

  // A task opens here, not in a tab.
  await popup.locator('.row-title').first().click()
  await expect(popup).toHaveURL(/task=/)

  await menu.click()
  await sidebar.getByRole('link', { name: 'Snippets' }).click()
  await expect(popup).toHaveURL(/#\/snippets/)

  // Opened again, it is where it was left: the page, and as far down it.
  await popup.goto(`chrome-extension://${extensionId}/popup-app.html#/home`)
  await popup.locator('.home-stats').waitFor()
  await popup.locator('#main').evaluate(el => { el.scrollTop = 600 })
  await popup.waitForTimeout(300)
  await popup.close()
  const again = await context.newPage()
  await again.setViewportSize({ width: 800, height: 600 })
  await again.goto(`chrome-extension://${extensionId}/popup.html`)
  const app2 = again.frameLocator('iframe')
  await expect.poll(() => app2.locator('#main').evaluate(el => [location.hash, el.scrollTop])).toEqual(['#/home', 600])
})
