import { mkdirSync } from 'node:fs'
import { expect, test } from '../support/fixtures'
import { helper } from '../support/databaseHelper'

test('a project holds the connections it uses, picked from what is there or connected new', async ({ app: page }) => {
  const shoot = async (name: string) => {
    const dir = process.env.OUT; if (!dir) return
    mkdirSync(dir, { recursive: true })
    for (const scheme of ['dark', 'light'] as const) for (const width of [1280, 390]) {
      await page.emulateMedia({ colorScheme: scheme }); await page.setViewportSize({ width, height: 800 }); await page.waitForTimeout(500)
      await page.screenshot({ path: `${dir}/data-${name}-${scheme}-${width}.png` })
    }
    await page.setViewportSize({ width: 1280, height: 800 }); await page.waitForTimeout(300)
  }
  await helper(page)
  await page.getByRole('button', { name: 'New project' }).first().click()
  const made = page.getByRole('dialog', { name: 'New project' })
  await made.getByRole('radio', { name: /No repo yet/ }).check()
  await made.getByLabel('Name').fill('Shop')
  await made.getByRole('button', { name: 'Create project' }).click()
  const tab = page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: /^Data/ }), cards = page.getByRole('heading', { level: 3 })
  await tab.click()
  await expect(page.getByText('No data in this project yet')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Pick from connected' })).toBeVisible()
  await page.setViewportSize({ width: 390, height: 800 })
  await expect.poll(() => page.locator('.empty').evaluate(el => [...el.querySelectorAll('button')].every(b => b.getBoundingClientRect().right <= el.getBoundingClientRect().right))).toBe(true)
  await page.setViewportSize({ width: 1280, height: 800 })
  await shoot('empty')

  // Picked from what the scan connected.
  await page.getByRole('button', { name: 'Pick from connected' }).click()
  const pick = page.getByRole('dialog', { name: 'Data in Shop' })
  await expect(pick.getByRole('checkbox')).toHaveCount(3)
  await expect(pick.getByRole('button', { name: 'Save' })).toBeDisabled()
  for (const name of ['shop-db', 'shop-files']) await pick.getByRole('listitem').filter({ hasText: name }).click()
  await shoot('pick')
  await pick.getByRole('button', { name: 'Save' }).click()
  await expect(pick).toHaveCount(0)
  // The only database on the server is chosen by itself.
  await expect(cards).toHaveText(['shop', 'shop-files'])
  await expect(tab).toContainText('2')

  // Connected new: it is in the project at once.
  await page.getByRole('button', { name: 'Connect new' }).click()
  await page.getByRole('menuitem', { name: 'Cache' }).click()
  const form = page.getByRole('dialog', { name: 'Add a cache' })
  await form.getByRole('button', { name: 'Options' }).click(); await form.getByLabel('Name').fill('sessions'); await form.getByLabel('Host').fill('cache.example.com')
  await form.getByRole('button', { name: 'Connect' }).click()
  await expect(cards).toHaveText(['shop', 'sessions', 'shop-files'])
  await shoot('full')

  // Taken out, the connection stays; from its own page it goes back in. All of it is there after a reload.
  await page.getByRole('button', { name: 'Actions for shop', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Take out of project' }).click()
  await expect(cards).toHaveText(['sessions', 'shop-files'])
  await page.getByRole('complementary', { name: 'Sidebar' }).getByText('Databases', { exact: true }).click()
  await page.getByRole('button', { name: 'Actions for shop-db' }).click()
  await page.getByRole('menuitem', { name: 'Projects…' }).click()
  const projects = page.getByRole('dialog', { name: 'Projects with shop-db' })
  await projects.getByRole('listitem').filter({ hasText: 'Shop' }).click(); await projects.getByRole('button', { name: 'Save' }).click()
  await expect(page.locator('.db-card .db-source')).toContainText('Shop')
  await shoot('card')
  await page.goBack(); await page.reload()
  await expect(cards).toHaveText(['shop-db', 'sessions', 'shop-files'])
  // Put in from there, nothing says which database: it asks, on its card and at its address, and never shows the whole server.
  await expect(page.locator('.db-card').first()).toContainText('Choose a database')
  const id = await page.evaluate(async () => ((await chrome.storage.local.get('devflow_db_servers')).devflow_db_servers as any[]).find(s => s.engine === 'postgres').id)
  await page.evaluate(id => { location.hash = `${location.hash}/${id}` }, id)
  await expect(page.getByText('Which database does this project use?')).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Databases' })).toHaveCount(0)
  await page.getByRole('link', { name: 'All connections' }).click()
  await page.getByRole('button', { name: 'Choose a database of shop-db' }).click()
  await pick.getByRole('button', { name: 'Save' }).click()
  await expect(cards).toHaveText(['shop', 'sessions', 'shop-files'])
  await page.getByRole('link', { name: 'Open shop', exact: true }).click()
  await expect(page).toHaveURL(/#\/projects\/[^/]+\/data\/[^/?]+\?db=shop$/)
})

test('a project can use single databases of a server, each a card that opens it', async ({ app: page }) => {
  await helper(page)
  await page.addInitScript(() => {
    const send = chrome.runtime.sendMessage.bind(chrome.runtime)
    ;(chrome.runtime as any).sendMessage = (message: any, ...rest: any[]) => {
      const op = message?.type === 'devflow:db' && message.request.op
      if (op === 'databases') return Promise.resolve({ ok: true, result: { databases: ['shop', 'audit', 'reports', 'template1'].map(name => ({ name, size: 1, tables: 0, encoding: 'UTF8', system: name === 'template1' })) } })
      if (op === 'tables') return Promise.resolve({ ok: true, result: { tables: [{ schema: 'public', name: 'orders', kind: 'table', rows: 1, size: 1 }] } })
      return send(message, ...rest)
    }
  })
  await page.reload()
  await page.getByRole('button', { name: 'New project' }).first().click()
  const made = page.getByRole('dialog', { name: 'New project' })
  await made.getByRole('radio', { name: /No repo yet/ }).check()
  await made.getByLabel('Name').fill('Shop')
  await made.getByRole('button', { name: 'Create project' }).click()
  const tab = page.getByRole('navigation', { name: 'Project' }).getByRole('link', { name: /^Data/ }), cards = page.getByRole('heading', { level: 3 })
  await tab.click()
  await page.getByRole('button', { name: 'Pick from connected' }).click()
  const pick = page.getByRole('dialog', { name: 'Data in Shop' }), databases = pick.getByRole('group', { name: 'Databases' }), chosen = databases.locator('[aria-pressed=true]')
  await expect(databases).toHaveCount(0)
  await pick.getByRole('listitem').filter({ hasText: 'shop-db' }).click()
  await expect(databases).toBeVisible()
  await expect(chosen).toHaveCount(0)
  await expect(pick.getByRole('button', { name: 'Save' })).toBeDisabled()
  const shoot = async (name: string) => {
    if (!process.env.OUT) return
    mkdirSync(process.env.OUT, { recursive: true })
    for (const scheme of ['dark', 'light'] as const) for (const width of [1280, 390]) {
      await page.emulateMedia({ colorScheme: scheme }); await page.setViewportSize({ width, height: 800 }); await page.waitForTimeout(500)
      await page.screenshot({ path: `${process.env.OUT}/one-${name}-${scheme}-${width}.png` })
    }
    await page.setViewportSize({ width: 1280, height: 800 }); await page.waitForTimeout(300)
  }
  await expect(databases.getByRole('button')).toHaveText(['shop', 'audit', 'reports'])
  await databases.getByRole('button', { name: 'shop' }).click(); await databases.getByRole('button', { name: 'audit' }).click()
  await expect(chosen).toHaveText(['shop', 'audit'])
  await shoot('pick')
  await pick.getByRole('button', { name: 'Save' }).click()
  await expect(cards).toHaveText(['shop', 'audit'])
  await expect(tab).toContainText('2')
  await expect(page.locator('.db-card').first()).toContainText('1 table')
  await shoot('cards')

  // One is taken out, and the menu chooses again.
  await page.getByRole('button', { name: 'Actions for audit' }).click()
  await page.getByRole('menuitem', { name: 'Take out of project' }).click()
  await expect(cards).toHaveText(['shop'])
  await page.getByRole('button', { name: 'Actions for shop' }).click()
  await page.getByRole('menuitem', { name: 'Choose databases…' }).click()
  await expect(chosen).toHaveText(['shop'])
  await expect(pick.getByRole('group', { name: 'Connect new' })).toHaveCount(0)
  await databases.getByRole('button', { name: 'reports' }).click()
  await pick.getByRole('button', { name: 'Save' }).click()
  await expect(cards).toHaveText(['shop', 'reports'])

  // Connected new with a URL that names one.
  await page.getByRole('button', { name: 'Connect new' }).click()
  await page.getByRole('menuitem', { name: 'Database', exact: true }).click()
  const form = page.getByRole('dialog', { name: 'Add a database' })
  await form.getByLabel('Paste a connection URL').fill('mysql://root:x@db.example.com:3307/billing')
  await expect(form.getByText('The one this project uses.')).toBeVisible()
  await shoot('form')
  await form.getByRole('button', { name: 'Options' }).click()
  await expect(form.getByRole('combobox', { name: 'Encryption' })).toBeVisible()
  await shoot('form-open')
  await form.getByRole('button', { name: 'Connect' }).click()
  await expect(cards).toHaveText(['shop', 'reports', 'billing'])

  // Without a name, it is asked for next.
  await page.getByRole('button', { name: 'Connect new' }).click()
  await page.getByRole('menuitem', { name: 'Database', exact: true }).click()
  await form.getByLabel('Host').fill('nameless.example.com')
  await form.getByRole('button', { name: 'Connect' }).click()
  await databases.getByRole('button', { name: 'audit' }).click()
  await pick.getByRole('button', { name: 'Save' }).click()
  await expect(cards).toHaveText(['shop', 'reports', 'billing', 'audit'])
  await page.getByRole('button', { name: 'Actions for audit' }).click()
  await page.getByRole('menuitem', { name: 'Take out of project' }).click()
  await expect(cards).toHaveText(['shop', 'reports', 'billing'])

  // Or from the window that picks: what is connected shows up there, ticked, and what was being picked stays.
  await page.getByRole('button', { name: 'Pick from connected' }).click()
  await pick.getByRole('listitem').filter({ hasText: 'shop-files' }).click()
  await pick.getByRole('button', { name: 'Redis cache' }).click()
  const cache = page.getByRole('dialog', { name: 'Add a cache' })
  await cache.getByLabel('Host').fill('eu1-lasting-heron-12345.upstash.io')
  await cache.getByRole('button', { name: 'Connect' }).click()
  await expect(cache).toHaveCount(0)
  await expect(pick.getByRole('checkbox', { name: 'eu1-lasting-heron-12345' })).toBeChecked()
  await expect(pick.getByRole('checkbox', { name: 'shop-files' })).toBeChecked()
  await shoot('new')
  await pick.getByRole('button', { name: 'Save' }).click()
  await expect(cards).toHaveText(['shop', 'reports', 'billing', 'eu1-lasting-heron-12345', 'shop-files'])
  await page.reload()
  await page.getByRole('link', { name: 'Open reports' }).click()
  await expect(page).toHaveURL(/#\/projects\/.+\/data\/.+db=reports/)
})
