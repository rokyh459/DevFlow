import { test } from './fixtures'

/** Not part of the test suite: renders the sidebar for design review. SHOTS=1 OUT=<dir> npx playwright test sidebar */
const OUT = process.env.OUT ?? 'test-results/sidebar'

test('sidebar', async ({ app }) => {
  test.setTimeout(120_000)
  for (const theme of ['dark', 'light']) {
    await app.evaluate(t => localStorage.setItem('devflow-theme', t), theme)
    await app.setViewportSize({ width: 1280, height: 640 })
    await app.reload()
    await app.getByRole('heading', { level: 1, name: 'Today' }).waitFor()
    await app.waitForTimeout(600)
    await app.screenshot({ path: `${OUT}/${theme}-top.png`, clip: { x: 0, y: 0, width: 520, height: 640 } })
    await app.locator('.nav-scroll .scroll-area-inner').evaluate(el => el.scrollBy({ top: 120 }))
    await app.waitForTimeout(400)
    await app.screenshot({ path: `${OUT}/${theme}-scrolled.png`, clip: { x: 0, y: 0, width: 520, height: 640 } })
    await app.locator('.nav-scroll .scroll-area-inner').evaluate(el => el.scrollTo({ top: 0 }))
    await app.getByRole('link', { name: 'Roadmap' }).hover()
    await app.waitForTimeout(300)
    await app.screenshot({ path: `${OUT}/${theme}-hover.png`, clip: { x: 0, y: 0, width: 520, height: 640 } })
    await app.getByRole('link', { name: 'Roadmap' }).click({ button: 'right' })
    await app.waitForTimeout(400)
    await app.screenshot({ path: `${OUT}/${theme}-menu.png`, clip: { x: 0, y: 0, width: 520, height: 640 } })
    await app.keyboard.press('Escape')
    await app.getByRole('complementary', { name: 'Sidebar' }).hover()
    await app.getByRole('button', { name: 'Edit sidebar' }).click()
    await app.waitForTimeout(300)
    await app.locator('[data-edit-path="roadmap"]').hover()
    await app.screenshot({ path: `${OUT}/${theme}-edit.png`, clip: { x: 0, y: 0, width: 520, height: 640 } })
    await app.locator('[data-edit-path="roadmap"]').getByRole('button', { name: 'Hide' }).click()
    await app.getByRole('button', { name: 'New group' }).click()
    await app.keyboard.type('Focus')
    await app.locator('.nav-scroll .scroll-area-inner').evaluate(el => el.scrollTo({ top: 9999 }))
    await app.waitForTimeout(300)
    await app.screenshot({ path: `${OUT}/${theme}-edit-bottom.png`, clip: { x: 0, y: 0, width: 520, height: 640 } })
    await app.getByRole('button', { name: 'Reset' }).click()
    await app.getByRole('button', { name: 'Done' }).click()
  }
  for (const theme of ['dark', 'light']) {
    await app.evaluate(t => localStorage.setItem('devflow-theme', t), theme)
    await app.reload()
    await app.getByRole('heading', { level: 1, name: 'Today' }).waitFor()
    if (await app.getByRole('button', { name: 'Collapse sidebar' }).count()) await app.getByRole('button', { name: 'Collapse sidebar' }).click()
    await app.mouse.move(600, 300)
    await app.waitForTimeout(600)
    await app.screenshot({ path: `${OUT}/${theme}-rail.png`, clip: { x: 0, y: 0, width: 160, height: 640 } })
    await app.locator('.ws-switch').hover()
    await app.waitForTimeout(300)
    await app.screenshot({ path: `${OUT}/${theme}-rail-hover.png`, clip: { x: 0, y: 0, width: 160, height: 640 } })
  }
})
