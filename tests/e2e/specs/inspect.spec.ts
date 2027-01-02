import { createServer, type Server } from 'node:http'
import type { BrowserContext, Page } from '@playwright/test'
import { expect, PORT, test } from '../support/fixtures'

/** Of its own in each run, so several can go at once. */
const SHOP = PORT + 200, at = `http://127.0.0.1:${SHOP}`
/** Another host, so another site: Chrome is told of it as `localhost`. */
const STATS = `http://localhost:${SHOP}`
const HTML = `<!doctype html><title>Shop</title><h1>Orders</h1><button id=go>Load</button><button id=save>Save</button><button id=in>Sign in</button><script>
  fetch('/api/me?token=s3cret')
  document.querySelector('#go').onclick = async () => {
    for (const id of [1, 2, 3]) await fetch('/api/orders/' + id)
    await fetch('/api/me?token=s3cret'); await fetch('/api/broken')
    const x = new XMLHttpRequest(); x.open('PUT', '/api/cart'); x.send('{}')
    fetch('${STATS}/hit', { mode: 'no-cors' })
  }
  document.querySelector('#in').onclick = async () => {
    const headers = { Authorization: 'Bearer s3cret', 'Content-Type': 'application/json', 'X-Shop': '7' }
    const r = await fetch('/api/login', { method: 'POST', headers, body: JSON.stringify({ email: 'ana@shop.test', password: 's3cret' }) })
    document.title = (await r.json()).name
    await fetch(new Request('/api/whole', { method: 'POST', body: '{"whole":1}' }))
    const x = new XMLHttpRequest(); x.open('POST', '/api/old'); x.setRequestHeader('X-Old', 'yes'); x.send('a=1')
  }
  document.querySelector('#save').onclick = () => { fetch('/api/save', { method: 'POST', body: 'a' }); fetch('/api/me?token=s3cret') }
</script>`
let server: Server
test.beforeAll(async () => {
  server = createServer((req, res) => {
    const path = req.url!.split('?')[0], page = path === '/orders'
    res.writeHead(path === '/api/broken' ? 500 : 200, { 'Content-Type': page ? 'text/html' : 'application/json' })
    res.end(page ? HTML : path === '/api/login' ? '{"name":"Ana","token":"s3cret"}' : '{"ok":true}')
  })
  await new Promise<void>(ok => server.listen(SHOP, ok))
})
test.afterAll(() => { server.closeAllConnections(); server.close() })

/** Playwright can't open Chrome's own panel, so the same page is opened in a tab, for the tab of the shop. */
async function inspect(app: Page, context: BrowserContext) {
  const shop = await context.newPage()
  await shop.goto(`${at}/orders`)
  const tab = await app.evaluate(async url => (await chrome.tabs.query({})).find(t => t.url === url)!.id!, `${at}/orders`)
  await app.evaluate(id => { location.hash = `#/inspect?tab=${id}` }, tab)
  return { shop, tab }
}
const total = (app: Page) => app.locator('.ins-head h2')
const shown = (app: Page, name: string) => app.getByRole('group', { name: 'Show' }).getByRole('button', { name })
const row = (app: Page, name: string) => app.locator('.ins-row').filter({ hasText: name })
const scripts = (app: Page) => app.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).map(s => s.id))
const shots = async (page: Page, name: string) => {
  if (!process.env.SHOTS_DIR) return
  for (const theme of ['light', 'dark']) for (const width of [360, 500]) {
    await page.evaluate(t => { document.documentElement.dataset.theme = t }, theme)
    await page.setViewportSize({ width, height: 900 }); await page.waitForTimeout(500)
    await page.screenshot({ path: `${process.env.SHOTS_DIR}/inspect-${name}-${theme}-${width}.png` })
  }
}

test('the requests of a page are counted, grouped, sorted and filtered, also those from before', async ({ app, context }) => {
  await app.setViewportSize({ width: 500, height: 900 })
  const { shop, tab } = await inspect(app, context)
  // Made before anything listened: the browser itself knew of it.
  await expect(total(app)).toHaveText('1 request')
  await shop.getByRole('button', { name: 'Load' }).click()
  await expect(total(app)).toHaveText('8 requests')
  // Its styles are there: a row's name and number are side by side.
  await expect(app.locator('.ins-line').first()).toHaveCSS('display', 'flex')
  await expect(shown(app, 'Failed')).toHaveText('Failed 1')
  await expect(row(app, `127.0.0.1:${SHOP}`).locator('.ins-side strong').first()).toHaveText('7')
  await expect(row(app, `localhost:${SHOP}`).locator('.ins-side strong').first()).toHaveText('1')
  await row(app, `127.0.0.1:${SHOP}`).getByRole('button').first().click()
  await expect(app.locator('.ins-inside li').filter({ hasText: '/api/orders/:id' }).locator('strong')).toHaveText('3')
  await shots(app, 'domain')

  await app.getByRole('button', { name: 'Reload the page' }).click()
  await expect(total(app)).toHaveText('1 request')
  await shop.getByRole('button', { name: 'Load' }).click()
  await expect(total(app)).toHaveText('8 requests')
  await expect(shown(app, 'Repeated')).toHaveText('Repeated 1')
  await app.getByRole('combobox', { name: 'Group by' }).click()
  await app.getByRole('option', { name: 'By endpoint' }).click()
  await expect(app.locator('.ins-row').first()).toContainText('GET /api/orders/:id')
  await expect(row(app, 'PUT /api/cart')).toBeVisible()
  await app.getByRole('combobox', { name: 'Sort by' }).click()
  await app.getByRole('option', { name: 'Most failed' }).click()
  await expect(app.locator('.ins-row').first()).toContainText('GET /api/broken')
  await shots(app, 'endpoint')
  const show = app.getByRole('group', { name: 'Show' })
  await show.getByRole('button', { name: 'Failed' }).click()
  await expect(app.locator('.ins-row')).toHaveCount(1)
  await show.getByRole('button', { name: 'Other sites' }).click()
  await expect(app.locator('.ins-row')).toHaveText([/GET \/hit/])
  await show.getByRole('button', { name: 'All' }).click()
  await app.getByRole('searchbox', { name: 'Search requests' }).fill('cart')
  await expect(app.locator('.ins-row')).toHaveCount(1)
  await app.getByRole('button', { name: 'Clear the list' }).click()
  await expect(app.getByText('No requests yet')).toBeVisible()
  expect(await scripts(app)).toEqual(expect.arrayContaining([`devflow-inspect:page:${tab}`, `devflow-inspect:relay:${tab}`]))
})

test('one action is counted by itself, and what it asked for becomes a task without its secrets', async ({ app, context }) => {
  await app.setViewportSize({ width: 500, height: 900 })
  const { shop } = await inspect(app, context)
  await expect(total(app)).toHaveText('1 request')
  await app.getByRole('button', { name: 'Record an action' }).click()
  await expect(total(app)).toHaveText('0 requests')
  await shop.getByRole('button', { name: 'Save' }).click()
  await expect(app.getByRole('status').filter({ hasText: 'Use the page now' })).toContainText('2 requests')
  await shots(app, 'count')
  await app.getByRole('button', { name: 'Stop' }).click()
  await shop.getByRole('button', { name: 'Save' }).click()
  await expect(app.getByRole('status').filter({ hasText: 'Of what you recorded' })).toContainText('2 requests')

  await app.getByRole('checkbox', { name: `Select 127.0.0.1:${SHOP}` }).check()
  await shots(app, 'dock')
  await app.getByRole('toolbar', { name: 'Selected rows' }).getByRole('button', { name: 'Add task' }).click()
  await app.getByLabel('Title').fill('Save asks twice')
  await shots(app, 'task')
  await app.locator('.win').getByRole('button', { name: 'Add task' }).click()
  await expect(app.getByRole('toolbar', { name: 'Selected rows' })).toHaveCount(0)
  await app.getByRole('button', { name: 'Show all' }).click()
  await expect(total(app)).toHaveText('5 requests')

  await app.evaluate(() => { location.hash = '#/inbox' })
  await app.getByRole('button', { name: 'Open Save asks twice' }).click()
  const task = app.getByRole('complementary', { name: 'Task details' })
  await expect(task).toContainText(`POST ${at}/api/save answered 200`)
  await expect(task).toContainText('/api/me?token=…')
  await expect(task).not.toContainText('s3cret')
})

test('a request shows what was sent and answered, opens in the API page and becomes a note; all of them a doc', async ({ app, context }) => {
  await app.setViewportSize({ width: 500, height: 900 })
  const { shop, tab } = await inspect(app, context)
  await expect(total(app)).toHaveText('1 request')
  await shop.getByRole('button', { name: 'Sign in' }).click()
  await expect(total(app)).toHaveText('4 requests')
  await expect(shop).toHaveTitle('Ana') // the page still reads its own answer
  await app.getByRole('combobox', { name: 'Group by' }).click()
  await app.getByRole('option', { name: 'One by one' }).click()
  const open = (name: string) => app.locator('.ins-row').getByRole('button', { name }).click(), win = app.locator('.win:not([inert])')
  const sent = () => win.getByRole('button', { name: 'Sent', exact: true }).click()
  await open('POST /api/whole')
  await sent()
  await expect(win.getByRole('region', { name: 'Sent' })).toContainText('"whole": 1')
  await win.getByRole('button', { name: 'Close' }).click()
  await open('POST /api/old')
  await expect(win.getByRole('region', { name: 'Answer' })).toContainText('"ok": true')
  await expect(win.getByRole('button', { name: 'Copy the answer' })).toBeVisible()
  await sent()
  await expect(win).toContainText('X-Old')
  await win.getByRole('button', { name: 'Close' }).click()
  await open('POST /api/login')
  await expect(win.getByRole('region', { name: 'Answer' })).toContainText('"name": "Ana"')
  await expect(win).not.toContainText('s3cret')
  await sent()
  await expect(win.getByRole('region', { name: 'Sent' })).toContainText('"password": "{{password}}"')
  await expect(win).toContainText('Bearer {{token}}')
  await expect(win).not.toContainText('s3cret')
  await shots(app, 'call')

  await win.getByRole('button', { name: 'Add note' }).click()
  await app.getByRole('dialog', { name: 'Add note' }).getByRole('button', { name: 'Add note' }).click()
  await expect(app.getByText('Note added')).toBeVisible()
  await app.getByRole('button', { name: 'More', exact: true }).click()
  await app.getByRole('menuitem', { name: 'Save as doc' }).click()
  await app.getByRole('dialog', { name: 'Save as doc' }).getByRole('button', { name: 'Save as doc' }).click()
  await app.getByText('Doc saved').locator('..').getByRole('button', { name: 'Open' }).click()
  await expect(app.getByRole('heading', { name: 'Endpoints' })).toBeVisible()
  await expect(app.getByRole('table').last()).toContainText('POST /api/login')
  await shots(app, 'doc')

  // The list is still there, as it was looked at.
  await app.evaluate(id => { location.hash = `#/inspect?tab=${id}` }, tab)
  await expect(app.getByRole('combobox', { name: 'Group by' })).toContainText('One by one')
  await app.getByRole('combobox', { name: 'Group by' }).click()
  await app.getByRole('option', { name: 'By domain' }).click()
  await expect(total(app)).toHaveText('4 requests')
  await row(app, `127.0.0.1:${SHOP}`).getByRole('button').first().click()
  await app.locator('.ins-inside').getByRole('button', { name: 'POST /api/login' }).click()
  await app.locator('.ins-inside .ins-inside').getByRole('button', { name: 'POST /api/login' }).click()
  await win.getByRole('button', { name: 'Open in API' }).click()
  // The page itself needs the helper; what is opened there is in core/test/inspect-details.test.ts.
  await expect(app).toHaveURL(/#\/api\?request=new/)
})

test('a site is asked for first, and nothing is left in its pages once the panel is closed', async ({ app, context }) => {
  await app.setViewportSize({ width: 500, height: 900 })
  await app.evaluate(() => { location.hash = '#/inspect' })
  await expect(app.getByText('Open it on a page')).toBeVisible()
  await shots(app, 'how')
  // A site that isn't allowed: Chrome tells its address after a click on the page, which a test can't make.
  const other = `http://shop.localhost:${SHOP}/orders`, page = await context.newPage()
  await page.goto(other)
  await app.evaluate(async other => {
    const own = await chrome.tabs.getCurrent(), id = (await chrome.tabs.query({})).filter(t => !t.url && t.id !== own?.id).at(-1)!.id!, { get } = chrome.tabs
    chrome.tabs.get = (async (n: number) => (n === id ? { ...(await get(n)), url: other } : get(n))) as typeof chrome.tabs.get
    location.hash = `#/inspect?tab=${id}`
  }, other)
  await expect(app.getByRole('button', { name: `Allow shop.localhost:${SHOP}` })).toBeVisible()
  await shots(app, 'ask')
  expect(await scripts(app)).toEqual([])

  const { shop } = await inspect(app, context)
  await expect.poll(async () => (await scripts(app)).length).toBe(2)
  await app.reload()
  await app.close()
  await expect.poll(() => context.serviceWorkers()[0].evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).length)).toBe(0)
  await expect(shop.getByRole('heading', { name: 'Orders' })).toBeVisible()
})
