import { expect, PORT, test } from '../support/fixtures'

test('the bar for ticked rows keeps the names of its buttons in a narrow panel', async ({ app, context }) => {
  await app.setViewportSize({ width: 533, height: 700 })
  const site = await context.newPage(), at = `http://127.0.0.1:${PORT}/`
  await site.goto(at)
  const tab = await app.evaluate(async url => (await chrome.tabs.query({})).find(t => t.url === url)!.id!, at)
  await app.evaluate(id => { location.hash = `#/inspect?tab=${id}` }, tab)
  await expect(app.getByRole('navigation', { name: 'Inspect' })).toBeVisible()
  await site.evaluate(() => fetch('/user').then(() => {}))
  await app.locator('.ins-row').first().getByRole('checkbox').check()
  const bar = app.getByRole('toolbar', { name: 'Selected rows' })
  for (const [width, fit] of [[1100, 'full'], [590, 'short'], [533, 'count'], [360, 'stacked'], [250, 'icons']] as const) {
    await app.setViewportSize({ width, height: 700 })
    await expect(bar).toHaveAttribute('data-fit', fit)
    for (const name of ['Copy', 'Add task', 'Add note', 'Save as doc']) {
      await expect(bar.getByText(name, { exact: true })).toBeVisible({ visible: fit !== 'icons' })
      if (fit === 'icons') await expect(bar.getByRole('button', { name })).toHaveAttribute('title', name)
    }
    expect(await bar.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)
    if (process.env.SHOTS_DIR) for (const theme of ['light', 'dark']) {
      await app.evaluate(t => { document.documentElement.dataset.theme = t }, theme); await app.waitForTimeout(400)
      const box = (await bar.boundingBox())!
      await app.screenshot({ path: `${process.env.SHOTS_DIR}/bar-${fit}-${theme}.png`, clip: { x: 0, y: box.y - 20, width, height: 700 - box.y + 20 } })
    }
  }
})
