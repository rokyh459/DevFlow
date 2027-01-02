import { createServer, type Server } from 'node:http'
import { expect, PORT, test } from '../support/fixtures'

/** Of its own in each run, so several can go at once. */
const SHOP = PORT + 1000, at = `http://127.0.0.1:${SHOP}/shop?token=s3cret`
const HTML = `<!doctype html><title>Shop</title><style>body{margin:0;background:#fff;font:16px Arial}#bar{display:flex;gap:12px;padding:20px}
  .pay{box-sizing:border-box;width:120px;height:44px;padding:8px 16px;border:0;border-radius:8px;background:rgb(119 119 119);color:#ccc;font:14px Arial}</style>
  <div id="bar"><button class="pay" onclick="document.title='Paid'">Pay now</button></div><div id="host"></div>
  <script>document.querySelector('#host').attachShadow({ mode: 'open' }).innerHTML = '<button style="width:60px;height:44px"></button>'</script>`
let server: Server
test.beforeAll(async () => {
  server = createServer((_, res) => { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(HTML) })
  await new Promise<void>(ok => server.listen(SHOP, ok))
})
test.afterAll(() => { server.closeAllConnections(); server.close() })

test('something on a page is picked: its size and colours, its CSS as a snippet, and a task with its picture', async ({ app, context }) => {
  await app.setViewportSize({ width: 500, height: 900 })
  const shop = await context.newPage(), fact = (name: string) => app.locator('.ins-picked div').filter({ hasText: name }).locator('dd')
  await shop.goto(at)
  const tab = await app.evaluate(async url => (await chrome.tabs.query({})).find(t => t.url === url)!.id!, at)
  await app.evaluate(id => { location.hash = `#/inspect/pick?tab=${id}` }, tab)
  const shots = async (name: string) => {
    if (!process.env.SHOTS_DIR) return
    for (const theme of ['light', 'dark']) for (const width of [360, 500]) {
      await app.evaluate(t => { document.documentElement.dataset.theme = t }, theme)
      await app.setViewportSize({ width, height: 900 }); await app.waitForTimeout(500)
      await app.screenshot({ path: `${process.env.SHOTS_DIR}/pick-${name}-${theme}-${width}.png` })
    }
  }
  await shots('none')
  // Stopped with Escape, and nothing is left in the page.
  await app.getByRole('button', { name: 'Pick', exact: true }).click()
  await expect(shop.locator('devflow-pick')).toBeAttached()
  await shop.keyboard.press('Escape')
  await expect(app.getByText('Pick something on the page')).toBeVisible()
  await expect(shop.locator('devflow-pick')).toHaveCount(0)

  // Chrome allows a picture only after a real click on DevFlow's icon or menu: first there is none, then one is put in its place.
  await app.evaluate(() => { chrome.tabs.captureVisibleTab = (() => Promise.reject(new Error('Not allowed'))) as never })
  await app.getByRole('button', { name: 'Pick', exact: true }).click()
  await expect(shop.locator('devflow-pick')).toBeAttached()
  await shop.getByRole('button', { name: 'Pay now' }).click()
  await expect(app.getByText('No picture.')).toBeVisible()
  await expect(shop).toHaveTitle('Shop') // the page never heard of the click
  await expect(fact('Size')).toHaveText('120 × 44')
  await expect(fact('Padding')).toHaveText('8 16')
  await expect(fact('Font')).toHaveText('Arial, 14px, 400')
  await expect(fact('Text')).toHaveText('#cccccc')
  await expect(fact('Background')).toHaveText('#777777')
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await app.getByRole('button', { name: 'Copy', exact: true }).click()
  await expect(app.getByText('Copied', { exact: true })).toBeVisible()
  expect(await app.evaluate(() => navigator.clipboard.readText())).toContain('Size: `120 × 44`')
  await expect(fact('Contrast')).toContainText('Needs 4.5')
  await expect(fact('Screen readers')).toHaveText('Pay now, button')
  await expect(app.locator('.ins-code pre')).toContainText('border-radius: 8px;')
  await expect(app.locator('.ins-code pre')).not.toContainText('auto')

  await app.getByRole('button', { name: 'Save CSS' }).click()
  await app.getByRole('dialog', { name: 'Save CSS' }).getByRole('button', { name: 'Save CSS' }).click()
  await expect(app.getByText('CSS saved')).toBeVisible()

  await app.getByRole('button', { name: 'Pick its parent' }).click()
  await expect(app.locator('.ins-head h2')).toHaveText('div#bar')
  await expect(app.locator('.ins-code pre')).toContainText('gap: 12px;')

  const view = await shop.evaluate(() => [innerWidth, innerHeight])
  await app.evaluate(([w, h]) => {
    const c = document.createElement('canvas'), g = c.getContext('2d')!; c.width = w; c.height = h
    g.fillStyle = '#dfe7ef'; g.fillRect(0, 0, w, h); g.fillStyle = '#777'; g.fillRect(20, 20, 120, 44)
    chrome.tabs.captureVisibleTab = (() => Promise.resolve(c.toDataURL('image/png'))) as never
  }, view)
  await app.getByRole('button', { name: 'Pick', exact: true }).click()
  await expect(shop.locator('devflow-pick')).toBeAttached()
  await shop.getByRole('button', { name: 'Pay now' }).click()
  const picture = app.locator('.ins-shot img')
  await expect(picture).toBeVisible()
  // The button with 20 to 24 pixels around it, as it is near the corner.
  expect(await picture.evaluate((i: HTMLImageElement) => [i.naturalWidth, i.naturalHeight])).toEqual([164, 88])
  await shots('button')
  await app.getByRole('button', { name: 'Add task' }).click()
  await app.getByRole('dialog', { name: 'Add task' }).getByRole('button', { name: 'Add task' }).click()
  await app.getByText('Task added').locator('..').getByRole('button', { name: 'Open' }).click()
  const task = app.locator('.win:not([inert])')
  await expect(task.getByRole('img', { name: 'Picture' })).toBeVisible()
  await expect(task).toContainText('Size: 120 × 44')
  await expect(task).not.toContainText('s3cret')
  await shots('task')

  // In a shadow root, and without a name.
  await app.evaluate(id => { location.hash = `#/inspect/pick?tab=${id}` }, tab)
  await app.getByRole('button', { name: 'Pick', exact: true }).click()
  await expect(shop.locator('devflow-pick')).toBeAttached()
  await shop.locator('#host button').click()
  await expect(fact('Screen readers')).toHaveText('No name')
  await app.getByRole('button', { name: 'Show', exact: true }).click()
  await expect(shop.locator('devflow-here')).toHaveCSS('width', '60px')
})
