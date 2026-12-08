import { test, expect } from './fixtures'

test('a fresh install has exactly one workspace', async ({ app }) => {
  // The service worker and the page bootstrap at the same time; they used to create one workspace each.
  await app.waitForTimeout(500)
  const names = await app.evaluate(async () => {
    const req = indexedDB.open('devflow-v2')
    const db: IDBDatabase = await new Promise(ok => { req.onsuccess = () => ok(req.result) })
    const rows: any[] = await new Promise(ok => { const q = db.transaction('workspaces').objectStore('workspaces').getAll(); q.onsuccess = () => ok(q.result) })
    db.close()
    return rows.map(r => r.name)
  })
  expect(names).toEqual(['Personal'])
})

test('creating a workspace switches to it, and switching back works', async ({ app }) => {
  const header = app.locator('.ws-switch .ws-name')
  await expect(header).toHaveText('Personal')
  await app.getByRole('button', { name: /Switch workspace/ }).click()
  await app.getByRole('menuitem', { name: /New workspace/ }).click()
  const dialog = app.getByRole('dialog', { name: 'New workspace' })
  await dialog.getByLabel('Name').fill('Acme team')
  await dialog.getByRole('button', { name: 'Create workspace' }).click()
  await expect(header).toHaveText('Acme team')
  // Stays switched after the database settles, and after a reload.
  await app.waitForTimeout(800)
  await expect(header).toHaveText('Acme team')
  await app.reload()
  await expect(app.locator('.ws-switch .ws-name')).toHaveText('Acme team')

  await app.getByRole('button', { name: /Switch workspace/ }).click()
  await app.getByRole('menuitemradio', { name: /Personal/ }).click()
  await expect(app.locator('.ws-switch .ws-name')).toHaveText('Personal')
})
