import { expect, test } from '../support/fixtures'

test('a page has its views at the right, and under the title where there is no room', async ({ app }) => {
  const title = app.locator('.page-head h1'), views = app.locator('.page-views'), head = app.locator('.page-head')
  const box = async (of: typeof title) => (await of.boundingBox())!
  await app.setViewportSize({ width: 1280, height: 800 })
  await app.evaluate(() => { location.hash = '#/routine' })
  await expect(app.getByRole('group', { name: 'Show a' })).toBeVisible()
  const wide = { title: await box(title), views: await box(views), head: await box(head) }
  expect(wide.views.x - (wide.title.x + wide.title.width)).toBeGreaterThan(100)
  expect(wide.head.x + wide.head.width - (wide.views.x + wide.views.width)).toBeLessThan(260)
  await app.setViewportSize({ width: 390, height: 800 })
  await expect.poll(async () => (await box(views)).y - ((await box(title)).y + (await box(title)).height)).toBeGreaterThan(-1)
})
