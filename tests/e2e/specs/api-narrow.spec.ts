import { expect } from '../support/fixtures'
import { test } from '../support/local'
import { at, onApiPage } from '../support/apiPage'

onApiPage()

test('in the side panel the address and Send share a line, and Save stays beside the request’s name', async ({ page }) => {
  const send = page.getByRole('button', { name: 'Send', exact: true }), save = page.getByRole('button', { name: 'Save', exact: true }), address = page.getByLabel('Address')
  await address.fill(`http://${at}/orders?full=1`)
  await send.click()
  await expect(page.getByRole('region', { name: 'Answer' })).toContainText('Sign in first')
  for (const width of [360, 533]) {
    await page.setViewportSize({ width, height: 800 })
    const line = (await page.locator('.api-line').boundingBox())!, go = (await send.boundingBox())!, keep = (await save.boundingBox())!
    expect(line.height).toBeLessThan(50)
    expect(go.width).toBeLessThan(110)
    expect(keep.y + keep.height).toBeLessThanOrEqual(line.y + 1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (process.env.SHOTS_DIR) for (const theme of ['light', 'dark']) {
      await page.evaluate(t => { document.documentElement.dataset.theme = t }, theme)
      await page.waitForTimeout(400)
      await page.screenshot({ path: `${process.env.SHOTS_DIR}/apin-${theme}-${width}.png` })
    }
  }
  await save.click()
  await expect(page.getByRole('dialog', { name: 'Save request' })).toBeVisible()
  await page.keyboard.press('Escape')
  // With room for them, they are in the line itself.
  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(page.locator('.api-line').getByRole('button', { name: 'Save', exact: true })).toBeVisible()
})
