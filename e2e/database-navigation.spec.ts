import { expect, test } from './fixtures'

test('database sidebar opens the matching connection form', async ({ app: page }) => {
  await page.addInitScript(() => {
    const send = chrome.runtime.sendMessage.bind(chrome.runtime)
    const choices = ['C:/data/প্রজেক্ট demo.sqlite', null, 'C:/data/new.db']
    ;(chrome.runtime as any).sendMessage = (message: any, ...rest: any[]) =>
      message.type === 'devflow:db' ? Promise.resolve({ ok: true, result: message.request.op === 'pickSqliteFile'
        ? { path: choices.shift() } : { version: '0.4.1', engines: ['mysql', 'postgres', 'sqlite', 'mongodb'], servers: [] } }) : send(message, ...rest)
  })
  await page.reload()
  const nav = page.getByRole('complementary', { name: 'Sidebar' })
  await expect(nav.getByText('Database', { exact: true })).toBeVisible()
  for (const engine of ['MySQL', 'PostgreSQL', 'MongoDB', 'SQLite']) {
    await nav.getByText(engine, { exact: true }).click()
    await expect(page.getByRole('heading', { name: engine, exact: true })).toBeVisible()
  }
  await page.getByRole('button', { name: 'Open file' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Open SQLite file' })
  const open = dialog.getByRole('button', { name: 'Open file' })
  await expect(open).toBeDisabled()
  await dialog.getByRole('button', { name: 'Select file' }).click()
  await expect(dialog.getByText('প্রজেক্ট demo.sqlite')).toBeVisible()
  await expect(open).toBeEnabled()
  const change = dialog.getByRole('button', { name: 'Change file' })
  await change.click()
  await expect(dialog.getByText('প্রজেক্ট demo.sqlite')).toBeVisible()
  await change.click()
  await expect(dialog.getByText('new.db')).toBeVisible()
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
