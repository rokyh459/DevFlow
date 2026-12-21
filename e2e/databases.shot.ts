import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, settled, test } from './fixtures'

/**
 * Not a test: the Databases page against the database servers running on this computer, for looking at.
 * SHOTS=1 OUT=<dir> npx playwright test databases. Chrome can't reach the native helper from a throwaway profile on
 * every system, so the page's requests go straight to the helper's own code (packages/devflow-chrome-mcp/src/db),
 * which then talks to the real servers. Needs a MySQL or MariaDB server with a root user without a password on 3306;
 * makes the database devflow_demo there and drops it again.
 */
const OUT = process.env.OUT ?? 'test-results/databases'
const MYSQL = { engine: 'mysql', host: '127.0.0.1', port: Number(process.env.MYSQL_PORT ?? 3306), user: 'root', password: '' }

test('databases', async ({ app: page, extensionId }) => {
  test.setTimeout(180_000)
  mkdirSync(OUT, { recursive: true })
  const { handleDb, closeAll } = await import(pathToFileURL(resolve('packages/devflow-chrome-mcp/src/db/index.js')).href)
  await handleDb({ op: 'query', server: MYSQL, sql: `DROP DATABASE IF EXISTS devflow_demo; CREATE DATABASE devflow_demo CHARACTER SET utf8mb4;
    CREATE TABLE devflow_demo.customers (id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(80) NOT NULL, email VARCHAR(120), city VARCHAR(60), credit DECIMAL(10,2) DEFAULT 0, joined DATE, notes TEXT);
    INSERT INTO devflow_demo.customers (name, email, city, credit, joined, notes) VALUES
      ('Ada Lovelace','ada@example.com','London',1250.50,'2024-03-02','Prefers email'),('Grace Hopper','grace@example.com','Arlington',980.00,'2023-11-19',NULL),
      ('Alan Turing','alan@example.com','Manchester',0,'2025-01-07',''),('Katherine Johnson','kj@example.com','Hampton',310.75,'2024-08-30','Called twice about invoice 1042'),
      ('Linus Torvalds',NULL,'Portland',42.00,'2022-05-14',NULL),('Margaret Hamilton','margaret@example.com','Boston',2200.10,'2025-06-01','VIP');
    CREATE TABLE devflow_demo.orders (id INT AUTO_INCREMENT PRIMARY KEY, customer_id INT, total DECIMAL(10,2), placed_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    INSERT INTO devflow_demo.orders (customer_id, total) VALUES (1, 99.90), (1, 15.00), (4, 310.75);
    CREATE VIEW devflow_demo.big_spenders AS SELECT name, credit FROM devflow_demo.customers WHERE credit > 500;` })
  try {
    // Without the helper: how to get it.
    await page.goto(`chrome-extension://${extensionId}/index.html#/databases`)
    await expect(page.getByText('Connect DevFlow to this computer')).toBeVisible({ timeout: 20_000 })
    await page.screenshot({ path: `${OUT}/0-setup-light.png` })
    await page.exposeFunction('__devflowDb', async (request: { op: string }) => {
      try { return { ok: true, result: await handleDb(request) } } catch (e) { return { ok: true, failure: { message: (e as Error).message, code: 'failed' } } }
    })
    await page.addInitScript(() => {
      const send = chrome.runtime.sendMessage.bind(chrome.runtime)
      ;(chrome.runtime as any).sendMessage = (message: any, ...rest: any[]) =>
        message?.type === 'devflow:db' ? (window as any).__devflowDb(message.request) : send(message, ...rest)
    })
    for (const theme of (process.env.THEMES?.split(',') ?? ['light', 'dark'])) {
      await page.evaluate(t => localStorage.setItem('devflow-theme', t), theme)
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.goto(`chrome-extension://${extensionId}/index.html#/databases`)
      await page.reload()
      await expect(page.getByText('Found on this computer')).toBeVisible({ timeout: 20_000 })
      await page.screenshot({ path: `${OUT}/1-found-${theme}.png` })

      if (theme === 'light' || !(await page.getByText('Your servers').isVisible())) {
        await page.getByRole('button', { name: 'Add all running' }).click()
        await expect(page.getByText('Your servers')).toBeVisible()
      }
      await expect(page.locator('.db-card .db-state.green').first()).toBeVisible({ timeout: 20_000 })
      await page.waitForTimeout(800)
      await page.screenshot({ path: `${OUT}/2-servers-${theme}.png` })

      await page.locator('.db-card', { hasText: `${MYSQL.port}` }).first().locator('.stretched').click()
      await expect(page.getByRole('table', { name: 'Databases' })).toBeVisible()
      await page.waitForTimeout(600)
      await page.screenshot({ path: `${OUT}/3-databases-${theme}.png` })

      await page.locator('.dbx-tree').getByRole('link', { name: /devflow_demo/ }).click()
      await expect(page.locator('.dbx-tree').getByRole('link', { name: 'customers' })).toBeVisible()
      await page.waitForTimeout(500)
      await page.screenshot({ path: `${OUT}/4-tables-${theme}.png` })

      await page.locator('.dbx-tree').getByRole('link', { name: 'customers' }).click()
      await expect(page.getByRole('region', { name: 'Rows of customers' })).toBeVisible()
      await page.screenshot({ path: `${OUT}/5-rows-${theme}.png` })

      await page.getByRole('region', { name: 'Rows of customers' }).getByText('Katherine Johnson').click()
      await settled(page)
      await page.screenshot({ path: `${OUT}/6-row-window-${theme}.png` })
      await page.keyboard.press('Escape')
      await page.waitForTimeout(400)

      await page.getByRole('button', { name: 'Structure', exact: true }).click()
      await expect(page.getByText('Indexes')).toBeVisible()
      await page.screenshot({ path: `${OUT}/7-structure-${theme}.png` })

      await page.getByRole('button', { name: 'SQL', exact: true }).click()
      await page.getByLabel('SQL').fill('SELECT c.name, COUNT(o.id) AS orders, SUM(o.total) AS spent\nFROM customers c LEFT JOIN orders o ON o.customer_id = c.id\nGROUP BY c.id ORDER BY spent DESC;\nUPDATE customers SET city = city WHERE id < 3;')
      await page.getByRole('button', { name: 'Run', exact: true }).click()
      await expect(page.locator('.db-result').nth(1)).toBeVisible()
      await page.screenshot({ path: `${OUT}/8-sql-${theme}.png` })

      if (theme === 'light') {
        await page.setViewportSize({ width: 390, height: 844 })
        await page.getByRole('button', { name: 'Data', exact: true }).click()
        await page.waitForTimeout(600)
        await page.screenshot({ path: `${OUT}/9-rows-phone-${theme}.png` })
      }
    }
  } finally {
    await handleDb({ op: 'query', server: MYSQL, sql: 'DROP DATABASE IF EXISTS devflow_demo' })
    closeAll()
  }
})
