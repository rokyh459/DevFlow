import { createServer, type Server } from 'node:http'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { fakeNpm } from '../../../packages/devflow-chrome-mcp/test/fakes/lighthouse.js'
import { expect, PORT } from '../support/fixtures'
import { test } from '../support/local'

/** The real helper, with a Lighthouse that is made up: it gives a real result that was kept, at once. */
const SHOP = PORT + 500, at = `http://127.0.0.1:${SHOP}`
let server: Server
test.beforeAll(async () => {
  server = createServer((req, res) => {
    const map = req.url === '/sitemap.xml'
    res.writeHead(200, { 'Content-Type': map ? 'text/xml' : 'text/html' })
    if (map) return res.end(`<urlset>${['/', '/fast', '/down'].map(p => `<url><loc>${at}${p}</loc></url>`).join('')}</urlset>`)
    res.end('<!doctype html><title>Shop</title><h1>Shop</h1><img src="/hat.png" style="margin-top:2000px">')
  })
  await new Promise<void>(ok => server.listen(SHOP, ok))
})
test.afterAll(() => { server.closeAllConnections(); server.close() })

const shots = async (app: Page, name: string) => {
  if (!process.env.SHOTS_DIR) return
  for (const theme of ['light', 'dark']) for (const width of [360, 533, 1280]) {
    await app.evaluate(t => { document.documentElement.dataset.theme = t }, theme)
    await app.setViewportSize({ width, height: 1000 }); await app.waitForTimeout(400)
    await app.screenshot({ path: join(process.env.SHOTS_DIR, `lighthouse-${name}-${theme}-${width}.png`) })
  }
  await app.setViewportSize({ width: 533, height: 1000 })
}
const button = (app: Page, name: string) => app.getByRole('button', { name, exact: true })

/** The Lighthouse tab beside one page of the shop. */
async function open(app: Page, path = '/') {
  await app.setViewportSize({ width: 533, height: 1000 })
  const shop = await app.context().newPage()
  await shop.goto(at + path)
  const tab = await app.evaluate(async url => (await chrome.tabs.query({})).find(t => t.url === url)!.id!, at + path)
  // The work is done elsewhere: a page behind another is slowed down by Chrome.
  await app.bringToFront()
  await app.evaluate(id => { location.hash = `#/inspect/lighthouse?tab=${id}` }, tab)
  return shop
}
async function get(app: Page, home: string) {
  fakeNpm(join(home, 'bin'))
  await app.getByRole('button', { name: /^Get Lighthouse/ }).click()
  await expect(app.getByText('Run Lighthouse on this page')).toBeVisible()
}

test('Lighthouse is fetched, looks at the page, and what it finds becomes a task', async ({ page: app, home }) => {
  const shop = await open(app)
  fakeNpm(join(home, 'bin'), { fails: 'npm error code ENOTFOUND\n' })
  await app.getByRole('button', { name: /^Get Lighthouse/ }).click()
  await expect(app.getByRole('alert')).toContainText('couldn’t reach the internet')
  await shots(app, 'get')
  await get(app, home)
  await shots(app, 'before')
  await button(app, 'Run').click()
  await expect(app.getByRole('status').filter({ hasText: 'Loading the page' })).toBeVisible()
  await expect(button(app, 'Performance: 91')).toBeVisible()
  await shots(app, 'result')

  const row = (name: string) => app.locator('.ins-row').filter({ hasText: name })
  await expect(app.locator('.ins-row .ins-name').first()).toHaveText('Render-blocking requests')
  await expect(row('Render-blocking requests')).toContainText('Performance · Saves 1.8 s')
  await button(app, 'Largest paint 2.5 s').click()
  await expect(app.getByText('When the biggest text or picture shows.')).toBeVisible()
  await button(app, 'Accessibility: 38').click()
  await expect(row('Render-blocking requests')).toHaveCount(0)
  await row('Image elements do not have').getByRole('button').first().click()
  await shots(app, 'open')
  await row('Image elements do not have').getByRole('button', { name: 'Show' }).click()
  await expect.poll(() => shop.evaluate(() => scrollY)).toBeGreaterThan(500)
  await app.bringToFront()

  await app.getByRole('checkbox', { name: 'Select Image elements do not have' }).check()
  await app.getByRole('toolbar', { name: 'Selected rows' }).getByRole('button', { name: 'Add task' }).click()
  await app.getByRole('dialog', { name: 'Add task' }).getByRole('button', { name: 'Add task' }).click()
  await expect(app.getByText('Task added')).toBeVisible()
})

test('a run is stopped, one that fails says so, and a page that needs a sign-in too', async ({ page: app, home }) => {
  const shop = await open(app, '/slow')
  await get(app, home)
  await button(app, 'Run').click()
  await button(app, 'Cancel').click()
  await expect(app.getByText('Run Lighthouse on this page')).toBeVisible()
  await shop.goto(`${at}/down`)
  await app.bringToFront()
  await button(app, 'Run').click()
  await expect(app.getByRole('alert')).toContainText('The page didn’t open')
  await shop.goto(`${at}/private`)
  await app.bringToFront()
  await button(app, 'Run').click()
  await expect(app.getByText('It was sent to /login')).toBeVisible()
  await shots(app, 'signin')

  await button(app, 'More').click()
  const [file] = await Promise.all([app.waitForEvent('download'), app.getByRole('menuitem', { name: 'Save Lighthouse’s report' }).click()])
  expect(file.suggestedFilename()).toMatch(/^Lighthouse 127\.0\.0\.1.*\.html$/)
  await app.getByRole('button', { name: 'Computer' }).click()
  await button(app, 'More').click()
  await app.getByRole('menuitem', { name: 'Run three times' }).click()
  await expect(app.getByText(/Run [123] of 3/)).toBeVisible()
  await expect(button(app, 'Performance: 97')).toBeVisible()
})

test('the runs of a page are kept: what was fixed, how it went, and an earlier one', async ({ page: app, home }) => {
  await open(app, '/better')
  await get(app, home)
  await button(app, 'Run').click()
  await expect(button(app, 'Performance: 91')).toBeVisible()
  await expect(app.getByRole('region', { name: 'History' })).toHaveCount(0)
  // The second run of this address is a better page.
  await button(app, 'Run again').click()
  await expect(button(app, 'Performance: 99')).toBeVisible()
  await expect(button(app, 'Performance: 99')).toContainText('▲ 8')
  await button(app, '1 problem fixed').click()
  await expect(app.locator('.lh-changed')).toContainText('Document does not have a meta description')
  const history = app.getByRole('region', { name: 'History' })
  await history.getByRole('button').click()
  await shots(app, 'history')
  await history.getByRole('link').last().click()
  await expect(button(app, 'Performance: 91')).toBeVisible()
  await expect(app.getByText('An earlier run.')).toBeVisible()
  await app.getByRole('link', { name: 'Show the latest' }).click()
  await expect(button(app, 'Performance: 99')).toBeVisible()
})

test('several pages of the sitemap are run into one table', async ({ page: app, home }) => {
  await open(app)
  await get(app, home)
  await button(app, 'More').click()
  await app.getByRole('menuitem', { name: 'Several pages' }).click()
  await button(app, 'Choose pages').click()
  const form = app.getByRole('dialog', { name: 'Check several pages' })
  await expect(form.getByLabel('Addresses')).toHaveValue(`${at}/\n${at}/fast\n${at}/down`)
  await form.getByLabel('Addresses').fill(`${at}/\n${at}/fast\n${at}/down\nhello`)
  await form.getByRole('button', { name: 'Run' }).click()
  await expect(form).toContainText('Not an address: hello')
  await form.getByLabel('Addresses').fill(`${at}/\n${at}/fast\n${at}/down`)
  await form.getByRole('button', { name: 'Run' }).click()
  const rows = app.locator('.lh-pages tbody tr'), first = () => rows.locator('td:first-child > :first-child').allTextContents()
  await expect(rows.nth(2)).toContainText('The page didn’t open')
  await expect(rows.nth(1)).toContainText('99')
  await button(app, 'Performance').click()
  expect(await first()).toEqual(['/', '/fast', '/down'])
  await button(app, 'Performance').click()
  expect(await first()).toEqual(['/fast', '/', '/down'])
  await shots(app, 'pages')
  await app.getByRole('link', { name: '/fast' }).click()
  await expect(app.getByText(`${at}/fast`)).toBeVisible()
  await expect(button(app, 'Performance: 99')).toBeVisible()
  // It isn't the page in the tab, so nothing of it can be shown there.
  await app.locator('.ins-row').filter({ hasText: 'Image elements do not have' }).getByRole('button').first().click()
  await expect(app.getByRole('button', { name: 'Copy', exact: true })).toBeVisible()
  await expect(app.getByRole('button', { name: 'Show', exact: true })).toHaveCount(0)
})
