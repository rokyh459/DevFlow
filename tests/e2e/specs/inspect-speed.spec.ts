import { createServer, type Server } from 'node:http'
import { expect, PORT, test } from '../support/fixtures'

/** Of its own in each run, so several can go at once. */
const SHOP = PORT + 600, at = `http://127.0.0.1:${SHOP}`
const LINKS = ['/ok', '/gone', '/gone#again', '/moved', '/private', '/logout', '/r?token=s3cret', 'https://elsewhere.test/'].map(l => `<a href="${l}">${l}</a>`).join(' ')
const html = (gone: boolean) => `<!doctype html><html lang="en"><head><title>Shop</title><meta name="viewport" content="width=device-width"><script src="/slow.js"></script></head>
  <body style="background:#fff;color:#000"><main><h1>Shop</h1>${gone ? LINKS : LINKS.replaceAll('/gone', '/ok')}<img id="hat" src="/hat.png" alt="A hat" width="40" height="40"></main></body></html>`
/** A real one, one pixel large: Chrome stops loading what isn't a picture. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
let server: Server, gone = true
const asked: string[] = []
test.beforeAll(async () => {
  server = createServer((req, res) => {
    const path = req.url!.split('?')[0]
    if (req.method === 'HEAD') asked.push(req.url!)
    const answer = (status: number, type: string, body: string | Buffer = '', more = {}) => { res.writeHead(status, { 'Content-Type': type, ...more }); res.end(body) }
    if (path === '/shop') return answer(200, 'text/html', html(gone), { 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Set-Cookie': ['PHPSESSID=s3cret', 'theme=dark'] })
    // It holds up the first paint for longer than is good.
    if (path === '/slow.js') return void setTimeout(() => answer(200, 'text/javascript'), 2200)
    if (path === '/hat.png') return answer(200, 'image/png', Buffer.concat([PNG, Buffer.alloc(700_000 - PNG.length)]))
    if (path === '/moved') return answer(302, 'text/html', '', { Location: '/ok' })
    answer(path === '/ok' ? 200 : path === '/private' ? 401 : 404, 'text/html')
  })
  await new Promise<void>(ok => server.listen(SHOP, ok))
})
test.afterAll(() => { server.closeAllConnections(); server.close() })

test('a check measures speed, looks at safety, and tries the links when asked', async ({ app, context }) => {
  await app.setViewportSize({ width: 500, height: 900 })
  const shop = await context.newPage()
  await shop.goto(`${at}/shop`)
  const tab = await app.evaluate(async url => (await chrome.tabs.query({})).find(t => t.url === url)!.id!, `${at}/shop`)
  await app.evaluate(id => { location.hash = `#/inspect/check?tab=${id}` }, tab)
  await app.getByRole('button', { name: 'Check', exact: true }).click()
  const row = (name: string) => app.locator('.ins-row').filter({ hasText: name }), only = (name: RegExp) => app.getByRole('radio', { name }).or(app.getByRole('button', { name })).first().click()
  const shots = async (name: string) => {
    if (!process.env.SHOTS_DIR) return
    for (const theme of ['light', 'dark']) for (const width of [360, 500]) {
      await app.evaluate(t => { document.documentElement.dataset.theme = t }, theme)
      await app.setViewportSize({ width, height: 900 }); await app.waitForTimeout(400)
      await app.screenshot({ path: `${process.env.SHOTS_DIR}/speed-${name}-${theme}-${width}.png` })
    }
  }

  await expect(app.locator('.ins-result')).toContainText('problems')
  await only(/^Speed/)
  await expect(app.locator('.ins-totals div').filter({ hasText: 'First paint' })).toHaveAttribute('data-tone', /amber|red/)
  await row('Nothing is shown for too long').getByRole('button').first().click()
  await expect(row('Nothing is shown for too long')).toContainText('/slow.js')
  await row('Pictures are heavy').getByRole('button').first().click()
  await expect(row('Pictures are heavy')).toContainText('700 KB')
  await shots('speed')

  await only(/^Safety/)
  await row('sign-in cookie').getByRole('button').first().click()
  await expect(row('sign-in cookie')).toContainText('PHPSESSID')
  await expect(row('sign-in cookie')).not.toContainText('theme')
  await row('Security headers').getByRole('button').first().click()
  await expect(row('Security headers').locator('.ins-places li')).toHaveText([/Content-Security-Policy/])
  await expect(app.locator('#main')).not.toContainText('s3cret')
  await shots('safety')

  await only(/^SEO/)
  asked.length = 0
  await app.getByRole('button', { name: 'Check links' }).click()
  await expect(app.locator('.ins-links')).toContainText('4 links · 1 broken')
  // Nothing that may do something was asked for, and nothing twice.
  expect(asked.sort()).toEqual(['/gone', '/moved', '/ok', '/private'])
  await row('Links lead nowhere').getByRole('button').first().click()
  await expect(row('Links lead nowhere')).toContainText('404: /gone')
  await shots('links')

  gone = false
  await shop.reload()
  await app.getByRole('button', { name: 'Check again' }).click()
  await expect(app.locator('.ins-links')).toContainText('3 links · 0 broken')
  await expect(app.locator('.ins-result')).toContainText(/[1-9]\d* fixed/)
})
