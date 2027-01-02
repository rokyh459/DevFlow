import { createServer, type Server } from 'node:http'
import type { BrowserContext, Page } from '@playwright/test'
import { expect, PORT, test } from '../support/fixtures'

/** Of its own in each run, so several can go at once. */
const SHOP = PORT + 400, at = `http://127.0.0.1:${SHOP}`, page = `${at}/shop?token=s3cret`
/** Known mistakes: no lang, two pictures without a description, light text, a button in a shadow root without a name, and more for search engines. */
const html = (alt: string) => `<!doctype html><head><title>Shop</title><meta name="viewport" content="width=device-width"><link rel="canonical" href="${at}/other"></head>
  <body style="background:#fff"><main><h1>Shop</h1><h3>Hats</h3><img src="/a.png" ${alt} width="40" height="40"><img src="/b.png" ${alt} width="40" height="40">
  <p id="light" style="color:#aaa">Free delivery</p><div style="height:3000px"></div><div id="host"></div></main>
  <script>document.querySelector('#host').attachShadow({ mode: 'open' }).innerHTML = '<button style="width:44px;height:44px"></button>'</script></body>`
let server: Server, fixed = false
const cookies: unknown[] = []
test.beforeAll(async () => {
  server = createServer((req, res) => {
    const shop = req.url!.startsWith('/shop')
    if (req.method === 'HEAD' || req.url === '/robots.txt') cookies.push(req.headers.cookie)
    res.writeHead(shop ? 200 : 404, { 'Content-Type': 'text/html', ...(shop ? { 'X-Robots-Tag': 'noindex', 'Set-Cookie': 'session=1' } : {}) })
    res.end(shop ? html(fixed ? 'alt="A hat"' : '') : 'Not found')
  })
  await new Promise<void>(ok => server.listen(SHOP, ok))
})
test.afterAll(() => { server.closeAllConnections(); server.close() })

const names = (app: Page) => app.locator('.ins-row .ins-name').allTextContents()
const shots = async (app: Page, name: string) => {
  if (!process.env.SHOTS_DIR) return
  for (const theme of ['light', 'dark']) for (const width of [360, 500]) {
    await app.evaluate(t => { document.documentElement.dataset.theme = t }, theme)
    await app.setViewportSize({ width, height: 900 }); await app.waitForTimeout(400)
    await app.screenshot({ path: `${process.env.SHOTS_DIR}/check-${name}-${theme}-${width}.png` })
  }
}

/** The Check tab, for a shop with the known mistakes. */
async function open(app: Page, context: BrowserContext) {
  fixed = false
  await app.setViewportSize({ width: 500, height: 900 })
  const shop = await context.newPage()
  await shop.goto(page)
  const tab = await app.evaluate(async url => (await chrome.tabs.query({})).find(t => t.url === url)!.id!, page)
  await app.evaluate(id => { location.hash = `#/inspect?tab=${id}` }, tab)
  await app.getByRole('link', { name: 'Check' }).click()
  return { shop, tab, result: app.locator('.ins-head') }
}
const checkNow = (app: Page) => app.getByRole('button', { name: 'Check', exact: true }).click()

test('a page is checked for people and search engines, and what is wrong is shown and made into a task', async ({ app, context }) => {
  const { shop, result } = await open(app, context)
  await shots(app, 'before')
  await checkNow(app)
  await expect(result).toContainText('16 problems')
  expect((await names(app)).sort()).toEqual([
    'A shared link looks bare', 'Buttons have no name', 'Google is sent to another page', 'Google is told to leave this page out', 'Headings skip a level', 'Pictures have no description',
    'Text is too light to read', 'The page doesn’t say its language', 'The page has no description', 'The site has no robots.txt', 'The site has no sitemap',
    'Scripts can read what looks like a sign-in cookie', 'Security headers are missing',
  ].sort())
  expect(cookies.every(c => c === undefined)).toBe(true)
  await shots(app, 'list')

  const row = (name: string) => app.locator('.ins-row').filter({ hasText: name })
  await row('Buttons have no name').getByRole('button').first().click()
  await row('Buttons have no name').getByRole('button', { name: 'Show' }).click()
  await expect(shop.locator('devflow-here')).toBeAttached() // in the shadow root, far down the page
  await expect.poll(() => shop.evaluate(() => scrollY)).toBeGreaterThan(1000)
  await expect(shop.locator('devflow-here')).toHaveCount(0)
  await row('Text is too light').getByRole('button').first().click()
  await expect(row('Text is too light')).toContainText('it needs 4.5. Use #')
  await shots(app, 'open')

  await app.getByRole('checkbox', { name: 'Select Text is too light to read' }).check()
  await app.getByRole('checkbox', { name: 'Select Pictures have no description' }).check()
  await app.getByRole('toolbar', { name: 'Selected rows' }).getByRole('button', { name: 'Add task' }).click()
  await app.getByRole('dialog', { name: 'Add task' }).getByRole('button', { name: 'Add task' }).click()
  await expect(app.getByText('Task added')).toBeVisible()
})

test('a page is checked again, saved as a report, and forgotten', async ({ app, context }) => {
  const { shop, tab, result } = await open(app, context)
  // What is tested by hand is there before the first check, and stays ticked after it.
  await app.getByRole('checkbox', { name: 'Zoom to 200%' }).check()
  await checkNow(app)
  await expect(result).toContainText('16 problems')
  await expect(result).not.toContainText('fixed')
  await expect(app.getByRole('checkbox', { name: 'Zoom to 200%' })).toBeChecked()

  fixed = true
  await shop.reload()
  await app.getByRole('button', { name: 'Check again' }).click()
  await expect(result).toContainText('2 fixed · 14 left · 0 new')
  await expect(app.getByRole('checkbox', { name: 'Zoom to 200%' })).toBeChecked()

  // What is kept says what was wrong, not what the page holds, and goes with the site.
  const kept = () => app.evaluate(async () => JSON.stringify((await chrome.storage.local.get('inspect.results'))['inspect.results']))
  expect(await kept()).toContain('"access.color-contrast":1')
  expect(await kept()).not.toMatch(/s3cret|delivery/)

  await app.getByRole('button', { name: 'More', exact: true }).click()
  await app.getByRole('menuitem', { name: 'Save as doc' }).click()
  await app.getByRole('dialog', { name: 'Save as doc' }).getByRole('button', { name: 'Save as doc' }).click()
  // DevFlow's tab is this one, so the doc opens here.
  await app.getByText('Doc saved').locator('..').getByRole('button', { name: 'Open' }).click()
  await expect(app.getByText('Automatic checks find only part of the problems')).toBeVisible()
  await expect(app.locator('#main')).not.toContainText('s3cret')

  await app.evaluate(id => { location.hash = `#/inspect/check?tab=${id}` }, tab)
  await expect(result).toContainText('14 problems')
  await app.getByRole('button', { name: 'More', exact: true }).click()
  await app.getByRole('menuitem', { name: /Forget/ }).click()
  await expect.poll(kept).toBe('{}')
  // The tests' build needs this address for itself, so Chrome keeps it. Giving one back is in inspect.spec.ts.
  await expect(app.getByText('Chrome keeps the permission')).toBeVisible()
  await expect(app.getByText('Check this page')).toBeVisible()
})
