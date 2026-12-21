import { expect, test } from './fixtures'

test('database sidebar opens the matching connection form', async ({ app: page }) => {
  await page.addInitScript(() => {
    const send = chrome.runtime.sendMessage.bind(chrome.runtime)
    ;(chrome.runtime as any).sendMessage = (message: any, ...rest: any[]) =>
      message.type === 'devflow:db' ? Promise.resolve({ ok: true, result: { version: '0.4.0', engines: ['mysql', 'postgres', 'sqlite', 'mongodb'], servers: [] } }) : send(message, ...rest)
  })
  await page.reload()
  const nav = page.getByRole('complementary', { name: 'Sidebar' })
  await expect(nav.getByText('Database', { exact: true })).toBeVisible()
  for (const engine of ['MySQL', 'PostgreSQL', 'MongoDB', 'SQLite']) {
    await nav.getByText(engine, { exact: true }).click()
    await expect(page.getByRole('heading', { name: engine, exact: true })).toBeVisible()
  }
  await page.getByRole('button', { name: 'Open file' }).first().click()
  await expect(page.getByRole('textbox', { name: 'SQLite file' })).toBeVisible()
  if (process.env.DB_SHOTS) {
    for (const theme of ['dark', 'light']) {
      await page.setViewportSize({ width: 1280, height: 800 })
      await page.evaluate(t => localStorage.setItem('devflow-theme', t), theme)
      await page.reload()
      await nav.getByText('SQLite', { exact: true }).scrollIntoViewIfNeeded()
      await page.getByRole('button', { name: 'Open file' }).first().click()
      for (const width of [1280, 390]) {
        await page.setViewportSize({ width, height: 800 })
        await page.waitForTimeout(500)
        await page.screenshot({ path: 'test-results/db-' + theme + width + '.png' })
      }
    }
  }
})
