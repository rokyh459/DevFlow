import { test } from '../support/fixtures'

/** Not part of the test suite: renders the Sandbox page in both themes for design review. SHOTS=1 OUT=<dir> npx playwright test sandbox */
const OUT = process.env.OUT ?? 'build/test-results/sandbox'

test('sandbox', async ({ app }) => {
  test.setTimeout(120_000)
  for (const theme of ['light', 'dark']) {
    await app.evaluate(t => { localStorage.setItem('devflow-theme', t); location.hash = '#/design' }, theme)
    await app.setViewportSize({ width: 1280, height: 900 })
    await app.reload()
    await app.getByRole('heading', { level: 1, name: 'Sandbox' }).waitFor()
    await app.waitForTimeout(800)
    await app.screenshot({ path: `${OUT}/${theme}-full.png`, fullPage: false })
    for (const id of ['tooltips', 'badges', 'lists', 'feedback']) {
      await app.locator(`#ds-${id}`).evaluate(el => el.scrollIntoView({ block: 'start' }))
      await app.waitForTimeout(300)
      await app.screenshot({ path: `${OUT}/${theme}-${id}.png` })
    }
    const looks = app.locator('section[aria-labelledby=ds-segmented-control]')
    await app.setViewportSize({ width: 1280, height: 1500 })
    await looks.screenshot({ path: `${OUT}/${theme}-segmented.png` })
    await app.setViewportSize({ width: 390, height: 3600 })
    await looks.screenshot({ path: `${OUT}/${theme}-segmented-390.png` })
    await app.setViewportSize({ width: 1280, height: 900 })
    await app.locator('#ds-tooltips').evaluate(el => el.scrollIntoView({ block: 'start' }))
    await app.getByRole('button', { name: 'Long text wraps' }).hover()
    await app.waitForTimeout(900)
    await app.screenshot({ path: `${OUT}/${theme}-tooltip.png`, clip: { x: 240, y: 0, width: 1040, height: 400 } })
    await app.getByRole('button', { name: 'With a shortcut' }).hover()
    await app.waitForTimeout(900)
    await app.screenshot({ path: `${OUT}/${theme}-tooltip2.png`, clip: { x: 240, y: 0, width: 1040, height: 400 } })
    // The sidebar tooltip from the bug report.
    await app.locator('.sync-pill').hover()
    await app.waitForTimeout(900)
    await app.screenshot({ path: `${OUT}/${theme}-sync-tooltip.png`, clip: { x: 0, y: 700, width: 560, height: 200 } })
  }
})
