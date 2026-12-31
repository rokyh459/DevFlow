import { expect, test } from '../support/fixtures'
import { helper } from '../support/databaseHelper'

test('a database opened from a project stays in the project, with only the databases it uses', async ({ app: page }) => {
  await helper(page)
  await page.addInitScript(() => {
    const send = chrome.runtime.sendMessage.bind(chrome.runtime)
    ;(chrome.runtime as any).sendMessage = (message: any, ...rest: any[]) => {
      const op = message?.type === 'devflow:db' && message.request.op, answer = (result: unknown) => Promise.resolve({ ok: true, result })
      const names = ['shop', 'audit', 'reports', 'template1']
      if (op === 'databases') return answer({ databases: names.map(name => ({ name, size: 1, tables: 0, encoding: 'UTF8', system: name === 'template1' })) })
      if (op === 'rows') return answer({ columns: [{ name: 'id', type: 'int4' }], rows: [['7']], total: 1, approximate: false, cut: [] })
      if (op === 'structure') return answer({ columns: [{ name: 'id', type: 'int4', nullable: false, default: null, primary: true, auto: false, comment: '' }], indexes: [] })
      if (op === 'schema') return answer({ tables: [] })
      if (op === 'redis.info') return answer({ sections: {}, keys: { 0: 1 }, databases: 16, slow: [] })
      if (op === 'redis.scan') return answer({ cursor: '0', keys: [{ key: 'greeting', type: 'string', ttl: -1 }] })
      if (op === 'redis.value') return answer({ type: 'string', ttl: -1, memory: 1, encoding: null, length: 5, text: 'hello' })
      if (op === 'tables') return answer({ tables: ['orders', 'refunds'].map(name => ({ schema: 'public', name, kind: 'table', rows: 1, size: 1 })) })
      return send(message, ...rest)
    }
  })
  await page.reload()
  await page.getByRole('button', { name: 'New project' }).first().click()
  const made = page.getByRole('dialog', { name: 'New project' })
  await made.getByRole('radio', { name: /No repo yet/ }).check()
  await made.getByLabel('Name').fill('Shop')
  await made.getByRole('button', { name: 'Create project' }).click()
  const tabs = page.getByRole('navigation', { name: 'Project' }), tab = tabs.getByRole('link', { name: /^Data/ }), cards = page.getByRole('heading', { level: 3 })
  const tree = page.getByRole('navigation', { name: 'Databases' }), names = tree.locator('.dbx-list > li > .dbx-row .dbx-name')
  const pick = page.getByRole('dialog', { name: 'Data in Shop' }), choice = pick.getByRole('group', { name: 'Databases' })
  const shot = async (name: string) => { if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/inside-${name}.png` }) }
  await tab.click()
  await page.getByRole('button', { name: 'Pick from connected' }).click()
  for (const name of ['shop-db', 'shop-cache', 'shop-files']) await pick.getByRole('listitem').filter({ hasText: name }).click()
  await choice.getByRole('button', { name: 'shop', exact: true }).click()
  await pick.getByRole('button', { name: 'Save' }).click()
  await expect(cards).toHaveText(['shop', 'shop-cache', 'shop-files'])

  // One database: the project's tabs stay, and the others on its server aren't there, nor what is about the whole server.
  await page.getByRole('link', { name: 'Open shop', exact: true }).click()
  await expect(page).toHaveURL(/#\/projects\/[^/]+\/data\/[^/?]+\?db=shop$/)
  await expect(tab).toHaveAttribute('aria-current', 'page')
  await expect(names).toHaveText(['shop'])
  await expect(tree.getByText('All databases')).toHaveCount(0)
  await expect(tree.getByText(/system database/)).toHaveCount(0)
  await shot('one')
  await page.getByRole('button', { name: 'Server actions' }).click()
  await expect(page.getByRole('menuitem', { name: 'Edit connection' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: /New database|Activity/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  await expect(page.getByRole('complementary', { name: 'Sidebar' })).not.toBeInViewport()
  await shot('one-390')
  await page.setViewportSize({ width: 1280, height: 800 })

  // Its tables open there too, also after a reload, and an address that names another database opens the project's own.
  await tree.getByRole('link', { name: 'refunds' }).click()
  await expect(page).toHaveURL(/#\/projects\/.+\/data\/.+table=refunds/)
  await expect(page.getByRole('heading', { level: 2, name: 'refunds' })).toBeVisible()
  await page.reload()
  await expect(names).toHaveText(['shop'])
  await page.evaluate(() => { location.hash = location.hash.replace(/\?.*/, '?db=audit') })
  await expect(page.getByRole('heading', { level: 2, name: 'shop', exact: true })).toBeVisible()
  await expect(names).toHaveText(['shop'])

  // Back to what is connected, where a second one is chosen. One has to stay.
  await page.getByRole('navigation', { name: 'Breadcrumbs' }).getByRole('link', { name: 'Connections' }).click()
  await page.getByRole('button', { name: 'Actions for shop', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Choose databases…' }).click()
  await choice.getByRole('button', { name: 'reports' }).click()
  await pick.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('link', { name: 'Open reports' }).click()
  await expect(names).toHaveText(['shop', 'reports'])
  await tab.click()
  await page.getByRole('button', { name: 'Actions for shop', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Choose databases…' }).click()
  await choice.getByRole('button', { name: 'shop', exact: true }).click(); await choice.getByRole('button', { name: 'reports' }).click()
  await expect(pick.getByRole('button', { name: 'Save' })).toBeDisabled()
  await choice.getByRole('button', { name: 'audit' }).click()
  await pick.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('link', { name: 'Open audit' }).click()
  await expect(names).toHaveText(['audit'])

  // A cache and storage open in the project as well; the page of all databases still has all of them.
  for (const name of ['shop-cache', 'shop-files']) {
    await tab.click()
    await page.getByRole('link', { name: `Open ${name}` }).click()
    await expect(page.getByRole('heading', { level: 2, name })).toBeVisible()
    await expect(page).toHaveURL(/#\/projects\/.+\/data\//)
    if (name !== 'shop-cache') continue
    await page.getByRole('link', { name: 'greeting' }).click()
    await expect(page).toHaveURL(/#\/projects\/.+\/data\/.+key=greeting/)
    await shot('cache')
  }
  await page.getByRole('complementary', { name: 'Sidebar' }).getByText('Databases', { exact: true }).click()
  await page.getByRole('link', { name: 'Open shop-db' }).click()
  await expect(page).toHaveURL(/#\/databases\//)
  await expect(names).toHaveText(['shop', 'audit', 'reports'])
})
