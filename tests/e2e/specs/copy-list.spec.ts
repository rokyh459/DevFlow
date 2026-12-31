import { seed } from '../support/seed'
import { expect, signIn, test } from '../support/fixtures'

test('ticked tasks are copied as a numbered list, in the order they are shown', async ({ blank: page, github, extensionId }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await seed(github)
  await signIn(page, extensionId)
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto(`chrome-extension://${extensionId}/index.html#/inbox`)
  await page.getByRole('button', { name: 'All', exact: true }).click()
  const rows = page.getByTestId('task-row'), dock = page.getByRole('toolbar', { name: 'Selected rows' })
  await rows.nth(2).getByRole('checkbox', { name: 'Select' }).check()
  await rows.nth(0).getByRole('checkbox', { name: 'Select' }).check()
  const titles = [await rows.nth(0).locator('.row-title').innerText(), await rows.nth(2).locator('.row-title').innerText()]
  await dock.getByRole('button', { name: 'Copy list' }).click()
  await expect.poll(() => page.evaluate(async () => (await navigator.clipboard.readText()).replace(/\r/g, ''))).toBe(`1. ${titles[0]}\n2. ${titles[1]}`)
  await expect(page.getByText('Copied 2 tasks as a list')).toBeVisible()
  await expect(dock).toContainText('2')
  for (const width of [1280, 800, 390]) {
    await page.setViewportSize({ width, height: 700 })
    await page.waitForTimeout(400)
    const box = (await dock.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(width)
    expect(await dock.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/copy-list-${width}.png` })
  }
})
