import { expect, PORT, test } from '../support/fixtures'

test('switching tabs in Inspect keeps the header still', async ({ app, context }) => {
  const site = await context.newPage(), at = `http://127.0.0.1:${PORT}/`
  await site.goto(at)
  const tab = await app.evaluate(async url => (await chrome.tabs.query({})).find(t => t.url === url)!.id!, at)
  await app.evaluate(id => { location.hash = `#/inspect?tab=${id}` }, tab)
  const tabs = app.getByRole('navigation', { name: 'Inspect' }), head = app.locator('.page-head')
  await expect(tabs).toBeVisible()
  await head.evaluate(el => { el.dataset.same = 'yes' })
  for (const name of ['Check', 'Errors', 'Pick', 'Requests']) {
    await tabs.getByRole('link', { name }).click()
    await expect(tabs.getByRole('link', { name })).toHaveAttribute('aria-current', 'page')
    await expect(head).toHaveAttribute('data-same', 'yes') // drawn again, it would slide in again
  }
})

test('a panel opened on Inspect gets no Back from its own tabs', async ({ app, context }) => {
  const site = await context.newPage(), at = `http://127.0.0.1:${PORT}/`
  await site.goto(at)
  const tab = await app.evaluate(async url => (await chrome.tabs.query({})).find(t => t.url === url)!.id!, at)
  const panel = await context.newPage()
  await panel.goto(`${app.url().split('#')[0]}#/inspect?tab=${tab}`)
  const tabs = panel.getByRole('navigation', { name: 'Inspect' })
  const title = panel.getByRole('heading', { name: 'Inspect' })
  await expect(tabs).toBeVisible()
  const before = await title.boundingBox()
  await tabs.getByRole('link', { name: 'Check' }).click()
  await expect(tabs.getByRole('link', { name: 'Check' })).toHaveAttribute('aria-current', 'page')
  expect(await title.boundingBox()).toEqual(before)
  await expect(panel.locator('.page-back')).toHaveCount(0)
})
