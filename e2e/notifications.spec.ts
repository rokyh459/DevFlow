import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'

/** Puts rows in a table of one of DevFlow's own databases. */
const put = (page: Page, database: string, table: string, rows: unknown[]) => page.evaluate(async ([database, table, rows]) => {
  const open = await new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open(database as string); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
  await new Promise<void>((ok, no) => { const t = open.transaction(table as string, 'readwrite'); for (const r of rows as unknown[]) t.objectStore(table as string).put(r); t.oncomplete = () => ok(); t.onerror = () => no(t.error) })
  open.close()
}, [database, table, rows] as const)

test('notifications that say the same are one row that opens, read and removed together or one by one', async ({ app: page }) => {
  await page.evaluate(() => chrome.storage.local.set({ devflow_workspaces: [
    { id: 'default', name: 'Personal', logo: {}, color: 'blue', createdAt: '2024-01-01T00:00:00.000Z' }, { id: 'wise', name: 'Way-Wise', logo: {}, color: 'green', createdAt: '2024-01-02T00:00:00.000Z' }] }))
  await page.evaluate(() => { location.hash = '#/notifications' })
  await expect(page.getByRole('heading', { level: 1, name: 'Notifications' })).toBeVisible()
  const now = Date.now()
  const row = (i: number, more: object) => ({ id: `n${i}`, workspaceIds: ['default', 'wise'], source: 'google', kind: 'google.gmail', projectId: null, title: 'Mail Delivery Subsystem', body: 'Delivery Status Notification (Failure)',
    route: 'google/gmail', url: null, at: new Date(now - i * 1000).toISOString(), dedupeKey: `n${i}`, ref: null, read: 0, priority: 'normal', popup: true, ...more })
  await put(page, 'devflow-shared', 'notifications', [row(1, {}), row(2, {}), row(3, { workspaceIds: ['default'], source: 'app', kind: 'app.backup_failed', title: 'The backup failed', body: 'The backup repo is gone, or @octo can’t see it.', priority: 'high' }), row(4, { read: 1 }), row(5, {})])
  await page.reload()

  const items = page.locator('.notif-item'), mail = items.filter({ hasText: 'Mail Delivery Subsystem' })
  await expect(items).toHaveCount(2)
  await page.setViewportSize({ width: 1280, height: 800 })
  for (const scheme of ['dark', 'light'] as const) { await page.emulateMedia({ colorScheme: scheme }); await page.waitForTimeout(400); await page.screenshot({ path: `test-results/notif-${scheme}.png` }) }
  await expect(mail.getByRole('img', { name: 'For Personal, Way-Wise' })).toBeVisible()

  // Opened, each is there on its own.
  await mail.getByRole('button', { name: 'Show all 4: Mail Delivery Subsystem' }).click()
  await expect(mail.getByRole('listitem')).toHaveCount(4)
  await page.waitForTimeout(400)
  await mail.getByRole('listitem').nth(1).hover()
  await page.screenshot({ path: 'test-results/notif-open.png' })
  await mail.getByRole('listitem').nth(1).getByRole('button', { name: 'Remove' }).click()
  await expect(mail.getByRole('listitem')).toHaveCount(3)

  // Together: read, then off the list.
  await mail.locator('.row-open').first().hover()
  await mail.getByRole('button', { name: 'Mark all 3 read' }).click()
  await expect(mail.getByRole('img', { name: 'Unread' })).toHaveCount(0)
  await mail.getByRole('button', { name: 'Remove all 3' }).click()
  await expect(items).toHaveCount(1)

  // One workspace's own: the marks, all the same then, step aside.
  await page.getByRole('combobox', { name: 'Workspace' }).click()
  await page.getByRole('option', { name: 'Personal' }).click()
  await expect(items).toHaveCount(1)
  await expect(page.locator('.notif-ws')).toHaveCount(0)
  await page.setViewportSize({ width: 390, height: 800 })
  await page.waitForTimeout(500)
  await page.screenshot({ path: 'test-results/notif-390.png' })
  // The text has the row, up to the time.
  expect((await items.locator('.notif-text').boundingBox())!.width).toBeGreaterThan(170)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
})

test('what you did before signing in has your picture too', async ({ app: page }) => {
  const at = new Date().toISOString(), name = await page.evaluate(async () => (await indexedDB.databases()).map(d => d.name!).find(n => /devflow/i.test(n) && n !== 'devflow-shared')!)
  await put(page, name, 'activity', [null, 'octo', 'hubot'].map((actor, i) => ({ id: `a${i}`, at, actor, via: 'ui', action: 'project.update', summary: `Changed ${i}`, projectId: null, targets: [] })))
  await page.evaluate(() => { location.hash = '#/activity' })
  const mark = (text: string) => page.locator('.feed li', { hasText: text }).locator('.avatar')
  await expect(mark('Changed 0')).toHaveAttribute('title', (await mark('Changed 1').getAttribute('title'))!)
  await expect(mark('Changed 2')).toHaveAttribute('title', '@hubot')
  await page.screenshot({ path: 'test-results/activity.png' })
})
