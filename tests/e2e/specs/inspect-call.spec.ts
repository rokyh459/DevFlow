import type { Page } from '@playwright/test'
import { expect, PORT, test } from '../support/fixtures'

const shot = async (app: Page, name: string) => {
  if (!process.env.SHOTS_DIR) return
  await app.bringToFront()
  for (const theme of ['light', 'dark']) for (const width of [360, 533, 1280]) {
    await app.setViewportSize({ width, height: 800 })
    await app.evaluate(t => { document.documentElement.dataset.theme = t }, theme)
    await app.waitForTimeout(450)
    await app.screenshot({ path: `${process.env.SHOTS_DIR}/call-${name}-${theme}-${width}.png` })
  }
}

test('a request can be searched, copied as cURL, shown as code and made as big as the app', async ({ app, context }) => {
  await app.setViewportSize({ width: 1280, height: 800 })
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const site = await context.newPage(), at = `http://127.0.0.1:${PORT}/`
  const messages = Array.from({ length: 40 }, (_, id) => ({ id, name: `Person ${id}`, message: 'Preferred language: English. '.repeat(id === 3 ? 12 : 1), read: id % 2 === 0 }))
  await site.route('**/messages?*', r => r.fulfill({ json: { status: true, data: { messages } } }))
  await site.goto(at)
  const tab = await app.evaluate(async url => (await chrome.tabs.query({})).find(t => t.url === url)!.id!, at)
  await app.evaluate(id => { location.hash = `#/inspect?tab=${id}` }, tab)
  await expect(app.getByRole('navigation', { name: 'Inspect' })).toBeVisible()
  await site.reload() // from its start, so what it asks for is heard whole
  await site.evaluate(() => fetch('/messages?per_page=40&token=s3cret', { headers: { Accept: 'application/json' } }).then(r => r.text()).then(() => {}))
  await app.bringToFront() // Chrome slows down a tab that is behind another
  await app.getByRole('combobox', { name: 'Group by' }).click()
  await app.getByRole('option', { name: 'One by one' }).click()
  await app.locator('.ins-row').getByRole('button', { name: /\/messages/ }).first().click()

  const win = app.locator('.win:not([inert])').first(), answer = win.getByRole('region', { name: 'Answer' }), clip = () => app.evaluate(() => navigator.clipboard.readText())
  await expect(answer).toContainText('"name": "Person 39"')
  await shot(app, 'answer')
  await app.setViewportSize({ width: 1280, height: 800 })
  await win.getByLabel('Find in the answer').fill('person 1')
  await expect(win.getByText('1 of 11')).toBeVisible()
  await win.getByRole('button', { name: 'The next one' }).click()
  await expect(win.getByText('2 of 11')).toBeVisible()
  await win.getByRole('button', { name: 'Copy the answer' }).click()
  await expect.poll(async () => JSON.parse(await clip()).data.messages.length).toBe(40)
  const saved = app.waitForEvent('download')
  await win.getByRole('button', { name: 'Download the answer' }).click()
  expect((await saved).suggestedFilename()).toBe('messages.json')
  const pre = answer.locator('pre'), across = () => pre.evaluate(el => el.scrollWidth > el.clientWidth)
  expect(await across()).toBe(false)
  await win.getByRole('button', { name: 'Wrap long lines' }).click()
  expect(await across()).toBe(true)

  // The app has its whole size for it, and it goes back to its own.
  const own = (await win.boundingBox())!
  await win.getByRole('button', { name: 'Full screen' }).click()
  await expect.poll(async () => { const b = (await win.boundingBox())!; return [b.x, b.y, b.width, b.height].map(Math.round) }).toEqual([8, 8, 1264, 784])
  await shot(app, 'full')
  await app.setViewportSize({ width: 1280, height: 800 })
  await win.getByRole('button', { name: 'Leave full screen' }).click()
  await expect.poll(async () => Math.round((await win.boundingBox())!.width)).toBe(Math.round(own.width))

  await win.getByRole('button', { name: 'Sent', exact: true }).click()
  await expect(win.getByRole('region', { name: 'Sent' })).toContainText('per_page')
  await shot(app, 'sent')
  await app.setViewportSize({ width: 1280, height: 800 })
  const more = async (name: string) => { await win.getByRole('button', { name: 'More for this request' }).click(); await app.getByRole('menuitem', { name }).click() }
  await more('Copy as cURL')
  await expect.poll(clip).toContain(`curl '${at}messages?per_page=40&token={{token}}'`)
  await win.getByRole('button', { name: 'More for this request' }).click()
  await expect(app.getByRole('menuitem', { name: 'Open in a new tab' })).toHaveCount(0) // its token is hidden
  await app.getByRole('menuitem', { name: 'Show as code…' }).click()
  await expect(app.getByRole('dialog', { name: 'The request as code' })).toContainText('per_page=40')
})
