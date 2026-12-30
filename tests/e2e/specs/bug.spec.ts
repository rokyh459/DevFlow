import { createServer, type Server } from 'node:http'
import type { BrowserContext, Page } from '@playwright/test'
import { expect, test } from '../support/fixtures'

const SHOP = 4710
const HTML = `<!doctype html><title>Shop</title><h1>Orders</h1><button id=go>Pay</button><img src="/gone.png"><script>
  document.querySelector('#go').onclick = () => { console.error('Total is wrong', { total: -5 }); fetch('/api/pay?token=s3cret'); setTimeout(() => { throw new Error('Cart is empty') }) }
</script>`
let server: Server
test.beforeAll(async () => {
  server = createServer((req, res) => { const page = req.url!.split('?')[0] === '/orders'; res.writeHead(page ? 200 : req.url!.startsWith('/api') ? 500 : 404, { 'Content-Type': 'text/html' }); res.end(page ? HTML : '') })
  await new Promise<void>(ok => server.listen(SHOP, '127.0.0.1', ok))
})
test.afterAll(() => { server.closeAllConnections(); server.close() })

/** Playwright can't open Chrome's own menu: this is what Chrome tells the worker when the item is chosen. */
const choose = (context: BrowserContext, url: string) => context.serviceWorkers()[0].evaluate(async url => {
  const c = (globalThis as any).chrome, tab = (await c.tabs.query({})).find((t: any) => t.url === url)
  c.contextMenus.onClicked.dispatch({ menuItemId: 'bug', pageUrl: url, editable: false }, tab)
}, url)
const shots = async (page: Page, name: string) => {
  if (!process.env.SHOTS_DIR) return
  for (const theme of ['light', 'dark']) for (const width of [1280, 420]) {
    await page.evaluate(t => { document.documentElement.dataset.theme = t }, theme)
    await page.setViewportSize({ width, height: 1000 }); await page.waitForTimeout(400)
    await page.screenshot({ path: `${process.env.SHOTS_DIR}/bug-${name}-${theme}-${width}.png`, fullPage: true })
  }
  await page.setViewportSize({ width: 1280, height: 800 })
}

test('a bug on a page becomes a task, with what went wrong while it was recorded', async ({ app: page, context }) => {
  const url = `http://127.0.0.1:${SHOP}/orders?token=s3cret`, shop = await context.newPage()
  await shop.goto(url)
  await choose(context, url)
  await expect(page.getByRole('heading', { level: 1, name: 'Report a bug' })).toBeVisible()
  await expect(page.locator('.bug-facts')).toContainText(`http://127.0.0.1:${SHOP}/orders?token=…`)
  await expect(page.locator('.bug-facts')).toContainText('Window')
  // Chrome allows a picture only after a real click in its menu, so one is put in its place.
  await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 640; c.height = 360
    const g = c.getContext('2d')!; g.fillStyle = '#dfe7ef'; g.fillRect(0, 0, 640, 360); g.fillStyle = '#234'; g.font = '32px sans-serif'; g.fillText('Orders', 32, 64)
    const { devflow_bug: was } = await chrome.storage.session.get('devflow_bug')
    await chrome.storage.session.set({ devflow_bug: { ...(was as object), shot: c.toDataURL('image/png') } })
  })
  await expect(page.getByRole('img', { name: 'The page as it was' })).toBeVisible()
  await shots(page, 'before')

  // The page may ask our worker for nothing but this, and is told nothing while it isn't recorded.
  await page.getByRole('button', { name: 'Record the bug' }).click()
  await expect(page.getByText('Make the bug happen in the tab.')).toBeVisible()
  await expect(page.getByText('1 problem so far')).toBeVisible() // the picture that isn't there
  await shop.getByRole('button', { name: 'Pay' }).click()
  await expect(page.getByText('4 problems so far')).toBeVisible()
  if (process.env.SHOTS_DIR) await shop.screenshot({ path: `${process.env.SHOTS_DIR}/bug-bar.png` })
  await page.getByRole('button', { name: 'Stop' }).click()

  const list = page.getByRole('region', { name: 'Errors in the page' })
  await expect(list).toContainText('Console: Total is wrong {"total":-5}')
  await expect(list).toContainText('Error: Cart is empty')
  await expect(list).toContainText(`Request: GET http://127.0.0.1:${SHOP}/api/pay?token=… answered 500`)
  await expect(list).toContainText('gone.png didn’t load (img)')
  await list.getByRole('checkbox', { name: /gone\.png/ }).uncheck()
  await shots(page, 'after')
  // Stopped is stopped: the page loads without the scripts again.
  expect(await context.serviceWorkers()[0].evaluate(() => (globalThis as any).chrome.scripting.getRegisteredContentScripts())).toEqual([])

  await page.getByLabel('Title').fill('Paying fails')
  await page.getByLabel('What happened').fill('I pressed Pay and nothing came.')
  await page.getByRole('button', { name: 'Add task' }).click()
  const task = page.getByRole('complementary', { name: 'Task details' })
  await expect(task).toContainText('I pressed Pay and nothing came.')
  await expect(task).toContainText('Cart is empty')
  await expect(task).not.toContainText('gone.png')
  await expect(task.locator('img[alt="Screenshot"]')).toBeVisible()
  await expect(task).not.toContainText('s3cret')
  await page.evaluate(() => { location.hash = '#/bug' })
  await expect(page.getByText('Nothing to report yet')).toBeVisible()
})
