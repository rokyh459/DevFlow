import { createServer, type Server } from 'node:http'
import { expect, PORT, test } from '../support/fixtures'

/** Of its own in each run, so several can go at once. */
const SHOP = PORT + 800, at = `http://127.0.0.1:${SHOP}`
const HTML = '<!doctype html><title>Shop</title><h1>Shop</h1><button id=pay>Pay</button><script src="/app.js"></script>'
const APP = `console.error('No stock for', { password: 's3cret', id: 7 })
document.querySelector('#pay').onclick = () => {
  fetch('/api/pay?token=s3cret')
  throw new TypeError('total is undefined')
}`
let server: Server
test.beforeAll(async () => {
  server = createServer((req, res) => {
    const path = req.url!.split('?')[0], type = path === '/shop' ? 'text/html' : path === '/app.js' ? 'text/javascript' : null
    res.writeHead(type ? 200 : 500, { 'Content-Type': type ?? 'text/plain' })
    res.end(path === '/shop' ? HTML : path === '/app.js' ? APP : '')
  })
  await new Promise<void>(ok => server.listen(SHOP, ok))
})
test.afterAll(() => { server.closeAllConnections(); server.close() })

test('what breaks in a page is listed with its place, counted, and becomes a bug', async ({ app, context }) => {
  await app.setViewportSize({ width: 500, height: 900 })
  const shop = await context.newPage(), rows = app.locator('.ins-row'), row = (name: string) => rows.filter({ hasText: name })
  await shop.goto(`${at}/shop`)
  const tab = await app.evaluate(async url => (await chrome.tabs.query({})).find(t => t.url === url)!.id!, `${at}/shop`)
  await app.evaluate(id => { location.hash = `#/inspect/errors?tab=${id}` }, tab)
  const shots = async (name: string) => {
    if (!process.env.SHOTS_DIR) return
    for (const theme of ['light', 'dark']) for (const width of [360, 500]) {
      await app.evaluate(t => { document.documentElement.dataset.theme = t }, theme)
      await app.setViewportSize({ width, height: 900 }); await app.waitForTimeout(500)
      await app.screenshot({ path: `${process.env.SHOTS_DIR}/errors-${name}-${theme}-${width}.png` })
    }
  }
  await expect(app.getByText('No errors so far')).toBeVisible()
  await shots('none')
  await app.getByRole('button', { name: 'Reload the page' }).last().click()
  await expect(row('No stock for')).toBeVisible() // from before anything was clicked
  for (let i = 0; i < 3; i++) await shop.getByRole('button', { name: 'Pay' }).click()
  await expect(row('total is undefined').locator('.ins-sum')).toHaveText('3')
  await expect(row('total is undefined')).toContainText('app.js:4:9')
  await expect(row('answered 500').locator('.ins-sum')).toHaveText('3')
  await expect(rows.last()).toContainText('No stock for') // the oldest
  await expect(app.getByRole('navigation', { name: 'Inspect' }).getByRole('link', { name: /Errors/ })).toContainText('3')
  await row('total is undefined').getByRole('button').first().click()
  await expect(row('total is undefined').locator('pre')).toContainText('/app.js:4:9')
  await expect(app.locator('#main')).not.toContainText('s3cret')
  await shots('list')

  await app.getByRole('checkbox', { name: /Select .*total is undefined/ }).check()
  await app.getByRole('checkbox', { name: /Select .*answered 500/ }).check()
  await app.getByRole('button', { name: 'Add task' }).click()
  await app.getByRole('dialog', { name: 'Add task' }).getByRole('button', { name: 'Add task' }).click()
  await app.getByText('Task added').locator('..').getByRole('button', { name: 'Open' }).click()
  const task = app.locator('.win:not([inert])')
  await expect(task).toContainText('bug')
  await expect(task).toContainText('total is undefined')
  await expect(task).toContainText('(3 times)')
  await expect(task).not.toContainText('s3cret')
  await shots('task')
})
